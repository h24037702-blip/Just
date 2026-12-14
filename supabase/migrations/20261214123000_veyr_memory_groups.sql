-- Veyr Memory groups + provenance.
-- Additive sidecars: memory_entries remains canonical and old rows stay valid without either sidecar.

create extension if not exists pg_trgm with schema public;

create table if not exists public.veyr_memory_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  summary text not null default '',
  title_source text not null default 'auto',
  summary_source text not null default 'auto',
  is_pinned boolean not null default false,
  pin_order integer not null default 0,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_memory_groups_title_not_blank check (btrim(title) <> ''),
  constraint veyr_memory_groups_title_source_check check (title_source = any (array['auto'::text, 'manual'::text])),
  constraint veyr_memory_groups_summary_source_check check (summary_source = any (array['auto'::text, 'manual'::text])),
  constraint veyr_memory_groups_pin_order_check check (pin_order >= 0)
);

create unique index if not exists uq_veyr_memory_groups_user_id_id
  on public.veyr_memory_groups(user_id, id);
create index if not exists idx_veyr_memory_groups_user_updated
  on public.veyr_memory_groups(user_id, is_deleted, updated_at desc);
create index if not exists idx_veyr_memory_groups_pinned_updated
  on public.veyr_memory_groups(user_id, is_deleted, is_pinned desc, pin_order asc, updated_at desc);
create index if not exists idx_veyr_memory_groups_title_trgm
  on public.veyr_memory_groups using gin (title public.gin_trgm_ops)
  where is_deleted = false;

-- One assignment row per memory. group_id = null + assignment_source = manual means
-- “the user explicitly wants this memory ungrouped”, which prevents automatic regrouping.
create table if not exists public.veyr_memory_group_assignments (
  memory_id uuid primary key references public.memory_entries(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id uuid references public.veyr_memory_groups(id) on delete set null,
  assignment_source text not null default 'auto',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_memory_group_assignments_source_check check (
    assignment_source = any (array['auto'::text, 'manual'::text])
  )
);

create index if not exists idx_veyr_memory_group_assignments_group
  on public.veyr_memory_group_assignments(user_id, group_id, updated_at desc);
create index if not exists idx_veyr_memory_group_assignments_source
  on public.veyr_memory_group_assignments(user_id, assignment_source, updated_at desc);

-- Factual source sidecar. Message ids are intentionally not foreign keys: deleting/pruning
-- chat history must not delete a long-term memory, and old imports can legitimately lack ids.
create table if not exists public.veyr_memory_provenance (
  memory_id uuid primary key references public.memory_entries(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  source_start_message_id uuid,
  source_end_message_id uuid,
  source_message_count integer not null default 0,
  extraction_run_id uuid not null default gen_random_uuid(),
  extraction_kind text not null default 'unknown',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_memory_provenance_count_check check (source_message_count >= 0),
  constraint veyr_memory_provenance_kind_not_blank check (btrim(extraction_kind) <> '')
);

create index if not exists idx_veyr_memory_provenance_session
  on public.veyr_memory_provenance(user_id, session_id, created_at desc);
create index if not exists idx_veyr_memory_provenance_run
  on public.veyr_memory_provenance(user_id, extraction_run_id);

drop trigger if exists trg_veyr_memory_groups_updated_at on public.veyr_memory_groups;
create trigger trg_veyr_memory_groups_updated_at
  before update on public.veyr_memory_groups
  for each row execute function public.set_updated_at();

drop trigger if exists trg_veyr_memory_group_assignments_updated_at on public.veyr_memory_group_assignments;
create trigger trg_veyr_memory_group_assignments_updated_at
  before update on public.veyr_memory_group_assignments
  for each row execute function public.set_updated_at();

drop trigger if exists trg_veyr_memory_provenance_updated_at on public.veyr_memory_provenance;
create trigger trg_veyr_memory_provenance_updated_at
  before update on public.veyr_memory_provenance
  for each row execute function public.set_updated_at();

alter table public.veyr_memory_groups enable row level security;
alter table public.veyr_memory_group_assignments enable row level security;
alter table public.veyr_memory_provenance enable row level security;

revoke all on table public.veyr_memory_groups from anon;
revoke all on table public.veyr_memory_group_assignments from anon;
revoke all on table public.veyr_memory_provenance from anon;

grant select, insert, update, delete on table public.veyr_memory_groups to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_memory_group_assignments to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_memory_provenance to authenticated, service_role;

do $policies$
declare
  t text;
begin
  foreach t in array array[
    'veyr_memory_groups',
    'veyr_memory_group_assignments',
    'veyr_memory_provenance'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_delete_own', t);
  end loop;
end
$policies$;


-- Stable proactive context for surfaces such as letters and short-message replies.
-- Pinned groups are always first; the remaining groups are ordered by recency.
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

revoke all on function public.veyr_memory_recent_group_context(text, integer, integer, uuid)
  from public, anon;
grant execute on function public.veyr_memory_recent_group_context(text, integer, integer, uuid)
  to authenticated, service_role;

-- Top-1 textual fallback for weak/short queries. It deliberately ranks the entire
-- applicable corpus instead of falling back to recency.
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
    and m.status = requested_status
    and (p_group_id is null or a.group_id = p_group_id)
  order by lexical_score desc, m.updated_at desc, m.id
  limit lim;
end
$function$;

revoke all on function public.veyr_memory_best_effort_text(text, text, uuid, integer, uuid)
  from public, anon;
grant execute on function public.veyr_memory_best_effort_text(text, text, uuid, integer, uuid)
  to authenticated, service_role;

-- Group-scoped hybrid retrieval. Same scoring contract as veyr_memory_search_hybrid,
-- but candidates are constrained to one group before ranking.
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
    and m.status = requested_status
  order by s.hybrid_score desc,
    greatest(s.lexical_score, s.vector_score) desc,
    m.updated_at desc,
    m.id
  limit lim;
end
$function$;

revoke all on function public.veyr_memory_search_group_hybrid(text, uuid, extensions.vector, uuid, text, integer, uuid)
  from public, anon;
grant execute on function public.veyr_memory_search_group_hybrid(text, uuid, extensions.vector, uuid, text, integer, uuid)
  to authenticated, service_role;


-- Small maintenance batches for existing libraries. Any assignment row, including a
-- manual NULL group lock, removes a memory from this list.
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

revoke all on function public.veyr_memory_list_unassigned(integer, uuid)
  from public, anon;
grant execute on function public.veyr_memory_list_unassigned(integer, uuid)
  to authenticated, service_role;

comment on table public.veyr_memory_groups is
  'Thin long-term Memory grouping layer. Titles/summaries are doorplates; memory_entries stays canonical.';
comment on table public.veyr_memory_group_assignments is
  'One primary group assignment per Memory. A manual null group is an explicit ungroup lock.';
comment on table public.veyr_memory_provenance is
  'Factual extraction-source sidecar for Memory; source absence never invalidates a Memory.';

-- deployment-trigger: memory-groups-2026-12-15
