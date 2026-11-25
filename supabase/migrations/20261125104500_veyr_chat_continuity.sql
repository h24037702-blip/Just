-- Veyr chat continuity: imported ChatGPT provenance, message-tree branches,
-- cross-thread text search, and branch-scoped compression cache.
-- Additive: existing linear chat behavior remains valid until branch features opt in.

alter table public.sessions
  add column if not exists import_source text,
  add column if not exists external_conversation_id text,
  add column if not exists imported_at timestamptz,
  add column if not exists current_message_id uuid,
  add column if not exists root_message_id uuid,
  add column if not exists source_metadata jsonb not null default '{}'::jsonb;

alter table public.messages
  add column if not exists parent_message_id uuid,
  add column if not exists external_message_id text,
  add column if not exists external_parent_message_id text,
  add column if not exists branch_position integer,
  add column if not exists import_source text,
  add column if not exists source_metadata jsonb not null default '{}'::jsonb;

create unique index if not exists uq_messages_owner_session_id
  on public.messages(user_id, session_id, id);

-- Parent links cannot cross users or sessions.
do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_parent_same_session_fkey'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_parent_same_session_fkey
      foreign key (user_id, session_id, parent_message_id)
      references public.messages(user_id, session_id, id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_parent_not_self_check'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_parent_not_self_check
      check (parent_message_id is null or parent_message_id <> id);
  end if;
end
$constraints$;

create unique index if not exists uq_sessions_import_source_external
  on public.sessions(user_id, import_source, external_conversation_id)
  where import_source is not null and external_conversation_id is not null;

create unique index if not exists uq_messages_import_source_external
  on public.messages(user_id, session_id, import_source, external_message_id)
  where import_source is not null and external_message_id is not null;

create index if not exists idx_messages_parent
  on public.messages(user_id, session_id, parent_message_id, created_at);

create index if not exists idx_sessions_imported
  on public.sessions(user_id, import_source, imported_at desc)
  where import_source is not null;

-- Cross-thread exact/full-text search. This works with imported archives even when
-- semantic indexing is unavailable.
create index if not exists idx_messages_veyr_fts
  on public.messages using gin(to_tsvector('simple', content));

create or replace function public.veyr_chat_search_text(
  p_query text,
  p_session_id uuid default null,
  p_limit integer default 30
)
returns table (
  session_id uuid,
  session_title text,
  message_id uuid,
  role text,
  content text,
  created_at timestamptz,
  parent_message_id uuid,
  import_source text,
  external_conversation_id text,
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
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if btrim(coalesce(p_query, '')) = '' then return; end if;

  q := websearch_to_tsquery('simple', btrim(p_query));

  return query
  select
    s.id,
    s.title,
    m.id,
    m.role,
    m.content,
    m.created_at,
    m.parent_message_id,
    s.import_source,
    s.external_conversation_id,
    ts_rank_cd(to_tsvector('simple', m.content), q)::real
  from public.messages m
  join public.sessions s
    on s.id = m.session_id and s.user_id = m.user_id
  where m.user_id = owner_id
    and (p_session_id is null or m.session_id = p_session_id)
    and to_tsvector('simple', m.content) @@ q
  order by ts_rank_cd(to_tsvector('simple', m.content), q) desc, m.created_at desc
  limit lim;
end
$function$;

revoke all on function public.veyr_chat_search_text(text, uuid, integer) from public, anon;
grant execute on function public.veyr_chat_search_text(text, uuid, integer) to authenticated, service_role;

-- sessions needs a composite ownership key for branch-cache ownership FKs.
create unique index if not exists uq_sessions_user_id_id on public.sessions(user_id, id);

-- Branch-specific compression lives separately so legacy compression_cache keeps
-- working for existing linear sessions and no branch summary can overwrite another.
create table if not exists public.veyr_branch_compression_cache (
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  branch_tip_message_id uuid not null,
  compressed_up_to_message_id uuid not null,
  summary_text text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, conversation_id, branch_tip_message_id),
  constraint veyr_branch_cache_session_fkey
    foreign key (user_id, conversation_id)
    references public.sessions(user_id, id)
    on delete cascade,
  constraint veyr_branch_cache_tip_fkey
    foreign key (user_id, conversation_id, branch_tip_message_id)
    references public.messages(user_id, session_id, id)
    on delete cascade,
  constraint veyr_branch_cache_progress_fkey
    foreign key (user_id, conversation_id, compressed_up_to_message_id)
    references public.messages(user_id, session_id, id)
    on delete cascade
);

alter table public.veyr_branch_compression_cache enable row level security;
revoke all on table public.veyr_branch_compression_cache from anon;
grant select, insert, update, delete on table public.veyr_branch_compression_cache to authenticated, service_role;

drop policy if exists veyr_branch_cache_select_own on public.veyr_branch_compression_cache;
create policy veyr_branch_cache_select_own on public.veyr_branch_compression_cache
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists veyr_branch_cache_insert_own on public.veyr_branch_compression_cache;
create policy veyr_branch_cache_insert_own on public.veyr_branch_compression_cache
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists veyr_branch_cache_update_own on public.veyr_branch_compression_cache;
create policy veyr_branch_cache_update_own on public.veyr_branch_compression_cache
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists veyr_branch_cache_delete_own on public.veyr_branch_compression_cache;
create policy veyr_branch_cache_delete_own on public.veyr_branch_compression_cache
  for delete to authenticated using (user_id = (select auth.uid()));

comment on column public.sessions.external_conversation_id is 'Original conversation id when imported from ChatGPT or another archive.';
comment on column public.messages.parent_message_id is 'Parent edge in the message tree. NULL remains valid for legacy linear messages.';
comment on table public.veyr_branch_compression_cache is 'Branch-scoped chat summaries; prevents compression from one branch leaking into another.';

create or replace function public.veyr_chat_message_counts()
returns table (
  session_id uuid,
  message_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $function$
  select m.session_id, count(*)::bigint
  from public.messages m
  where m.user_id = auth.uid()
  group by m.session_id;
$function$;

revoke all on function public.veyr_chat_message_counts() from public, anon;
grant execute on function public.veyr_chat_message_counts() to authenticated, service_role;


create or replace function public.veyr_import_chat_session(
  p_external_conversation_id text,
  p_title text,
  p_created_at timestamptz default null,
  p_updated_at timestamptz default null,
  p_current_external_message_id text default null,
  p_source_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  result_id uuid;
  external_id text := btrim(coalesce(p_external_conversation_id, ''));
  safe_title text := coalesce(nullif(btrim(coalesce(p_title, '')), ''), '导入的 ChatGPT 会话');
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if external_id = '' then raise exception 'external conversation id is required' using errcode = '22023'; end if;

  insert into public.sessions (
    user_id, title, created_at, updated_at, import_source,
    external_conversation_id, imported_at, source_metadata
  ) values (
    owner_id,
    safe_title,
    coalesce(p_created_at, now()),
    coalesce(p_updated_at, p_created_at, now()),
    'chatgpt',
    external_id,
    now(),
    coalesce(p_source_metadata, '{}'::jsonb) || jsonb_build_object('current_external_message_id', p_current_external_message_id)
  )
  on conflict (user_id, import_source, external_conversation_id)
    where import_source is not null and external_conversation_id is not null
  do update set
    title = excluded.title,
    updated_at = greatest(public.sessions.updated_at, excluded.updated_at),
    imported_at = now(),
    source_metadata = public.sessions.source_metadata || excluded.source_metadata
  returning id into result_id;

  return result_id;
end
$function$;

revoke all on function public.veyr_import_chat_session(text, text, timestamptz, timestamptz, text, jsonb) from public, anon;
grant execute on function public.veyr_import_chat_session(text, text, timestamptz, timestamptz, text, jsonb) to authenticated, service_role;

create or replace function public.veyr_import_chat_message_batch(
  p_session_id uuid,
  p_messages jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  imported_count integer := 0;
  item_count integer;
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if jsonb_typeof(p_messages) <> 'array' then raise exception 'messages must be an array' using errcode = '22023'; end if;
  item_count := jsonb_array_length(p_messages);
  if item_count > 500 then raise exception 'message batch too large (max 500)' using errcode = '22023'; end if;
  if not exists (select 1 from public.sessions s where s.id = p_session_id and s.user_id = owner_id) then
    raise exception 'session not found' using errcode = 'P0002';
  end if;

  with incoming as (
    select *
    from jsonb_to_recordset(p_messages) as x(
      external_message_id text,
      external_parent_message_id text,
      role text,
      content text,
      created_at timestamptz,
      branch_position integer,
      source_metadata jsonb
    )
    where btrim(coalesce(external_message_id, '')) <> ''
      and role = any(array['user'::text, 'assistant'::text])
      and btrim(coalesce(content, '')) <> ''
  ), inserted as (
    insert into public.messages (
      user_id, session_id, role, content, created_at,
      client_id, client_created_at, meta,
      external_message_id, external_parent_message_id,
      branch_position, import_source, source_metadata
    )
    select
      owner_id,
      p_session_id,
      i.role,
      i.content,
      coalesce(i.created_at, now()),
      gen_random_uuid(),
      i.created_at,
      '{}'::jsonb,
      i.external_message_id,
      nullif(btrim(coalesce(i.external_parent_message_id, '')), ''),
      i.branch_position,
      'chatgpt',
      coalesce(i.source_metadata, '{}'::jsonb)
    from incoming i
    on conflict (user_id, session_id, import_source, external_message_id)
      where import_source is not null and external_message_id is not null
    do update set
      role = excluded.role,
      content = excluded.content,
      created_at = excluded.created_at,
      external_parent_message_id = excluded.external_parent_message_id,
      branch_position = excluded.branch_position,
      source_metadata = public.messages.source_metadata || excluded.source_metadata
    returning 1
  )
  select count(*) into imported_count from inserted;

  -- Resolve every parent currently available. Running this after each batch means
  -- cross-batch parents become linked as soon as both messages exist.
  update public.messages child
  set parent_message_id = parent.id
  from public.messages parent
  where child.user_id = owner_id
    and child.session_id = p_session_id
    and child.import_source = 'chatgpt'
    and child.external_parent_message_id is not null
    and parent.user_id = child.user_id
    and parent.session_id = child.session_id
    and parent.import_source = 'chatgpt'
    and parent.external_message_id = child.external_parent_message_id
    and child.parent_message_id is distinct from parent.id;

  return imported_count;
end
$function$;

revoke all on function public.veyr_import_chat_message_batch(uuid, jsonb) from public, anon;
grant execute on function public.veyr_import_chat_message_batch(uuid, jsonb) to authenticated, service_role;

create or replace function public.veyr_finalize_chat_import(
  p_session_id uuid,
  p_current_external_message_id text default null
)
returns table (
  session_id uuid,
  message_count bigint,
  root_message_id uuid,
  current_message_id uuid
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  root_id uuid;
  current_id uuid;
  total bigint;
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not exists (select 1 from public.sessions s where s.id = p_session_id and s.user_id = owner_id) then
    raise exception 'session not found' using errcode = 'P0002';
  end if;

  update public.messages child
  set parent_message_id = parent.id
  from public.messages parent
  where child.user_id = owner_id
    and child.session_id = p_session_id
    and child.import_source = 'chatgpt'
    and child.external_parent_message_id is not null
    and parent.user_id = child.user_id
    and parent.session_id = child.session_id
    and parent.import_source = 'chatgpt'
    and parent.external_message_id = child.external_parent_message_id;

  select m.id into root_id
  from public.messages m
  where m.user_id = owner_id and m.session_id = p_session_id
    and m.parent_message_id is null
  order by m.created_at asc, m.id asc
  limit 1;

  if btrim(coalesce(p_current_external_message_id, '')) <> '' then
    select m.id into current_id
    from public.messages m
    where m.user_id = owner_id and m.session_id = p_session_id
      and m.import_source = 'chatgpt'
      and m.external_message_id = p_current_external_message_id
    limit 1;
  end if;
  if current_id is null then
    select m.id into current_id
    from public.messages m
    where m.user_id = owner_id and m.session_id = p_session_id
    order by m.created_at desc, m.id desc
    limit 1;
  end if;

  update public.sessions s
  set root_message_id = root_id,
      current_message_id = current_id,
      imported_at = now()
  where s.user_id = owner_id and s.id = p_session_id;

  select count(*) into total
  from public.messages m
  where m.user_id = owner_id and m.session_id = p_session_id;

  return query select p_session_id, total, root_id, current_id;
end
$function$;

revoke all on function public.veyr_finalize_chat_import(uuid, text) from public, anon;
grant execute on function public.veyr_finalize_chat_import(uuid, text) to authenticated, service_role;

create or replace function public.veyr_chat_branch_path(
  p_session_id uuid,
  p_tip_message_id uuid default null
)
returns table (
  id uuid,
  session_id uuid,
  role text,
  content text,
  created_at timestamptz,
  client_id uuid,
  client_created_at timestamptz,
  meta jsonb,
  parent_message_id uuid,
  branch_position integer,
  import_source text,
  external_message_id text,
  depth integer
)
language sql
stable
security invoker
set search_path = ''
as $function$
  with recursive selected_tip as (
    select coalesce(
      p_tip_message_id,
      s.current_message_id,
      (
        select m.id
        from public.messages m
        where m.user_id = auth.uid() and m.session_id = p_session_id
        order by m.created_at desc, m.id desc
        limit 1
      )
    ) as id
    from public.sessions s
    where s.id = p_session_id and s.user_id = auth.uid()
  ), chain as (
    select
      m.id, m.session_id, m.role, m.content, m.created_at,
      m.client_id, m.client_created_at, m.meta,
      m.parent_message_id, m.branch_position, m.import_source,
      m.external_message_id,
      0 as depth,
      array[m.id]::uuid[] as visited
    from public.messages m
    join selected_tip t on t.id = m.id
    where m.user_id = auth.uid() and m.session_id = p_session_id

    union all

    select
      parent.id, parent.session_id, parent.role, parent.content, parent.created_at,
      parent.client_id, parent.client_created_at, parent.meta,
      parent.parent_message_id, parent.branch_position, parent.import_source,
      parent.external_message_id,
      chain.depth + 1,
      chain.visited || parent.id
    from chain
    join public.messages parent on parent.id = chain.parent_message_id
      and parent.user_id = auth.uid()
      and parent.session_id = p_session_id
    where not parent.id = any(chain.visited)
      and chain.depth < 10000
  )
  select
    id, session_id, role, content, created_at, client_id, client_created_at,
    meta, parent_message_id, branch_position, import_source, external_message_id, depth
  from chain
  order by depth desc;
$function$;

revoke all on function public.veyr_chat_branch_path(uuid, uuid) from public, anon;
grant execute on function public.veyr_chat_branch_path(uuid, uuid) to authenticated, service_role;

create or replace function public.veyr_chat_branch_siblings(
  p_message_id uuid
)
returns table (
  id uuid,
  session_id uuid,
  role text,
  content text,
  created_at timestamptz,
  parent_message_id uuid,
  branch_position integer,
  is_current boolean
)
language sql
stable
security invoker
set search_path = ''
as $function$
  with target as (
    select m.session_id, m.parent_message_id
    from public.messages m
    where m.id = p_message_id and m.user_id = auth.uid()
  )
  select
    m.id, m.session_id, m.role, m.content, m.created_at,
    m.parent_message_id, m.branch_position,
    (m.id = p_message_id) as is_current
  from public.messages m
  join target t on t.session_id = m.session_id
  where m.user_id = auth.uid()
    and m.parent_message_id is not distinct from t.parent_message_id
  order by coalesce(m.branch_position, 2147483647), m.created_at, m.id;
$function$;

revoke all on function public.veyr_chat_branch_siblings(uuid) from public, anon;
grant execute on function public.veyr_chat_branch_siblings(uuid) to authenticated, service_role;

create or replace function public.veyr_set_current_chat_branch(
  p_session_id uuid,
  p_tip_message_id uuid
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.messages m
    where m.user_id = owner_id and m.session_id = p_session_id and m.id = p_tip_message_id
  ) then
    raise exception 'message not found in session' using errcode = 'P0002';
  end if;
  update public.sessions s
  set current_message_id = p_tip_message_id,
      updated_at = now()
  where s.user_id = owner_id and s.id = p_session_id;
  return found;
end
$function$;

revoke all on function public.veyr_set_current_chat_branch(uuid, uuid) from public, anon;
grant execute on function public.veyr_set_current_chat_branch(uuid, uuid) to authenticated, service_role;

create or replace function public.veyr_chat_branch_segment(
  p_session_id uuid,
  p_tip_message_id uuid,
  p_limit integer default 100
)
returns table (
  id uuid,
  session_id uuid,
  role text,
  content text,
  created_at timestamptz,
  client_id uuid,
  client_created_at timestamptz,
  meta jsonb,
  parent_message_id uuid,
  branch_position integer,
  import_source text,
  external_message_id text,
  depth integer
)
language sql
stable
security invoker
set search_path = ''
as $function$
  with recursive chain as (
    select
      m.id, m.session_id, m.role, m.content, m.created_at,
      m.client_id, m.client_created_at, m.meta,
      m.parent_message_id, m.branch_position, m.import_source,
      m.external_message_id,
      0 as depth,
      array[m.id]::uuid[] as visited
    from public.messages m
    where m.user_id = auth.uid()
      and m.session_id = p_session_id
      and m.id = p_tip_message_id

    union all

    select
      parent.id, parent.session_id, parent.role, parent.content, parent.created_at,
      parent.client_id, parent.client_created_at, parent.meta,
      parent.parent_message_id, parent.branch_position, parent.import_source,
      parent.external_message_id,
      chain.depth + 1,
      chain.visited || parent.id
    from chain
    join public.messages parent on parent.id = chain.parent_message_id
      and parent.user_id = auth.uid()
      and parent.session_id = p_session_id
    where not parent.id = any(chain.visited)
      and chain.depth + 1 < least(greatest(coalesce(p_limit, 100), 1), 200)
  )
  select
    id, session_id, role, content, created_at, client_id, client_created_at,
    meta, parent_message_id, branch_position, import_source, external_message_id, depth
  from chain
  order by depth desc;
$function$;

revoke all on function public.veyr_chat_branch_segment(uuid, uuid, integer) from public, anon;
grant execute on function public.veyr_chat_branch_segment(uuid, uuid, integer) to authenticated, service_role;
