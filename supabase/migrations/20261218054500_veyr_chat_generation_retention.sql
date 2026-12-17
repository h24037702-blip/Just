-- Keep chat execution payloads temporary while preserving canonical messages.
-- Supabase Queues/PGMQ keeps durable jobs until they are explicitly removed; Veyr's
-- custom detached queue follows the same retention principle here without migrating
-- the already-integrated claim/lease/retry runtime.
--
-- Policy:
--   * completed/stopped generations immediately drop worker-only runner state;
--   * request snapshots (including completed/failed/stopped) live for a 24-hour recovery window;
--   * provider-round bodies and tool receipts live for at most 24 hours after terminal state;
--   * terminal generation ledgers live for 7 days, then disappear (messages remain canonical);
--   * abandoned non-terminal generations older than 7 days are also removed when no worker owns them.
--
-- We intentionally do not VACUUM from cron. Supabase/Postgres autovacuum reclaims dead
-- tuples/TOAST chunks asynchronously; forcing VACUUM FULL here would add locking and IO risk.

create schema if not exists private;

create or replace function private.veyr_slim_terminal_chat_generation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.state in ('completed', 'stopped') then
    -- The worker-only runner tail and hidden reasoning are no longer needed once
    -- the generation is terminal. Keep request_snapshot for the 24-hour recovery
    -- window because the returning client still uses userText/model settings for
    -- deterministic detached post-processing.
    new.runner_snapshot := '{}'::jsonb;
    new.partial_reasoning := '';
  end if;
  return new;
end
$function$;

drop trigger if exists veyr_slim_terminal_chat_generation
  on public.veyr_chat_generations;

create trigger veyr_slim_terminal_chat_generation
before insert or update on public.veyr_chat_generations
for each row
execute function private.veyr_slim_terminal_chat_generation();

create or replace function private.veyr_cleanup_chat_generation_payloads(
  p_payload_grace interval default interval '24 hours',
  p_row_retention interval default interval '7 days'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_payloads integer := 0;
  v_rounds integer := 0;
  v_tools integer := 0;
  v_terminal_rows integer := 0;
  v_stale_rows integer := 0;
  v_cron_rows integer := 0;
begin
  if p_payload_grace < interval '1 hour' then
    raise exception 'payload grace must be at least 1 hour' using errcode = '22023';
  end if;
  if p_row_retention < p_payload_grace then
    raise exception 'row retention must be >= payload grace' using errcode = '22023';
  end if;

  -- Failed jobs keep their recovery/debug snapshots for one grace window. Completed
  -- and stopped jobs were already slimmed by the trigger, so this is idempotent.
  update public.veyr_chat_generations g
  set
    request_snapshot = '{}'::jsonb,
    runner_snapshot = '{}'::jsonb,
    partial_reasoning = ''
  where g.state in ('completed', 'failed', 'stopped')
    and coalesce(g.provider_completed_at, g.updated_at, g.created_at) < now() - p_payload_grace
    and (
      g.request_snapshot <> '{}'::jsonb
      or g.runner_snapshot <> '{}'::jsonb
      or g.partial_reasoning <> ''
    );
  get diagnostics v_payloads = row_count;

  -- Round bodies may be several MiB and tool receipts can contain large arguments/results.
  -- Keep them only during the recovery window; the canonical assistant message survives.
  delete from public.veyr_chat_generation_rounds r
  using public.veyr_chat_generations g
  where r.generation_id = g.id
    and g.state in ('completed', 'failed', 'stopped')
    and coalesce(g.provider_completed_at, g.updated_at, g.created_at) < now() - p_payload_grace;
  get diagnostics v_rounds = row_count;

  delete from public.veyr_chat_worker_tool_executions e
  using public.veyr_chat_generations g
  where e.generation_id = g.id
    and g.state in ('completed', 'failed', 'stopped')
    and coalesce(g.provider_completed_at, g.updated_at, g.created_at) < now() - p_payload_grace;
  get diagnostics v_tools = row_count;

  -- The generation ledger is operational metadata, not conversation history. Removing
  -- an old ledger row cascades any forgotten execution children but never deletes messages.
  delete from public.veyr_chat_generations g
  where g.state in ('completed', 'failed', 'stopped')
    and coalesce(g.provider_completed_at, g.updated_at, g.created_at) < now() - p_row_retention;
  get diagnostics v_terminal_rows = row_count;

  -- Also bound abandoned foreground/recovery rows. Never touch queued/running/retry
  -- detached jobs; their lease/worker machinery remains authoritative.
  delete from public.veyr_chat_generations g
  where g.state in ('draft', 'saving_user', 'user_saved', 'generating', 'interrupted')
    and g.updated_at < now() - p_row_retention
    and coalesce(g.worker_state, 'idle') not in ('queued', 'running', 'retry');
  get diagnostics v_stale_rows = row_count;

  -- pg_cron does not prune its own history automatically. Keep only one week of
  -- this maintenance job's run records so the cleanup mechanism cannot become a leak.
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    delete from cron.job_run_details d
    where d.jobid in (
      select j.jobid from cron.job j where j.jobname = 'veyr-chat-generation-retention'
    )
      and coalesce(d.end_time, d.start_time) < now() - interval '7 days';
    get diagnostics v_cron_rows = row_count;
  end if;

  return jsonb_build_object(
    'payloads_slimmed', v_payloads,
    'rounds_deleted', v_rounds,
    'tool_receipts_deleted', v_tools,
    'terminal_generations_deleted', v_terminal_rows,
    'stale_generations_deleted', v_stale_rows,
    'cron_history_deleted', v_cron_rows
  );
end
$function$;

revoke all on function private.veyr_cleanup_chat_generation_payloads(interval, interval)
  from public, anon, authenticated;

create extension if not exists pg_cron;

do $schedule$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid from cron.job where jobname = 'veyr-chat-generation-retention'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'veyr-chat-generation-retention',
    '17 * * * *',
    $cron$select private.veyr_cleanup_chat_generation_payloads();$cron$
  );
end
$schedule$;

comment on function private.veyr_cleanup_chat_generation_payloads(interval, interval) is
  'Bounds temporary Veyr chat execution payloads. Canonical public.messages rows are never pruned by this function.';
