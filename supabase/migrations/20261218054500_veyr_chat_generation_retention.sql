-- Bounded retention for durable chat-generation runtime payloads.
-- Canonical chat messages remain authoritative; transient recovery/replay state is pruned later.

create extension if not exists pg_cron;

create or replace function private.veyr_prune_chat_generation_transients(
  p_completed_grace interval default interval '6 hours',
  p_failed_grace interval default interval '24 hours',
  p_generation_retention interval default interval '30 days',
  p_batch_size integer default 500
)
returns table (
  scrubbed_generations integer,
  deleted_rounds integer,
  deleted_tool_receipts integer,
  deleted_generation_rows integer
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_completed_before timestamptz :=
    now() - greatest(coalesce(p_completed_grace, interval '6 hours'), interval '1 hour');
  v_failed_before timestamptz :=
    now() - greatest(coalesce(p_failed_grace, interval '24 hours'), interval '6 hours');
  v_delete_before timestamptz :=
    now() - greatest(coalesce(p_generation_retention, interval '30 days'), interval '7 days');
  v_batch_size integer := greatest(50, least(coalesce(p_batch_size, 500), 5000));
  v_ids uuid[] := array[]::uuid[];
  v_scrubbed integer := 0;
  v_rounds integer := 0;
  v_receipts integer := 0;
  v_deleted integer := 0;
begin
  -- Completed/stopped generations are scrubbed only after a canonical assistant
  -- message exists. Failed/interrupted generations keep a longer recovery window.
  select coalesce(array_agg(candidate.id), array[]::uuid[])
  into v_ids
  from (
    select g.id
    from public.veyr_chat_generations g
    where coalesce(g.worker_state, 'idle') not in ('queued','running','retry')
      and (
        (
          g.state in ('completed','stopped')
          and g.updated_at < v_completed_before
          and (
            g.assistant_message_id is not null
            or exists (
              select 1
              from public.messages m
              where m.user_id = g.user_id
                and m.session_id = g.session_id
                and m.role = 'assistant'
                and m.client_id::text = g.assistant_client_id
            )
          )
        )
        or (
          g.state in ('failed','interrupted')
          and g.updated_at < v_failed_before
        )
      )
      and (
        g.request_snapshot <> '{}'::jsonb
        or g.runner_snapshot <> '{}'::jsonb
        or coalesce(g.partial_reasoning, '') <> ''
        or coalesce(g.partial_content, '') <> ''
      )
    order by g.updated_at asc
    limit v_batch_size
  ) candidate;

  if cardinality(v_ids) > 0 then
    update public.veyr_chat_generations
    set
      request_snapshot = '{}'::jsonb,
      runner_snapshot = '{}'::jsonb,
      partial_reasoning = '',
      partial_content = ''
    where id = any(v_ids);

    get diagnostics v_scrubbed = row_count;

    delete from public.veyr_chat_generation_rounds r
    where r.generation_id = any(v_ids);
    get diagnostics v_rounds = row_count;

    delete from public.veyr_chat_worker_tool_executions e
    where e.generation_id = any(v_ids);
    get diagnostics v_receipts = row_count;
  end if;

  -- Once only compact diagnostics remain, old terminal generation shells can go.
  -- Canonical messages are independent rows and are intentionally not deleted.
  delete from public.veyr_chat_generations g
  where g.id in (
    select old.id
    from public.veyr_chat_generations old
    where old.state in ('completed','stopped','failed','interrupted')
      and coalesce(old.worker_state, 'idle') not in ('queued','running','retry')
      and old.updated_at < v_delete_before
    order by old.updated_at asc
    limit v_batch_size
  );

  get diagnostics v_deleted = row_count;

  return query select v_scrubbed, v_rounds, v_receipts, v_deleted;
end
$function$;

revoke all on function private.veyr_prune_chat_generation_transients(interval, interval, interval, integer)
  from public, anon, authenticated;

comment on function private.veyr_prune_chat_generation_transients(interval, interval, interval, integer) is
  'Prunes bounded chat-generation recovery/replay payloads after their recovery window, never touching queued/running/retry work or canonical chat messages.';

-- Named pg_cron jobs are idempotently replaceable by name on current pg_cron.
-- Stagger away from minute-zero jobs and keep each run bounded.
select cron.schedule(
  'veyr-chat-generation-retention',
  '23 * * * *',
  $$select private.veyr_prune_chat_generation_transients();$$
);

notify pgrst, 'reload schema';
