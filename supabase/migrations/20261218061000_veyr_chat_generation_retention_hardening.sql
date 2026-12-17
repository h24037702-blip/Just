-- Hardening for bounded chat-generation retention.
-- The first retention migration is already deployed; keep its bounded batch design
-- and close the two remaining leaks without rewriting the applied migration:
--   1) abandoned non-terminal foreground rows,
--   2) pg_cron run history for the retention job itself.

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
  v_stale_before timestamptz := now() - interval '7 days';
  v_batch_size integer := greatest(50, least(coalesce(p_batch_size, 500), 5000));
  v_ids uuid[] := array[]::uuid[];
  v_scrubbed integer := 0;
  v_rounds integer := 0;
  v_receipts integer := 0;
  v_deleted integer := 0;
  v_stale_deleted integer := 0;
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

  -- A browser/process can disappear between journal creation and terminalization.
  -- These rows have no live detached owner and otherwise would remain forever.
  delete from public.veyr_chat_generations g
  where g.id in (
    select old.id
    from public.veyr_chat_generations old
    where old.state in ('draft','saving_user','user_saved','generating')
      and coalesce(old.worker_state, 'idle') not in ('queued','running','retry')
      and old.updated_at < v_stale_before
    order by old.updated_at asc
    limit v_batch_size
  );

  get diagnostics v_stale_deleted = row_count;
  v_deleted := v_deleted + v_stale_deleted;

  -- Supabase/pg_cron does not prune job_run_details automatically. Keep one week
  -- for this maintenance job so retention cannot become its own slow storage leak.
  delete from cron.job_run_details d
  where d.jobid in (
    select j.jobid
    from cron.job j
    where j.jobname = 'veyr-chat-generation-retention'
  )
    and coalesce(d.end_time, d.start_time) < now() - interval '7 days';

  return query select v_scrubbed, v_rounds, v_receipts, v_deleted;
end
$function$;

comment on function private.veyr_prune_chat_generation_transients(interval, interval, interval, integer) is
  'Prunes bounded chat-generation recovery/replay payloads, stale unowned generation shells, and old retention cron history without touching canonical chat messages or active detached work.';

notify pgrst, 'reload schema';
