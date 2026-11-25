-- Deleting one visible message must not silently delete its entire descendant branch.
do $constraint$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'messages_parent_same_session_fkey'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages drop constraint messages_parent_same_session_fkey;
  end if;
  alter table public.messages
    add constraint messages_parent_same_session_fkey
    foreign key (user_id, session_id, parent_message_id)
    references public.messages(user_id, session_id, id)
    on delete restrict;
end
$constraint$;

create or replace function public.veyr_delete_chat_message(p_message_id uuid)
returns table (
  session_id uuid,
  current_message_id uuid,
  root_message_id uuid
)
language plpgsql
security invoker
set search_path = ''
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

  select m.session_id, m.parent_message_id
  into v_session_id, v_parent_id
  from public.messages m
  where m.id = p_message_id and m.user_id = owner_id
  for update;
  if v_session_id is null then raise exception 'message not found' using errcode = 'P0002'; end if;

  select s.current_message_id, s.root_message_id
  into v_current, v_root
  from public.sessions s
  where s.id = v_session_id and s.user_id = owner_id
  for update;

  -- Preserve descendants by reconnecting direct children to the deleted node's parent.
  update public.messages child
  set parent_message_id = v_parent_id
  where child.user_id = owner_id
    and child.session_id = v_session_id
    and child.parent_message_id = p_message_id;

  delete from public.messages m
  where m.id = p_message_id and m.user_id = owner_id and m.session_id = v_session_id;

  if v_current = p_message_id then
    v_current := v_parent_id;
  end if;

  if v_root = p_message_id then
    if v_current is not null then
      with recursive ancestors as (
        select m.id, m.parent_message_id, 0 as depth, array[m.id]::uuid[] as visited
        from public.messages m
        where m.id = v_current and m.user_id = owner_id and m.session_id = v_session_id
        union all
        select parent.id, parent.parent_message_id, a.depth + 1, a.visited || parent.id
        from ancestors a
        join public.messages parent on parent.id = a.parent_message_id
          and parent.user_id = owner_id and parent.session_id = v_session_id
        where not parent.id = any(a.visited) and a.depth < 10000
      )
      select a.id into v_new_root
      from ancestors a
      order by a.depth desc
      limit 1;
    end if;
    if v_new_root is null then
      select m.id into v_new_root
      from public.messages m
      where m.user_id = owner_id and m.session_id = v_session_id and m.parent_message_id is null
      order by m.created_at, coalesce(m.client_created_at, m.created_at), m.id
      limit 1;
    end if;
    v_root := v_new_root;
  end if;

  update public.sessions s
  set current_message_id = v_current,
      root_message_id = v_root,
      updated_at = now()
  where s.id = v_session_id and s.user_id = owner_id;

  return query select v_session_id, v_current, v_root;
end
$function$;

revoke all on function public.veyr_delete_chat_message(uuid) from public, anon;
grant execute on function public.veyr_delete_chat_message(uuid) to authenticated, service_role;
