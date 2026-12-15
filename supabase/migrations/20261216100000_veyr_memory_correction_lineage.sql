-- Minimal Memory correction lineage.
-- Old rows remain historical records; active retrieval excludes rows with valid_until set.

alter table public.memory_entries
  add column if not exists valid_from timestamptz,
  add column if not exists valid_until timestamptz,
  add column if not exists superseded_by uuid;

update public.memory_entries
set valid_from = coalesce(valid_from, created_at, now())
where valid_from is null;

alter table public.memory_entries
  alter column valid_from set default now(),
  alter column valid_from set not null;

do $lineage$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_entries_superseded_by_fkey'
      and conrelid = 'public.memory_entries'::regclass
  ) then
    alter table public.memory_entries
      add constraint memory_entries_superseded_by_fkey
      foreign key (superseded_by)
      references public.memory_entries(id)
      on delete set null;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_entries_not_self_superseded'
      and conrelid = 'public.memory_entries'::regclass
  ) then
    alter table public.memory_entries
      add constraint memory_entries_not_self_superseded
      check (superseded_by is null or superseded_by <> id);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_entries_valid_window'
      and conrelid = 'public.memory_entries'::regclass
  ) then
    alter table public.memory_entries
      add constraint memory_entries_valid_window
      check (valid_until is null or valid_until >= valid_from);
  end if;
end
$lineage$;

create index if not exists idx_memory_entries_active_recent
  on public.memory_entries(user_id, status, updated_at desc)
  where is_deleted = false and valid_until is null;

create index if not exists idx_memory_entries_superseded_by
  on public.memory_entries(user_id, superseded_by)
  where superseded_by is not null;

create or replace function public.veyr_memory_search_text(
  p_query text,
  p_limit integer default 20
)
returns table (
  memory_id uuid,
  content text,
  source text,
  status text,
  created_at timestamptz,
  rank real
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  q tsquery;
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if btrim(coalesce(p_query, '')) = '' then
    return;
  end if;

  q := websearch_to_tsquery('simple', btrim(p_query));

  return query
  select
    m.id,
    m.content,
    m.source,
    m.status,
    m.created_at,
    ts_rank_cd(to_tsvector('simple', m.content), q)::real
  from public.memory_entries m
  where m.user_id = owner_id
    and not m.is_deleted
    and m.valid_until is null
    and m.status = 'confirmed'
    and to_tsvector('simple', m.content) @@ q
  order by ts_rank_cd(to_tsvector('simple', m.content), q) desc, m.updated_at desc
  limit lim;
end
$function$;

create or replace function public.veyr_memory_search_hybrid(
  p_query text,
  p_query_embedding extensions.vector default null,
  p_profile_id uuid default null,
  p_status text default 'confirmed',
  p_limit integer default 12,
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
  lim integer := least(greatest(coalesce(p_limit, 12), 1), 50);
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

  q := websearch_to_tsquery('simple', query_text);
  candidate_lim := least(lim * 6, 240);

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
        ts_rank_cd(to_tsvector('simple', m.content), q)::double precision,
        case when strpos(lower(m.content), lower(query_text)) > 0 then 1.25 else 0.0 end,
        public.similarity(m.content, query_text)::double precision * 0.55
      ) as score
    from public.memory_entries m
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
    select
      id,
      score,
      row_number() over (order by score desc, id)::integer as rank_no
    from lexical_raw
  ),
  vector_raw as (
    select
      m.id,
      greatest(0.0, 1.0 - (e.embedding <=> p_query_embedding))::double precision as score
    from public.veyr_memory_embeddings e
    join public.memory_entries m
      on m.user_id = e.user_id
      and m.id = e.memory_id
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
    select
      id,
      score,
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
    and not m.is_deleted
    and m.valid_until is null
    and m.status = requested_status
  order by s.hybrid_score desc,
    greatest(s.lexical_score, s.vector_score) desc,
    m.updated_at desc,
    m.id
  limit lim;
end
$function$;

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
        order by m.updated_at desc, m.id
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
  order by lexical_score desc, m.updated_at desc, m.id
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
  order by s.hybrid_score desc,
    greatest(s.lexical_score, s.vector_score) desc,
    m.updated_at desc,
    m.id
  limit lim;
end
$function$;

create or replace function public.veyr_memory_list_unassigned(
  p_limit integer default 120,
  p_user_id uuid default null
)
returns table (
  memory_id uuid,
  content text,
  status text,
  updated_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid;
  lim integer := least(greatest(coalesce(p_limit, 120), 1), 240);
begin
  owner_id := case when auth.role() = 'service_role' then p_user_id else auth.uid() end;
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  return query
  select m.id, m.content, m.status, m.updated_at
  from public.memory_entries m
  where m.user_id = owner_id
    and not m.is_deleted
    and m.valid_until is null
    and not exists (
      select 1
      from public.veyr_memory_group_assignments a
      where a.user_id = owner_id
        and a.memory_id = m.id
    )
  order by m.updated_at desc, m.id
  limit lim;
end
$function$;

comment on column public.memory_entries.valid_from is
  'Start of this memory row as the current fact; backfilled from created_at for legacy rows.';
comment on column public.memory_entries.valid_until is
  'When non-null, this historical memory row has been explicitly superseded and is excluded from active retrieval.';
comment on column public.memory_entries.superseded_by is
  'Replacement memory row created from an explicit correction; null for active/current rows.';
