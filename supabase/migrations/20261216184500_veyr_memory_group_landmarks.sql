-- Group-local Landmark priority for Veyr Memory.
-- Landmark is metadata only: it never adds prompt text and never changes global retrieval.
-- It affects ordering only after a group has already been selected.

alter table public.veyr_memory_group_assignments
  add column if not exists is_landmark boolean not null default false;

comment on column public.veyr_memory_group_assignments.is_landmark is
  'Group-local importance marker. It only biases ordering inside the assigned group and is never injected as prompt text.';

create index if not exists idx_veyr_memory_group_assignments_landmark
  on public.veyr_memory_group_assignments(user_id, group_id, is_landmark desc, updated_at desc)
  where group_id is not null;

create or replace function public.veyr_memory_recent_group_context(
  p_status text default 'confirmed',
  p_group_limit integer default 12,
  p_memory_limit_per_group integer default 6,
  p_user_id uuid default null
)
returns table (
  group_id uuid,
  group_title text,
  group_summary text,
  is_pinned boolean,
  pin_order integer,
  group_updated_at timestamptz,
  memory_id uuid,
  content text,
  memory_updated_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid;
  requested_status text := lower(btrim(coalesce(p_status, 'confirmed')));
  group_lim integer := least(greatest(coalesce(p_group_limit, 12), 1), 40);
  memory_lim integer := least(greatest(coalesce(p_memory_limit_per_group, 6), 1), 20);
begin
  owner_id := case when auth.role() = 'service_role' then p_user_id else auth.uid() end;
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if requested_status not in ('confirmed', 'pending') then
    raise exception 'Unsupported memory status: %', requested_status using errcode = '22023';
  end if;

  return query
  with eligible_groups as (
    select
      g.id,
      g.title,
      g.summary,
      g.is_pinned,
      g.pin_order,
      greatest(
        g.updated_at,
        coalesce(max(m.updated_at), g.updated_at)
      ) as updated_at
    from public.veyr_memory_groups g
    join public.veyr_memory_group_assignments a
      on a.user_id = owner_id and a.group_id = g.id
    join public.memory_entries m
      on m.id = a.memory_id
      and m.user_id = owner_id
      and not m.is_deleted
      and m.valid_until is null
      and m.status = requested_status
    where g.user_id = owner_id
      and not g.is_deleted
    group by g.id, g.title, g.summary, g.is_pinned, g.pin_order, g.updated_at
    order by g.is_pinned desc, g.pin_order asc, updated_at desc, g.id
    limit group_lim
  ),
  ranked_memories as (
    select
      g.id as group_id,
      g.title as group_title,
      g.summary as group_summary,
      g.is_pinned,
      g.pin_order,
      g.updated_at as group_updated_at,
      m.id as memory_id,
      m.content,
      m.updated_at as memory_updated_at,
      row_number() over (
        partition by g.id
        order by a.is_landmark desc, m.updated_at desc, m.id
      ) as memory_rank
    from eligible_groups g
    join public.veyr_memory_group_assignments a
      on a.user_id = owner_id and a.group_id = g.id
    join public.memory_entries m
      on m.id = a.memory_id
      and m.user_id = owner_id
      and not m.is_deleted
      and m.valid_until is null
      and m.status = requested_status
  )
  select
    r.group_id,
    r.group_title,
    r.group_summary,
    r.is_pinned,
    r.pin_order,
    r.group_updated_at,
    r.memory_id,
    r.content,
    r.memory_updated_at
  from ranked_memories r
  where r.memory_rank <= memory_lim
  order by r.is_pinned desc, r.pin_order asc, r.group_updated_at desc, r.memory_updated_at desc, r.memory_id;
end
$function$;

create or replace function public.veyr_memory_best_effort_text(
  p_query text,
  p_status text default 'confirmed',
  p_group_id uuid default null,
  p_limit integer default 1,
  p_user_id uuid default null
)
returns table (
  memory_id uuid,
  content text,
  source text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  lexical_score double precision
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid;
  query_text text := btrim(coalesce(p_query, ''));
  requested_status text := lower(btrim(coalesce(p_status, 'confirmed')));
  lim integer := least(greatest(coalesce(p_limit, 1), 1), 10);
begin
  owner_id := case when auth.role() = 'service_role' then p_user_id else auth.uid() end;
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if requested_status not in ('confirmed', 'pending') then
    raise exception 'Unsupported memory status: %', requested_status using errcode = '22023';
  end if;

  return query
  select
    m.id,
    m.content,
    m.source,
    m.status,
    m.created_at,
    m.updated_at,
    greatest(
      case when query_text <> '' and strpos(lower(m.content), lower(query_text)) > 0 then 1.25 else 0.0 end,
      case when query_text <> '' then public.similarity(m.content, query_text)::double precision * 0.55 else 0.0 end
    ) as lexical_score
  from public.memory_entries m
  left join public.veyr_memory_group_assignments a
    on a.user_id = owner_id and a.memory_id = m.id
  where m.user_id = owner_id
    and not m.is_deleted
    and m.valid_until is null
    and m.status = requested_status
    and (p_group_id is null or a.group_id = p_group_id)
  order by lexical_score desc,
    case when p_group_id is not null then coalesce(a.is_landmark, false)::integer else 0 end desc,
    m.updated_at desc,
    m.id
  limit lim;
end
$function$;

create or replace function public.veyr_memory_search_group_hybrid(
  p_query text,
  p_group_id uuid,
  p_query_embedding extensions.vector default null,
  p_profile_id uuid default null,
  p_status text default 'confirmed',
  p_limit integer default 8,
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
  requested_status text := lower(btrim(coalesce(p_status, 'confirmed')));
  q tsquery;
  lim integer := least(greatest(coalesce(p_limit, 8), 1), 30);
  candidate_lim integer;
  resolved_profile_id uuid;
begin
  owner_id := case when auth.role() = 'service_role' then p_user_id else auth.uid() end;
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if requested_status not in ('confirmed', 'pending') then
    raise exception 'Unsupported memory status: %', requested_status using errcode = '22023';
  end if;
  if query_text = '' then return; end if;
  if not exists (
    select 1 from public.veyr_memory_groups g
    where g.id = p_group_id and g.user_id = owner_id and not g.is_deleted
  ) then
    return;
  end if;

  q := websearch_to_tsquery('simple', query_text);
  candidate_lim := least(lim * 6, 180);

  resolved_profile_id := case
    when requested_status <> 'confirmed' or p_query_embedding is null then null
    else coalesce(
      p_profile_id,
      (
        select p.id
        from public.veyr_embedding_profiles p
        where p.user_id = owner_id and p.active
        order by p.updated_at desc
        limit 1
      )
    )
  end;

  return query
  with group_members as (
    select a.memory_id
    from public.veyr_memory_group_assignments a
    where a.user_id = owner_id and a.group_id = p_group_id
  ),
  lexical_raw as (
    select
      m.id,
      greatest(
        ts_rank_cd(to_tsvector('simple', m.content), q)::double precision,
        case when strpos(lower(m.content), lower(query_text)) > 0 then 1.25 else 0.0 end,
        public.similarity(m.content, query_text)::double precision * 0.55
      ) as score
    from group_members gm
    join public.memory_entries m on m.id = gm.memory_id
    where m.user_id = owner_id
      and not m.is_deleted
      and m.valid_until is null
      and m.status = requested_status
      and (
        to_tsvector('simple', m.content) @@ q
        or m.content ilike '%' || query_text || '%'
        or m.content operator(public.%) query_text
      )
    order by score desc, m.updated_at desc, m.id
    limit candidate_lim
  ),
  lexical as (
    select id, score, row_number() over (order by score desc, id)::integer as rank_no
    from lexical_raw
  ),
  vector_raw as (
    select
      m.id,
      greatest(0.0, 1.0 - (e.embedding <=> p_query_embedding))::double precision as score
    from group_members gm
    join public.memory_entries m on m.id = gm.memory_id
    join public.veyr_memory_embeddings e
      on e.user_id = m.user_id and e.memory_id = m.id
    where requested_status = 'confirmed'
      and p_query_embedding is not null
      and resolved_profile_id is not null
      and e.user_id = owner_id
      and e.profile_id = resolved_profile_id
      and not m.is_deleted
      and m.valid_until is null
      and m.status = 'confirmed'
      and e.content_hash = encode(extensions.digest(m.content, 'sha256'), 'hex')
    order by e.embedding <=> p_query_embedding
    limit candidate_lim
  ),
  vector_ranked as (
    select id, score, row_number() over (order by score desc, id)::integer as rank_no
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
    and not m.is_deleted
    and m.valid_until is null
    and m.status = requested_status
  join public.veyr_memory_group_assignments a
    on a.user_id = owner_id
    and a.memory_id = m.id
    and a.group_id = p_group_id
  order by (
      s.hybrid_score
      + case when a.is_landmark then 0.00008 else 0.0 end
    ) desc,
    greatest(s.lexical_score, s.vector_score) desc,
    m.updated_at desc,
    m.id
  limit lim;
end
$function$;
