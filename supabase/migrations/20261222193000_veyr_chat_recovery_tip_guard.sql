-- Prevent late recovery of an older generation from rewinding sessions.current_message_id.
-- Keep the RPC signature stable for staged clients. The client transports one internal
-- guard bit inside p_meta; the function strips it before persisting message metadata.

create or replace function public.veyr_append_chat_message(
  p_session_id uuid,
  p_role text,
  p_content text,
  p_client_id uuid,
  p_client_created_at timestamptz,
  p_meta jsonb default '{}'::jsonb,
  p_parent_message_id uuid default null,
  p_use_current_parent boolean default true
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
  updated_at timestamptz
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  v_parent uuid := p_parent_message_id;
  v_branch_position integer := 0;
  v_message public.messages%rowtype;
  v_updated_at timestamptz;
  v_session_current uuid;
  v_guard_stale_parent_tip boolean :=
    coalesce((coalesce(p_meta, '{}'::jsonb)->>'__veyr_guard_stale_parent_tip')::boolean, false);
  v_persisted_meta jsonb :=
    coalesce(p_meta, '{}'::jsonb) - '__veyr_guard_stale_parent_tip';
begin
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_role not in ('user', 'assistant') then raise exception 'invalid role' using errcode = '22023'; end if;
  if btrim(coalesce(p_content, '')) = '' and p_role = 'user' then
    raise exception 'empty user message' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.sessions s where s.id = p_session_id and s.user_id = owner_id
  ) then raise exception 'session not found' using errcode = 'P0002'; end if;

  -- Serialize branch-tip decisions for this session.
  select s.current_message_id, s.updated_at
  into v_session_current, v_updated_at
  from public.sessions s
  where s.id = p_session_id and s.user_id = owner_id
  for update;

  if p_use_current_parent and v_parent is null then
    v_parent := v_session_current;
    if v_parent is null then
      select m.id into v_parent
      from public.messages m
      where m.user_id = owner_id and m.session_id = p_session_id
      order by m.created_at desc, coalesce(m.client_created_at, m.created_at) desc, m.id desc
      limit 1;
    end if;
  end if;

  if v_parent is not null and not exists (
    select 1 from public.messages m
    where m.id = v_parent and m.user_id = owner_id and m.session_id = p_session_id
  ) then raise exception 'parent message not found in session' using errcode = 'P0002'; end if;

  select coalesce(max(m.branch_position), -1) + 1 into v_branch_position
  from public.messages m
  where m.user_id = owner_id
    and m.session_id = p_session_id
    and m.parent_message_id is not distinct from v_parent;

  insert into public.messages (
    session_id, user_id, role, content, client_id, client_created_at, meta,
    parent_message_id, branch_position
  ) values (
    p_session_id, owner_id, p_role, p_content, p_client_id, p_client_created_at,
    v_persisted_meta, v_parent, v_branch_position
  )
  returning * into v_message;

  -- Normal sends/branch switches keep the historical behavior. Recovery writes use
  -- the guard: they may advance only when their parent is still the live session tip.
  if not v_guard_stale_parent_tip
     or v_parent is not distinct from v_session_current then
    update public.sessions s
    set current_message_id = v_message.id,
        root_message_id = case
          when s.root_message_id is null and v_parent is null then v_message.id
          else s.root_message_id
        end,
        updated_at = now()
    where s.id = p_session_id and s.user_id = owner_id
    returning s.updated_at into v_updated_at;
  end if;

  return query select
    v_message.id, v_message.session_id, v_message.role, v_message.content,
    v_message.created_at, v_message.client_id, v_message.client_created_at,
    v_message.meta, v_message.parent_message_id, v_message.branch_position,
    v_message.import_source, v_message.external_message_id, v_updated_at;
end
$function$;

revoke all on function public.veyr_append_chat_message(uuid, text, text, uuid, timestamptz, jsonb, uuid, boolean) from public, anon;
grant execute on function public.veyr_append_chat_message(uuid, text, text, uuid, timestamptz, jsonb, uuid, boolean) to authenticated, service_role;
