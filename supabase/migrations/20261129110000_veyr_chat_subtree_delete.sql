-- Preview and delete one chat subtree without touching sibling branches.
-- Root messages are deliberately excluded: deleting the root is a conversation deletion, not branch pruning.

create or replace function public.veyr_preview_chat_branch_delete(p_message_id uuid)
returns table (
  session_id uuid,
  delete_count integer,
  sibling_count integer,
  current_inside_branch boolean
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
  v_delete_ids uuid[];
  v_delete_count integer;
  v_sibling_count integer;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select m.session_id, m.parent_message_id
  into v_session_id, v_parent_id
  from public.messages m
  where m.id = p_message_id and m.user_id = owner_id;

  if v_session_id is null then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  if v_parent_id is null then
    raise exception 'root message cannot be deleted as a branch' using errcode = '22023';
  end if;

  select s.current_message_id
  into v_current
  from public.sessions s
  where s.id = v_session_id and s.user_id = owner_id;

  with recursive subtree as (
    select m.id, 0 as depth, array[m.id]::uuid[] as visited
    from public.messages m
    where m.id = p_message_id
      and m.user_id = owner_id
      and m.session_id = v_session_id
    union all
    select child.id, tree.depth + 1, tree.visited || child.id
    from subtree tree
    join public.messages child
      on child.parent_message_id = tree.id
      and child.user_id = owner_id
      and child.session_id = v_session_id
    where not child.id = any(tree.visited)
      and tree.depth < 10000
  )
  select array_agg(tree.id), count(*)::integer
  into v_delete_ids, v_delete_count
  from subtree tree;

  select count(*)::integer
  into v_sibling_count
  from public.messages sibling
  where sibling.user_id = owner_id
    and sibling.session_id = v_session_id
    and sibling.parent_message_id is not distinct from v_parent_id
    and sibling.id <> p_message_id;

  return query
  select
    v_session_id,
    coalesce(v_delete_count, 0),
    coalesce(v_sibling_count, 0),
    v_current is not null and v_current = any(coalesce(v_delete_ids, '{}'::uuid[]));
end
$function$;

revoke all on function public.veyr_preview_chat_branch_delete(uuid) from public, anon;
grant execute on function public.veyr_preview_chat_branch_delete(uuid) to authenticated, service_role;


create or replace function public.veyr_delete_chat_branch(p_message_id uuid)
returns table (
  session_id uuid,
  current_message_id uuid,
  root_message_id uuid,
  deleted_count integer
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
  v_delete_ids uuid[];
  v_delete_count integer;
  v_current_inside boolean := false;
  v_target_index integer;
  v_fallback_seed uuid;
  v_fallback_tip uuid;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select m.session_id, m.parent_message_id
  into v_session_id, v_parent_id
  from public.messages m
  where m.id = p_message_id and m.user_id = owner_id
  for update;

  if v_session_id is null then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  if v_parent_id is null then
    raise exception 'root message cannot be deleted as a branch' using errcode = '22023';
  end if;

  select s.current_message_id, s.root_message_id
  into v_current, v_root
  from public.sessions s
  where s.id = v_session_id and s.user_id = owner_id
  for update;

  with recursive subtree as (
    select m.id, 0 as depth, array[m.id]::uuid[] as visited
    from public.messages m
    where m.id = p_message_id
      and m.user_id = owner_id
      and m.session_id = v_session_id
    union all
    select child.id, tree.depth + 1, tree.visited || child.id
    from subtree tree
    join public.messages child
      on child.parent_message_id = tree.id
      and child.user_id = owner_id
      and child.session_id = v_session_id
    where not child.id = any(tree.visited)
      and tree.depth < 10000
  )
  select array_agg(tree.id), count(*)::integer
  into v_delete_ids, v_delete_count
  from subtree tree;

  if coalesce(v_delete_count, 0) = 0 then
    raise exception 'branch not found' using errcode = 'P0002';
  end if;

  v_current_inside := v_current is not null and v_current = any(v_delete_ids);

  if v_current_inside then
    with siblings as (
      select
        m.id,
        row_number() over (
          order by coalesce(m.branch_position, 2147483647), m.created_at, coalesce(m.client_created_at, m.created_at), m.id
        )::integer as idx
      from public.messages m
      where m.user_id = owner_id
        and m.session_id = v_session_id
        and m.parent_message_id is not distinct from v_parent_id
    )
    select s.idx into v_target_index
    from siblings s
    where s.id = p_message_id;

    with siblings as (
      select
        m.id,
        row_number() over (
          order by coalesce(m.branch_position, 2147483647), m.created_at, coalesce(m.client_created_at, m.created_at), m.id
        )::integer as idx
      from public.messages m
      where m.user_id = owner_id
        and m.session_id = v_session_id
        and m.parent_message_id is not distinct from v_parent_id
    )
    select s.id into v_fallback_seed
    from siblings s
    where s.id <> p_message_id
    order by abs(s.idx - v_target_index), s.idx
    limit 1;

    if v_fallback_seed is not null then
      with recursive descendants as (
        select m.id, m.created_at, 0 as depth, array[m.id]::uuid[] as visited
        from public.messages m
        where m.id = v_fallback_seed
          and m.user_id = owner_id
          and m.session_id = v_session_id
        union all
        select child.id, child.created_at, d.depth + 1, d.visited || child.id
        from descendants d
        join public.messages child
          on child.parent_message_id = d.id
          and child.user_id = owner_id
          and child.session_id = v_session_id
        where not child.id = any(d.visited)
          and d.depth < 10000
      ), leaves as (
        select d.*
        from descendants d
        where not exists (
          select 1
          from public.messages child
          where child.user_id = owner_id
            and child.session_id = v_session_id
            and child.parent_message_id = d.id
        )
      )
      select leaf.id into v_fallback_tip
      from leaves leaf
      order by leaf.depth desc, leaf.created_at desc, leaf.id desc
      limit 1;
    end if;

    v_fallback_tip := coalesce(v_fallback_tip, v_parent_id);
  else
    v_fallback_tip := v_current;
  end if;

  -- The message tree uses ON DELETE RESTRICT. Detach only rows that are all
  -- inside the doomed subtree, then delete them in one atomic transaction.
  update public.messages m
  set parent_message_id = null
  where m.user_id = owner_id
    and m.session_id = v_session_id
    and m.id = any(v_delete_ids);

  delete from public.messages m
  where m.user_id = owner_id
    and m.session_id = v_session_id
    and m.id = any(v_delete_ids);

  delete from public.veyr_branch_compression_cache cache
  where cache.user_id = owner_id
    and cache.conversation_id = v_session_id;

  update public.sessions s
  set current_message_id = v_fallback_tip,
      updated_at = now()
  where s.id = v_session_id and s.user_id = owner_id;

  return query
  select v_session_id, v_fallback_tip, v_root, v_delete_count;
end
$function$;

revoke all on function public.veyr_delete_chat_branch(uuid) from public, anon;
grant execute on function public.veyr_delete_chat_branch(uuid) to authenticated, service_role;
