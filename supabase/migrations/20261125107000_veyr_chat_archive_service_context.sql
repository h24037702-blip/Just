-- Efficient branch-aware archive context for the server-side MCP.
-- This accepts an explicit owner id because hamster-mcp runs with service_role.
-- It is intentionally NOT executable by browser/authenticated clients.

create or replace function public.veyr_chat_archive_context_service(
  p_user_id uuid,
  p_message_id uuid,
  p_before integer default 4,
  p_after integer default 4
)
returns table (
  "position" integer,
  id uuid,
  session_id uuid,
  role text,
  content text,
  created_at timestamptz,
  parent_message_id uuid,
  branch_position integer
)
language sql
stable
security invoker
set search_path = ''
as $function$
  with recursive
  requested as (
    select
      least(greatest(coalesce(p_before, 4), 0), 20) as before_limit,
      least(greatest(coalesce(p_after, 4), 0), 20) as after_limit
  ),
  target as (
    select m.id, m.session_id, m.role, m.content, m.created_at,
           m.parent_message_id, coalesce(m.branch_position, 0) as branch_position
    from public.messages m
    where m.user_id = p_user_id and m.id = p_message_id
    limit 1
  ),
  session_tip as (
    select s.current_message_id
    from public.sessions s
    join target t on t.session_id = s.id
    where s.user_id = p_user_id
    limit 1
  ),
  current_path as (
    select m.id, m.parent_message_id, 0 as depth
    from public.messages m
    join session_tip st on st.current_message_id = m.id
    join target t on t.session_id = m.session_id
    where m.user_id = p_user_id
    union all
    select parent.id, parent.parent_message_id, cp.depth + 1
    from current_path cp
    join public.messages parent on parent.id = cp.parent_message_id
    join target t on t.session_id = parent.session_id
    where parent.user_id = p_user_id and cp.depth < 5000
  ),
  ancestors as (
    select m.id, m.session_id, m.role, m.content, m.created_at,
           m.parent_message_id, coalesce(m.branch_position, 0) as branch_position,
           1 as depth
    from target t
    join public.messages m on m.id = t.parent_message_id
    cross join requested r
    where m.user_id = p_user_id and r.before_limit > 0
    union all
    select m.id, m.session_id, m.role, m.content, m.created_at,
           m.parent_message_id, coalesce(m.branch_position, 0) as branch_position,
           a.depth + 1
    from ancestors a
    join public.messages m on m.id = a.parent_message_id
    cross join requested r
    where m.user_id = p_user_id and a.depth < r.before_limit
  ),
  descendants as (
    select t.id, t.session_id, t.role, t.content, t.created_at,
           t.parent_message_id, t.branch_position, 0 as depth
    from target t
    union all
    select child.id, child.session_id, child.role, child.content, child.created_at,
           child.parent_message_id, child.branch_position, d.depth + 1
    from descendants d
    cross join requested r
    join lateral (
      select m.id, m.session_id, m.role, m.content, m.created_at,
             m.parent_message_id, coalesce(m.branch_position, 0) as branch_position
      from public.messages m
      left join current_path cp on cp.id = m.id
      where m.user_id = p_user_id
        and m.session_id = d.session_id
        and m.parent_message_id = d.id
      order by
        case when cp.id is not null then 0 else 1 end,
        coalesce(m.branch_position, 0) desc,
        m.created_at desc,
        m.id desc
      limit 1
    ) child on true
    where d.depth < r.after_limit
  )
  select -a.depth as "position", a.id, a.session_id, a.role, a.content, a.created_at,
         a.parent_message_id, a.branch_position
  from ancestors a
  union all
  select 0, t.id, t.session_id, t.role, t.content, t.created_at,
         t.parent_message_id, t.branch_position
  from target t
  union all
  select d.depth, d.id, d.session_id, d.role, d.content, d.created_at,
         d.parent_message_id, d.branch_position
  from descendants d
  where d.depth > 0
  order by "position";
$function$;

revoke all on function public.veyr_chat_archive_context_service(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.veyr_chat_archive_context_service(uuid, uuid, integer, integer) to service_role;

comment on function public.veyr_chat_archive_context_service(uuid, uuid, integer, integer) is
  'Service-role-only coherent branch context for chat archive MCP. Prefers the session current branch when target is on it; otherwise follows one deterministic descendant branch.';
