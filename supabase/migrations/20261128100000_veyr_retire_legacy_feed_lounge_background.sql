-- Retire automatic background execution for legacy Feed notifications and Lounge recovery.
-- Keep historical data, pages, functions and tables intact so the old surfaces remain recoverable.
-- This migration is idempotent and safe when pg_cron or the legacy Feed table is absent.
-- Registered in the complete Veyr remote-release allowlist; this comment also retriggers the safe release workflow.

do $$
declare
  v_job_id bigint;
begin
  if to_regclass('cron.job') is not null then
    for v_job_id in
      execute $sql$
        select jobid
        from cron.job
        where jobname in ('feed-content-notifications', 'lounge-api-recovery')
      $sql$
    loop
      execute format('select cron.unschedule(%s)', v_job_id);
    end loop;
  end if;
end
$$;

do $$
begin
  if to_regclass('public.agent_feed_items') is not null then
    execute 'drop trigger if exists agent_feed_content_notification on public.agent_feed_items';
  end if;
end
$$;
