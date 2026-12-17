-- Compact temporary chat-generation payloads after their recovery window.
-- Canonical chat messages remain untouched. The small generation ledger is retained.

alter table public.veyr_chat_generations
  add column if not exists payload_compacted_at timestamptz;

create index if not exists idx_veyr_chat_generations_payload_retention
  on public.veyr_chat_generations((coalesce(provider_completed_at, updated_at)))
  where state in ('completed','failed','stopped')
    and payload_compacted_at is null;

-- Keep cleanup independent from worker/finalize RPC implementations. Any detached
-- generation that reaches a terminal worker state sheds resumable-only state.
create or replace function private.veyr_trim_terminal_generation_runtime()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.background_mode = 'detached'
     and new.worker_state in ('completed','failed','cancelled') then
    new.runner_snapshot := '{}'::jsonb;
    new.partial_reasoning := '';
  end if;
  return new;
end
$function$;

revoke all on function private.veyr_trim_terminal_generation_runtime()
  from public, anon, authenticated;
grant execute on function private.veyr_trim_terminal_generation_runtime()
  to service_role;

drop trigger if exists veyr_trim_terminal_generation_runtime
  on public.veyr_chat_generations;
create trigger veyr_trim_terminal_generation_runtime
before insert or update on public.veyr_chat_generations
for each row
execute function private.veyr_trim_terminal_generation_runtime();

-- Tool receipts are only needed while a detached generation can still resume.
-- Once a canonical assistant message exists for a completed generation, they
-- no longer protect against duplicate side effects.
create or replace function private.veyr_drop_completed_generation_tool_receipts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.background_mode = 'detached'
     and new.state = 'completed'
     and new.assistant_message_id is not null then
    if tg_op = 'INSERT' then
      delete from public.veyr_chat_worker_tool_executions
      where generation_id = new.id;
    elsif old.state is distinct from new.state
       or old.assistant_message_id is distinct from new.assistant_message_id then
      delete from public.veyr_chat_worker_tool_executions
      where generation_id = new.id;
    end if;
  end if;
  return new;
end
$function$;

revoke all on function private.veyr_drop_completed_generation_tool_receipts()
  from public, anon, authenticated;
grant execute on function private.veyr_drop_completed_generation_tool_receipts()
  to service_role;

drop trigger if exists veyr_drop_completed_generation_tool_receipts
  on public.veyr_chat_generations;
create trigger veyr_drop_completed_generation_tool_receipts
after insert or update on public.veyr_chat_generations
for each row
execute function private.veyr_drop_completed_generation_tool_receipts();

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
  -- Older foreground generations may already have a canonical assistant message
  -- but lack the ledger link. Link by the stable client id before compaction.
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

  -- Completed replies already live canonically in messages. Preserve a 24-hour
  -- recovery window, then remove duplicate request and partial payloads.
  update public.veyr_chat_generations g
  set
    request_snapshot = '{}'::jsonb,
    runner_snapshot = '{}'::jsonb,
    partial_content = '',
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
    and (r.response_body is not null or r.response_headers <> '{}'::jsonb)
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

-- Named cron.schedule is an upsert: reapplying the migration keeps one job.
select cron.schedule(
  'veyr-chat-generation-payload-retention',
  '23 */6 * * *',
  'select public.veyr_cleanup_chat_generation_payloads();'
);

notify pgrst, 'reload schema';
