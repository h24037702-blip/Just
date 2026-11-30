-- Hybrid Memory retrieval: confirmed memories use lexical + optional vector RRF;
-- pending memories deliberately remain text-only. memory_entries stays canonical.

create extension if not exists pg_trgm with schema public;
create extension if not exists pgcrypto with schema extensions;

create index if not exists idx_memory_entries_content_trgm
  on public.memory_entries using gin (content public.gin_trgm_ops)
  where not is_deleted;

create or replace function public.veyr_enqueue_memory_embedding_job(
  p_profile_id uuid,
  p_memory_id uuid,
  p_mode text default 'missing'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  v_mode text := lower(btrim(coalesce(p_mode, 'missing')));
  v_hash text;
  existing_job uuid;
  new_job uuid;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if v_mode not in ('missing', 'rebuild') then
    raise exception 'Embedding mode must be missing or rebuild' using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.veyr_embedding_profiles p
    where p.user_id = owner_id and p.id = p_profile_id
  ) then
    raise exception 'Embedding profile not found' using errcode = 'P0002';
  end if;

  select encode(extensions.digest(m.content, 'sha256'), 'hex')
  into v_hash
  from public.memory_entries m
  where m.user_id = owner_id
    and m.id = p_memory_id
    and m.status = 'confirmed'
    and not m.is_deleted;

  if v_hash is null then
    raise exception 'Memory entry not found' using errcode = 'P0002';
  end if;

  select j.id
  into existing_job
  from public.veyr_embedding_jobs j
  where j.user_id = owner_id
    and j.profile_id = p_profile_id
    and j.source_type = 'memory'
    and j.source_id = p_memory_id
    and j.status = any(array['queued'::text, 'running'::text, 'paused'::text])
    and coalesce(j.metadata->>'mode', 'missing') = v_mode
    and j.metadata->>'content_hash' = v_hash
  order by j.created_at desc
  limit 1;

  if existing_job is not null then
    return existing_job;
  end if;

  insert into public.veyr_embedding_jobs (
    user_id,
    profile_id,
    source_type,
    source_id,
    status,
    total_items,
    completed_items,
    failed_items,
    cursor,
    metadata
  ) values (
    owner_id,
    p_profile_id,
    'memory',
    p_memory_id,
    'queued',
    1,
    0,
    0,
    jsonb_build_object('last_id', null),
    jsonb_build_object('mode', v_mode, 'content_hash', v_hash)
  )
  returning id into new_job;

  return new_job;
end
$function$;

revoke all on function public.veyr_enqueue_memory_embedding_job(uuid, uuid, text) from public, anon;
grant execute on function public.veyr_enqueue_memory_embedding_job(uuid, uuid, text)
  to authenticated, service_role;

comment on function public.veyr_enqueue_memory_embedding_job(uuid, uuid, text) is
  'Queues one confirmed Memory embedding using the current content hash, so an in-flight job for older content is never reused.';

create or replace function public.veyr_memory_search_hybrid(
  p_query text,
  p_query_embedding extensions.vector default null,
  p_profile_id uuid default null,
  p_status text default 'confirmed',
  p_limit integer default 10,
  p_user_id uuid default null
)
returns table (
  memory_id uuid,
  content text,
  source text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  lexical_rank integer,
  vector_rank integer,
  lexical_score double precision,
  vector_score double precision,
  hybrid_score double precision,
  retrieval_mode text
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid;
  query_text text := btrim(coalesce(p_query, ''));
  desired_status text := case when p_status = 'pending' then 'pending' else 'confirmed' end;
  q tsquery;
  lim integer := least(greatest(coalesce(p_limit, 10), 1), 50);
  candidate_lim integer;
  resolved_profile_id uuid;
begin
  owner_id := case when auth.role() = 'service_role' then p_user_id else auth.uid() end;
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if query_text = '' then return; end if;

  q := websearch_to_tsquery('simple', query_text);
  candidate_lim := least(lim * 6, 240);

  resolved_profile_id := case
    when desired_status = 'confirmed' and p_query_embedding is not null then coalesce(
      p_profile_id,
      (
        select p.id
        from public.veyr_embedding_profiles p
        where p.user_id = owner_id and p.active
        limit 1
      )
    )
    else null
  end;

  if resolved_profile_id is not null and not exists (
    select 1
    from public.veyr_embedding_profiles p
    where p.user_id = owner_id and p.id = resolved_profile_id
  ) then
    raise exception 'Embedding profile not found' using errcode = 'P0002';
  end if;

  return query
  with lexical_raw as (
    select
      m.id,
      greatest(
        ts_rank_cd(to_tsvector('simple'::regconfig, m.content), q)::double precision,
        case when lower(m.content) = lower(query_text) then 1.5 else 0.0 end,
        case when strpos(lower(m.content), lower(query_text)) > 0 then 1.0 else 0.0 end,
        public.similarity(m.content, query_text)::double precision * 0.55
      ) as score
    from public.memory_entries m
    where m.user_id = owner_id
      and m.status = desired_status
      and not m.is_deleted
      and (
        to_tsvector('simple'::regconfig, m.content) @@ q
        or m.content ilike '%' || query_text || '%'
        or m.content operator(public.%) query_text
      )
    order by score desc, coalesce(m.updated_at, m.created_at) desc, m.id
    limit candidate_lim
  ),
  lexical as (
    select id, score,
      row_number() over (order by score desc, id)::integer as rank_no
    from lexical_raw
  ),
  vector_raw as (
    select
      m.id,
      greatest(
        0.0,
        1.0 - (e.embedding operator(extensions.<=>) p_query_embedding)
      )::double precision as score
    from public.veyr_memory_embeddings e
    join public.memory_entries m
      on m.user_id = e.user_id and m.id = e.memory_id
    where desired_status = 'confirmed'
      and p_query_embedding is not null
      and resolved_profile_id is not null
      and e.user_id = owner_id
      and e.profile_id = resolved_profile_id
      and m.status = 'confirmed'
      and not m.is_deleted
      and e.content_hash = encode(extensions.digest(m.content, 'sha256'), 'hex')
    order by e.embedding operator(extensions.<=>) p_query_embedding
    limit candidate_lim
  ),
  vector_ranked as (
    select id, score,
      row_number() over (order by score desc, id)::integer as rank_no
    from vector_raw
  ),
  candidate_ids as (
    select id from lexical
    union
    select id from vector_ranked
  ),
  scored as (
    select
      ids.id,
      l.rank_no as lexical_rank,
      v.rank_no as vector_rank,
      coalesce(l.score, 0.0) as lexical_score,
      coalesce(v.score, 0.0) as vector_score,
      (
        case when l.rank_no is null then 0.0 else 0.45 / (60.0 + l.rank_no) end
        + case when v.rank_no is null then 0.0 else 0.55 / (60.0 + v.rank_no) end
      )::double precision as hybrid_score,
      case
        when l.rank_no is not null and v.rank_no is not null then 'hybrid'
        when v.rank_no is not null then 'vector'
        else 'text'
      end as retrieval_mode
    from candidate_ids ids
    left join lexical l on l.id = ids.id
    left join vector_ranked v on v.id = ids.id
  )
  select
    m.id,
    m.content,
    m.source,
    m.status,
    m.created_at,
    m.updated_at,
    s.lexical_rank,
    s.vector_rank,
    s.lexical_score,
    s.vector_score,
    s.hybrid_score,
    s.retrieval_mode
  from scored s
  join public.memory_entries m
    on m.id = s.id
   and m.user_id = owner_id
   and m.status = desired_status
   and not m.is_deleted
  order by
    s.hybrid_score desc,
    greatest(s.lexical_score, s.vector_score) desc,
    coalesce(m.updated_at, m.created_at) desc,
    m.id
  limit lim;
end
$function$;

revoke all on function public.veyr_memory_search_hybrid(text, extensions.vector, uuid, text, integer, uuid)
  from public, anon;
grant execute on function public.veyr_memory_search_hybrid(text, extensions.vector, uuid, text, integer, uuid)
  to authenticated, service_role;

comment on function public.veyr_memory_search_hybrid(text, extensions.vector, uuid, text, integer, uuid) is
  'Searches the full owned Memory corpus. confirmed uses lexical plus current vectors when available; pending is text-only. Stale vectors are rejected by content hash.';
