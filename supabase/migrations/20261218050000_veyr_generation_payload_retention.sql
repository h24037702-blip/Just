-- Compact durable chat-generation payloads after their recovery window.
-- Canonical chat messages remain untouched. The generation ledger stays small and useful.

alter table public.veyr_chat_generations
  add column if not exists payload_compacted_at timestamptz;

create index if not exists idx_veyr_chat_generations_payload_retention
  on public.veyr_chat_generations(provider_completed_at, updated_at)
  where state in ('completed','failed','stopped')
    and payload_compacted_at is null;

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
      runner_snapshot = '{}'::jsonb,
      partial_reasoning = '',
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
      meta = coalesce(p_meta, '{}'::jsonb)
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
    partial_reasoning = '',
    runner_snapshot = '{}'::jsonb,
    state = 'completed',
    worker_state = 'completed',
    provider_completed_at = coalesce(provider_completed_at, now()),
    worker_id = null,
    worker_claim_token = null,
    worker_lease_expires_at = null,
    worker_last_error = null,
    updated_at = now()
  where id = g.id;

  -- Tool receipts only protect a live/retryable generation from duplicate side effects.
  -- Once the canonical assistant message is committed, keeping them adds no recovery value.
  delete from public.veyr_chat_worker_tool_executions
  where generation_id = g.id;

  return query select m.id, g.session_id, v_advanced;
end
$function$;

revoke all on function public.veyr_worker_finalize_chat_reply(uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.veyr_worker_finalize_chat_reply(uuid, uuid, text, jsonb)
  to service_role;

create or replace function public.veyr_finish_chat_generation_worker(
  p_generation_id uuid,
  p_claim_token uuid,
  p_outcome text,
  p_error text default null,
  p_retry_after_seconds integer default 0
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_updated integer := 0;
  v_worker_state text;
  v_generation_state text;
begin
  v_worker_state := case p_outcome
    when 'completed' then 'completed'
    when 'cancelled' then 'cancelled'
    when 'retry' then 'retry'
    else 'failed'
  end;

  v_generation_state := case p_outcome
    when 'completed' then 'completed'
    when 'cancelled' then 'stopped'
    when 'retry' then 'generating'
    else 'failed'
  end;

  update public.veyr_chat_generations
  set
    worker_state = v_worker_state,
    state = v_generation_state,
    runner_snapshot = case
      when v_worker_state = 'retry' then runner_snapshot
      else '{}'::jsonb
    end,
    partial_reasoning = case
      when v_worker_state = 'retry' then partial_reasoning
      else ''
    end,
    worker_id = null,
    worker_claim_token = null,
    worker_lease_expires_at = null,
    worker_next_attempt_at = case
      when v_worker_state = 'retry'
        then now() + make_interval(secs => greatest(1, least(coalesce(p_retry_after_seconds, 5), 3600)))
      else null
    end,
    worker_last_error = case when p_error is null then null else left(p_error, 2000) end,
    error_message = case
      when v_worker_state in ('failed','cancelled') and p_error is not null then left(p_error, 2000)
      when v_worker_state in ('completed','retry') then null
      else error_message
    end,
    provider_completed_at = case
      when v_generation_state in ('completed','failed','stopped')
        then coalesce(provider_completed_at, now())
      else provider_completed_at
    end,
    updated_at = now()
  where id = p_generation_id
    and worker_state = 'running'
    and worker_claim_token = p_claim_token;

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end
$function$;

revoke all on function public.veyr_finish_chat_generation_worker(uuid, uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.veyr_finish_chat_generation_worker(uuid, uuid, text, text, integer)
  to service_role;

create or replace function public.veyr_cleanup_chat_generation_payloads()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_linked integer := 0;
  v_completed integer := 0;
  v_failed integer := 0;
  v_rounds integer := 0;
  v_receipts integer := 0;
begin
  -- Older foreground generations may have a canonical assistant message but no
  -- assistant_message_id on the ledger. Link it before dropping duplicate text.
  update public.veyr_chat_generations g
  set assistant_message_id = m.id
  from public.messages m
  where g.state = 'completed'
    and g.assistant_message_id is null
    and coalesce(g.provider_completed_at, g.updated_at) < now() - interval '24 hours'
    and m.user_id = g.user_id
    and m.session_id = g.session_id
    and m.client_id::text = g.assistant_client_id;
  get diagnostics v_linked = row_count;

  -- Completed replies already live canonically in messages. Keep a 24-hour
  -- recovery window, then remove duplicate request/provider payloads.
  update public.veyr_chat_generations g
  set
    request_snapshot = '{}'::jsonb,
    runner_snapshot = '{}'::jsonb,
    partial_content = case when g.assistant_message_id is not null then '' else g.partial_content end,
    partial_reasoning = '',
    payload_compacted_at = now()
  where g.state = 'completed'
    and g.assistant_message_id is not null
    and g.payload_compacted_at is null
    and coalesce(g.provider_completed_at, g.updated_at) < now() - interval '24 hours';
  get diagnostics v_completed = row_count;

  -- Failed/stopped generations keep their recovery/debug payload for seven days.
  update public.veyr_chat_generations g
  set
    request_snapshot = '{}'::jsonb,
    runner_snapshot = '{}'::jsonb,
    partial_content = '',
    partial_reasoning = '',
    payload_compacted_at = now()
  where g.state in ('failed','stopped')
    and g.payload_compacted_at is null
    and coalesce(g.provider_completed_at, g.updated_at) < now() - interval '7 days';
  get diagnostics v_failed = row_count;

  update public.veyr_chat_generation_rounds r
  set
    response_body = null,
    response_headers = '{}'::jsonb
  from public.veyr_chat_generations g
  where r.generation_id = g.id
    and r.response_body is not null
    and (
      (g.state = 'completed'
        and g.assistant_message_id is not null
        and coalesce(g.provider_completed_at, g.updated_at) < now() - interval '24 hours')
      or
      (g.state in ('failed','stopped')
        and coalesce(g.provider_completed_at, g.updated_at) < now() - interval '7 days')
    );
  get diagnostics v_rounds = row_count;

  delete from public.veyr_chat_worker_tool_executions e
  using public.veyr_chat_generations g
  where e.generation_id = g.id
    and (
      (g.state = 'completed'
        and g.assistant_message_id is not null
        and coalesce(g.provider_completed_at, g.updated_at) < now() - interval '24 hours')
      or
      (g.state in ('failed','stopped')
        and coalesce(g.provider_completed_at, g.updated_at) < now() - interval '7 days')
    );
  get diagnostics v_receipts = row_count;

  return jsonb_build_object(
    'linked_messages', v_linked,
    'completed_generations_compacted', v_completed,
    'failed_or_stopped_generations_compacted', v_failed,
    'round_payloads_compacted', v_rounds,
    'tool_receipts_deleted', v_receipts
  );
end
$function$;

revoke all on function public.veyr_cleanup_chat_generation_payloads()
  from public, anon, authenticated;
grant execute on function public.veyr_cleanup_chat_generation_payloads()
  to service_role;

comment on function public.veyr_cleanup_chat_generation_payloads() is
  'Compacts temporary chat-generation payloads after recovery windows while preserving canonical messages and the small generation ledger.';

create extension if not exists pg_cron;

select cron.schedule(
  'veyr-chat-generation-payload-retention',
  '23 */6 * * *',
  'select public.veyr_cleanup_chat_generation_payloads();'
);

notify pgrst, 'reload schema';
