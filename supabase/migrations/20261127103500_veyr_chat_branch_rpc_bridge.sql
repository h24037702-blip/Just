-- Restore Veyr chat branch RPCs required by runtime generation and reroll.
-- Additive only: no message/session rows are deleted or rewritten here.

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

-- Switch between sibling branches while preserving the full descendant path.
create or replace function public.veyr_switch_chat_sibling(
  p_message_id uuid,
  p_direction integer
)
returns table (
  session_id uuid,
  selected_message_id uuid,
  tip_message_id uuid,
  sibling_index integer,
  sibling_count integer
)
language plpgsql
security invoker
set search_path = ''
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

  select m.session_id, m.parent_message_id
  into v_session_id, v_parent_id
  from public.messages m
  where m.id = p_message_id and m.user_id = owner_id;
  if v_session_id is null then raise exception 'message not found' using errcode = 'P0002'; end if;

  with siblings as (
    select
      m.id,
      row_number() over (order by coalesce(m.branch_position, 2147483647), m.created_at, m.id)::integer as idx,
      count(*) over ()::integer as cnt
    from public.messages m
    where m.user_id = owner_id
      and m.session_id = v_session_id
      and m.parent_message_id is not distinct from v_parent_id
  )
  select s.idx, s.cnt into v_current_index, v_sibling_count
  from siblings s where s.id = p_message_id;

  v_target_index := v_current_index + p_direction;
  if v_target_index < 1 or v_target_index > v_sibling_count then
    return query select v_session_id, p_message_id, p_message_id, v_current_index, v_sibling_count;
    return;
  end if;

  with siblings as (
    select
      m.id,
      row_number() over (order by coalesce(m.branch_position, 2147483647), m.created_at, m.id)::integer as idx
    from public.messages m
    where m.user_id = owner_id
      and m.session_id = v_session_id
      and m.parent_message_id is not distinct from v_parent_id
  )
  select s.id into v_selected from siblings s where s.idx = v_target_index;

  with recursive descendants as (
    select m.id, m.created_at, 0 as depth, array[m.id]::uuid[] as visited
    from public.messages m
    where m.id = v_selected and m.user_id = owner_id and m.session_id = v_session_id
    union all
    select child.id, child.created_at, d.depth + 1, d.visited || child.id
    from descendants d
    join public.messages child on child.parent_message_id = d.id
      and child.user_id = owner_id
      and child.session_id = v_session_id
    where not child.id = any(d.visited)
      and d.depth < 10000
  ), leaves as (
    select d.*
    from descendants d
    where not exists (
      select 1 from public.messages c
      where c.user_id = owner_id and c.session_id = v_session_id and c.parent_message_id = d.id
    )
  )
  select l.id into v_tip
  from leaves l
  order by l.depth desc, l.created_at desc, l.id desc
  limit 1;

  v_tip := coalesce(v_tip, v_selected);
  update public.sessions s
  set current_message_id = v_tip,
      updated_at = now()
  where s.user_id = owner_id and s.id = v_session_id;

  return query select v_session_id, v_selected, v_tip, v_target_index, v_sibling_count;
end
$function$;

revoke all on function public.veyr_switch_chat_sibling(uuid, integer) from public, anon;
grant execute on function public.veyr_switch_chat_sibling(uuid, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
