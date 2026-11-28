-- Veyr RP branch topology.
-- Existing linear RP rooms are preserved and backfilled into one branch.

alter table public.rp_sessions
  add column if not exists current_message_id uuid,
  add column if not exists root_message_id uuid;

alter table public.rp_messages
  add column if not exists parent_message_id uuid,
  add column if not exists branch_position integer;

create unique index if not exists uq_rp_sessions_user_id_id
  on public.rp_sessions(user_id, id);

create unique index if not exists uq_rp_messages_owner_session_id
  on public.rp_messages(user_id, session_id, id);

create index if not exists idx_rp_messages_parent
  on public.rp_messages(user_id, session_id, parent_message_id, created_at);

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'rp_messages_parent_same_session_fkey'
      and conrelid = 'public.rp_messages'::regclass
  ) then
    alter table public.rp_messages
      add constraint rp_messages_parent_same_session_fkey
      foreign key (user_id, session_id, parent_message_id)
      references public.rp_messages(user_id, session_id, id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'rp_messages_parent_not_self_check'
      and conrelid = 'public.rp_messages'::regclass
  ) then
    alter table public.rp_messages
      add constraint rp_messages_parent_not_self_check
      check (parent_message_id is null or parent_message_id <> id);
  end if;
end
$constraints$;

with branchless_sessions as (
  select user_id, session_id
  from public.rp_messages
  group by user_id, session_id
  having count(*) filter (where parent_message_id is not null) = 0
), ordered as (
  select
    m.id,
    m.user_id,
    m.session_id,
    lag(m.id) over (
      partition by m.user_id, m.session_id
      order by m.created_at, coalesce(m.client_created_at, m.created_at), m.id
    ) as previous_id
  from public.rp_messages m
  join branchless_sessions b
    on b.user_id = m.user_id and b.session_id = m.session_id
)
update public.rp_messages m
set parent_message_id = o.previous_id,
    branch_position = coalesce(m.branch_position, 0)
from ordered o
where m.id = o.id
  and m.user_id = o.user_id
  and m.session_id = o.session_id;

with ranked as (
  select
    m.user_id,
    m.session_id,
    first_value(m.id) over (
      partition by m.user_id, m.session_id
      order by m.created_at, coalesce(m.client_created_at, m.created_at), m.id
    ) as root_id,
    first_value(m.id) over (
      partition by m.user_id, m.session_id
      order by m.created_at desc, coalesce(m.client_created_at, m.created_at) desc, m.id desc
    ) as tip_id
  from public.rp_messages m
), one_per_session as (
  select distinct user_id, session_id, root_id, tip_id from ranked
)
update public.rp_sessions s
set root_message_id = coalesce(s.root_message_id, r.root_id),
    current_message_id = coalesce(s.current_message_id, r.tip_id)
from one_per_session r
where s.user_id = r.user_id and s.id = r.session_id;

create table if not exists public.veyr_rp_branch_compression_cache (
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  branch_tip_message_id uuid not null,
  compressed_up_to_message_id uuid not null,
  summary_text text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, conversation_id, branch_tip_message_id),
  constraint veyr_rp_branch_cache_session_fkey
    foreign key (user_id, conversation_id)
    references public.rp_sessions(user_id, id)
    on delete cascade,
  constraint veyr_rp_branch_cache_tip_fkey
    foreign key (user_id, conversation_id, branch_tip_message_id)
    references public.rp_messages(user_id, session_id, id)
    on delete cascade,
  constraint veyr_rp_branch_cache_progress_fkey
    foreign key (user_id, conversation_id, compressed_up_to_message_id)
    references public.rp_messages(user_id, session_id, id)
    on delete cascade
);

alter table public.veyr_rp_branch_compression_cache enable row level security;
revoke all on table public.veyr_rp_branch_compression_cache from anon;
grant select, insert, update, delete on table public.veyr_rp_branch_compression_cache to authenticated, service_role;

drop policy if exists veyr_rp_branch_cache_select_own on public.veyr_rp_branch_compression_cache;
create policy veyr_rp_branch_cache_select_own on public.veyr_rp_branch_compression_cache
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists veyr_rp_branch_cache_insert_own on public.veyr_rp_branch_compression_cache;
create policy veyr_rp_branch_cache_insert_own on public.veyr_rp_branch_compression_cache
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists veyr_rp_branch_cache_update_own on public.veyr_rp_branch_compression_cache;
create policy veyr_rp_branch_cache_update_own on public.veyr_rp_branch_compression_cache
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists veyr_rp_branch_cache_delete_own on public.veyr_rp_branch_compression_cache;
create policy veyr_rp_branch_cache_delete_own on public.veyr_rp_branch_compression_cache
  for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.veyr_rp_branch_path(
  p_session_id uuid,
  p_tip_message_id uuid default null
)
returns table (
  id uuid, session_id uuid, user_id uuid, role text, content text,
  created_at timestamptz, client_id uuid, client_created_at timestamptz,
  meta jsonb, parent_message_id uuid, branch_position integer, depth integer
)
language sql stable security invoker set search_path = ''
as $function$
  with recursive selected_tip as (
    select coalesce(
      p_tip_message_id,
      s.current_message_id,
      (
        select m.id from public.rp_messages m
        where m.user_id = auth.uid() and m.session_id = p_session_id
        order by m.created_at desc, coalesce(m.client_created_at, m.created_at) desc, m.id desc
        limit 1
      )
    ) as id
    from public.rp_sessions s
    where s.id = p_session_id and s.user_id = auth.uid()
  ), chain as (
    select
      m.id, m.session_id, m.user_id, m.role, m.content, m.created_at,
      m.client_id, m.client_created_at, m.meta, m.parent_message_id,
      m.branch_position, 0 as depth, array[m.id]::uuid[] as visited
    from public.rp_messages m
    join selected_tip t on t.id = m.id
    where m.user_id = auth.uid() and m.session_id = p_session_id
    union all
    select
      p.id, p.session_id, p.user_id, p.role, p.content, p.created_at,
      p.client_id, p.client_created_at, p.meta, p.parent_message_id,
      p.branch_position, c.depth + 1, c.visited || p.id
    from chain c
    join public.rp_messages p
      on p.id = c.parent_message_id
      and p.user_id = auth.uid()
      and p.session_id = p_session_id
    where not p.id = any(c.visited) and c.depth < 10000
  )
  select id, session_id, user_id, role, content, created_at, client_id,
    client_created_at, meta, parent_message_id, branch_position, depth
  from chain
  order by depth desc;
$function$;

revoke all on function public.veyr_rp_branch_path(uuid, uuid) from public, anon;
grant execute on function public.veyr_rp_branch_path(uuid, uuid) to authenticated, service_role;

create or replace function public.veyr_append_rp_message(
  p_session_id uuid,
  p_role text,
  p_content text,
  p_meta jsonb default '{}'::jsonb,
  p_created_at timestamptz default null,
  p_parent_message_id uuid default null,
  p_use_current_parent boolean default true
)
returns table (
  id uuid, session_id uuid, user_id uuid, role text, content text,
  created_at timestamptz, client_id uuid, client_created_at timestamptz,
  meta jsonb, parent_message_id uuid, branch_position integer,
  current_message_id uuid, root_message_id uuid
)
language plpgsql security invoker set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  v_parent uuid := p_parent_message_id;
  v_current uuid;
  v_root uuid;
  v_position integer;
  v_message public.rp_messages%rowtype;
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if btrim(coalesce(p_role, '')) = '' then raise exception 'RP role is required' using errcode = '22023'; end if;
  if btrim(coalesce(p_content, '')) = '' then raise exception 'RP content is required' using errcode = '22023'; end if;

  select s.current_message_id, s.root_message_id
  into v_current, v_root
  from public.rp_sessions s
  where s.id = p_session_id and s.user_id = owner_id
  for update;
  if not found then raise exception 'RP session not found' using errcode = 'P0002'; end if;

  if p_use_current_parent and v_parent is null then v_parent := v_current; end if;
  if v_parent is not null and not exists (
    select 1 from public.rp_messages m
    where m.id = v_parent and m.user_id = owner_id and m.session_id = p_session_id
  ) then raise exception 'RP parent message not found in session' using errcode = 'P0002'; end if;

  select coalesce(max(m.branch_position), -1) + 1 into v_position
  from public.rp_messages m
  where m.user_id = owner_id and m.session_id = p_session_id
    and m.parent_message_id is not distinct from v_parent;

  insert into public.rp_messages (
    user_id, session_id, role, content, meta, created_at,
    client_id, client_created_at, parent_message_id, branch_position
  ) values (
    owner_id, p_session_id, btrim(p_role), p_content, coalesce(p_meta, '{}'::jsonb),
    coalesce(p_created_at, now()), gen_random_uuid(), p_created_at, v_parent, v_position
  ) returning * into v_message;

  v_current := v_message.id;
  if v_root is null and v_parent is null then v_root := v_message.id; end if;

  update public.rp_sessions s
  set current_message_id = v_current,
      root_message_id = coalesce(s.root_message_id, v_root),
      updated_at = now()
  where s.id = p_session_id and s.user_id = owner_id
  returning s.root_message_id into v_root;

  return query select
    v_message.id, v_message.session_id, v_message.user_id, v_message.role,
    v_message.content, v_message.created_at, v_message.client_id,
    v_message.client_created_at, v_message.meta, v_message.parent_message_id,
    v_message.branch_position, v_current, v_root;
end
$function$;

revoke all on function public.veyr_append_rp_message(uuid, text, text, jsonb, timestamptz, uuid, boolean) from public, anon;
grant execute on function public.veyr_append_rp_message(uuid, text, text, jsonb, timestamptz, uuid, boolean) to authenticated, service_role;

create or replace function public.veyr_set_current_rp_branch(p_session_id uuid, p_tip_message_id uuid)
returns boolean
language plpgsql security invoker set search_path = ''
as $function$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.rp_messages m
    where m.id = p_tip_message_id and m.user_id = owner_id and m.session_id = p_session_id
  ) then raise exception 'RP message not found in session' using errcode = 'P0002'; end if;
  update public.rp_sessions s
  set current_message_id = p_tip_message_id, updated_at = now()
  where s.user_id = owner_id and s.id = p_session_id;
  return found;
end
$function$;

revoke all on function public.veyr_set_current_rp_branch(uuid, uuid) from public, anon;
grant execute on function public.veyr_set_current_rp_branch(uuid, uuid) to authenticated, service_role;

create or replace function public.veyr_switch_rp_sibling(p_message_id uuid, p_direction integer)
returns table (
  session_id uuid, selected_message_id uuid, tip_message_id uuid,
  sibling_index integer, sibling_count integer
)
language plpgsql security invoker set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  v_session_id uuid;
  v_parent_id uuid;
  v_current_index integer;
  v_target_index integer;
  v_sibling_count integer;
  v_selected uuid;
  v_tip uuid;
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_direction not in (-1, 1) then raise exception 'direction must be -1 or 1' using errcode = '22023'; end if;

  select m.session_id, m.parent_message_id into v_session_id, v_parent_id
  from public.rp_messages m where m.id = p_message_id and m.user_id = owner_id;
  if v_session_id is null then raise exception 'RP message not found' using errcode = 'P0002'; end if;

  with siblings as (
    select m.id,
      row_number() over (order by coalesce(m.branch_position,2147483647),m.created_at,m.id)::integer idx,
      count(*) over ()::integer cnt
    from public.rp_messages m
    where m.user_id = owner_id and m.session_id = v_session_id
      and m.parent_message_id is not distinct from v_parent_id
  )
  select idx,cnt into v_current_index,v_sibling_count from siblings where id = p_message_id;

  v_target_index := v_current_index + p_direction;
  if v_target_index < 1 or v_target_index > v_sibling_count then
    return query select v_session_id,p_message_id,p_message_id,v_current_index,v_sibling_count;
    return;
  end if;

  with siblings as (
    select m.id,
      row_number() over (order by coalesce(m.branch_position,2147483647),m.created_at,m.id)::integer idx
    from public.rp_messages m
    where m.user_id = owner_id and m.session_id = v_session_id
      and m.parent_message_id is not distinct from v_parent_id
  )
  select id into v_selected from siblings where idx = v_target_index;

  with recursive descendants as (
    select m.id,m.created_at,0 depth,array[m.id]::uuid[] visited
    from public.rp_messages m
    where m.id=v_selected and m.user_id=owner_id and m.session_id=v_session_id
    union all
    select ch.id,ch.created_at,d.depth+1,d.visited||ch.id
    from descendants d
    join public.rp_messages ch
      on ch.parent_message_id=d.id and ch.user_id=owner_id and ch.session_id=v_session_id
    where not ch.id=any(d.visited) and d.depth<10000
  ), leaves as (
    select d.* from descendants d
    where not exists (
      select 1 from public.rp_messages c
      where c.user_id=owner_id and c.session_id=v_session_id and c.parent_message_id=d.id
    )
  )
  select id into v_tip from leaves
  order by depth desc,created_at desc,id desc limit 1;

  v_tip := coalesce(v_tip,v_selected);
  update public.rp_sessions s set current_message_id=v_tip,updated_at=now()
  where s.user_id=owner_id and s.id=v_session_id;

  return query select v_session_id,v_selected,v_tip,v_target_index,v_sibling_count;
end
$function$;

revoke all on function public.veyr_switch_rp_sibling(uuid, integer) from public, anon;
grant execute on function public.veyr_switch_rp_sibling(uuid, integer) to authenticated, service_role;

create or replace function public.veyr_delete_rp_message(p_message_id uuid)
returns table (session_id uuid,current_message_id uuid,root_message_id uuid)
language plpgsql security invoker set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  v_session_id uuid;
  v_parent_id uuid;
  v_current uuid;
  v_root uuid;
  v_new_root uuid;
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select m.session_id,m.parent_message_id into v_session_id,v_parent_id
  from public.rp_messages m where m.id=p_message_id and m.user_id=owner_id for update;
  if v_session_id is null then raise exception 'RP message not found' using errcode = 'P0002'; end if;

  select s.current_message_id,s.root_message_id into v_current,v_root
  from public.rp_sessions s where s.id=v_session_id and s.user_id=owner_id for update;

  update public.rp_messages ch set parent_message_id=v_parent_id
  where ch.user_id=owner_id and ch.session_id=v_session_id and ch.parent_message_id=p_message_id;

  delete from public.rp_messages m
  where m.id=p_message_id and m.user_id=owner_id and m.session_id=v_session_id;

  if v_current=p_message_id then v_current:=v_parent_id; end if;
  if v_root=p_message_id then
    if v_current is not null then
      with recursive ancestors as (
        select m.id,m.parent_message_id,0 depth,array[m.id]::uuid[] visited
        from public.rp_messages m
        where m.id=v_current and m.user_id=owner_id and m.session_id=v_session_id
        union all
        select p.id,p.parent_message_id,a.depth+1,a.visited||p.id
        from ancestors a join public.rp_messages p
          on p.id=a.parent_message_id and p.user_id=owner_id and p.session_id=v_session_id
        where not p.id=any(a.visited) and a.depth<10000
      )
      select id into v_new_root from ancestors order by depth desc limit 1;
    end if;
    if v_new_root is null then
      select m.id into v_new_root from public.rp_messages m
      where m.user_id=owner_id and m.session_id=v_session_id and m.parent_message_id is null
      order by m.created_at,coalesce(m.client_created_at,m.created_at),m.id limit 1;
    end if;
    v_root:=v_new_root;
  end if;

  delete from public.veyr_rp_branch_compression_cache c
  where c.user_id=owner_id and c.conversation_id=v_session_id;

  update public.rp_sessions s
  set current_message_id=v_current,root_message_id=v_root,updated_at=now()
  where s.id=v_session_id and s.user_id=owner_id;

  return query select v_session_id,v_current,v_root;
end
$function$;

revoke all on function public.veyr_delete_rp_message(uuid) from public, anon;
grant execute on function public.veyr_delete_rp_message(uuid) to authenticated, service_role;

comment on column public.rp_messages.parent_message_id is 'Parent edge in the RP message tree; null is a branch root.';
comment on column public.rp_sessions.current_message_id is 'Current selected RP branch leaf.';
comment on table public.veyr_rp_branch_compression_cache is 'Branch-scoped RP summaries; sibling branches cannot overwrite each other.';
