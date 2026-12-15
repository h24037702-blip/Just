-- Service-role-only finalization for detached chat workers.
-- Keeps the canonical chat tree intact and never rewinds a branch the user moved meanwhile.

create or replace function public.veyr_worker_finalize_chat_reply(
  p_generation_id uuid,
  p_claim_token uuid,
  p_content text,
  p_meta jsonb default '{}'::jsonb
)
returns table (
  message_id uuid,
  session_id uuid,
  advanced_current_tip boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  g public.veyr_chat_generations%rowtype;
  m public.messages%rowtype;
  v_client_id uuid;
  v_branch_position integer := 0;
  v_advanced boolean := false;
begin
  if btrim(coalesce(p_content, '')) = '' then
    raise exception 'assistant content is empty' using errcode = '22023';
  end if;

  select *
  into g
  from public.veyr_chat_generations
  where id = p_generation_id
    and worker_state = 'running'
    and worker_claim_token = p_claim_token
  for update;

  if not found then
    raise exception 'worker claim is stale or missing' using errcode = 'P0002';
  end if;

  if g.stop_requested then
    update public.veyr_chat_generations
    set
      worker_state = 'cancelled',
      state = case when state = 'completed' then state else 'stopped' end,
      worker_id = null,
      worker_claim_token = null,
      worker_lease_expires_at = null,
      updated_at = now()
    where id = g.id;
    return;
  end if;

  if g.user_message_id is null then
    raise exception 'generation has no persisted user message' using errcode = '22023';
  end if;

  begin
    v_client_id := g.assistant_client_id::uuid;
  exception when invalid_text_representation then
    raise exception 'assistant client id is not a uuid' using errcode = '22023';
  end;

  -- Serialize sibling position and current-tip advancement for this session.
  perform 1
  from public.sessions s
  where s.id = g.session_id and s.user_id = g.user_id
  for update;

  select *
  into m
  from public.messages existing
  where existing.user_id = g.user_id
    and existing.session_id = g.session_id
    and existing.client_id = v_client_id
  limit 1;

  if found then
    update public.messages
    set
      content = p_content,
      meta = coalesce(p_meta, '{}'::jsonb),
      updated_at = now()
    where id = m.id
    returning * into m;
  else
    select coalesce(max(existing.branch_position), -1) + 1
    into v_branch_position
    from public.messages existing
    where existing.user_id = g.user_id
      and existing.session_id = g.session_id
      and existing.parent_message_id = g.user_message_id;

    insert into public.messages (
      session_id,
      user_id,
      role,
      content,
      client_id,
      client_created_at,
      meta,
      parent_message_id,
      branch_position
    ) values (
      g.session_id,
      g.user_id,
      'assistant',
      p_content,
      v_client_id,
      now(),
      coalesce(p_meta, '{}'::jsonb),
      g.user_message_id,
      v_branch_position
    )
    returning * into m;
  end if;

  update public.sessions s
  set
    current_message_id = case
      when s.current_message_id = g.user_message_id then m.id
      else s.current_message_id
    end,
    updated_at = now()
  where s.id = g.session_id
    and s.user_id = g.user_id
  returning (current_message_id = m.id) into v_advanced;

  update public.veyr_chat_generations
  set
    assistant_message_id = m.id,
    partial_content = p_content,
    state = 'completed',
    worker_state = 'completed',
    provider_completed_at = coalesce(provider_completed_at, now()),
    worker_id = null,
    worker_claim_token = null,
    worker_lease_expires_at = null,
    worker_last_error = null,
    updated_at = now()
  where id = g.id;

  return query select m.id, g.session_id, v_advanced;
end
$function$;

revoke all on function public.veyr_worker_finalize_chat_reply(uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.veyr_worker_finalize_chat_reply(uuid, uuid, text, jsonb)
  to service_role;

comment on function public.veyr_worker_finalize_chat_reply(uuid, uuid, text, jsonb) is
  'Finalizes a claimed detached generation idempotently. Advances session current_message_id only when it still points at the generation user message.';

notify pgrst, 'reload schema';
