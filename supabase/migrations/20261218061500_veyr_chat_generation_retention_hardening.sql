-- Harden chat-generation retention so compacted payloads remain recoverable
-- from canonical messages, while terminal detached workers drop resumable-only state.

create index if not exists idx_veyr_chat_generations_retention_terminal
  on public.veyr_chat_generations(updated_at)
  where state in ('completed','stopped','failed','interrupted');

create or replace function private.veyr_trim_terminal_generation_runtime()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.background_mode = 'detached'
     and coalesce(new.worker_state, 'idle') in ('completed','failed','cancelled') then
    new.runner_snapshot := '{}'::jsonb;
    new.partial_reasoning := '';
  end if;
  return new;
end
$function$;

revoke all on function private.veyr_trim_terminal_generation_runtime()
  from public, anon, authenticated;

drop trigger if exists veyr_trim_terminal_generation_runtime
  on public.veyr_chat_generations;
create trigger veyr_trim_terminal_generation_runtime
before insert or update on public.veyr_chat_generations
for each row
execute function private.veyr_trim_terminal_generation_runtime();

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

drop trigger if exists veyr_drop_completed_generation_tool_receipts
  on public.veyr_chat_generations;
create trigger veyr_drop_completed_generation_tool_receipts
after insert or update on public.veyr_chat_generations
for each row
execute function private.veyr_drop_completed_generation_tool_receipts();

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
  select coalesce(array_agg(candidate.id), array[]::uuid[])
  into v_ids
  from (
    select g.id
    from public.veyr_chat_generations g
    where coalesce(g.worker_state, 'idle') not in ('queued','running','retry')
      and (
        (
          g.state = 'completed'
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
          g.state in ('failed','interrupted','stopped')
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
    -- Backfill the canonical assistant link before dropping duplicate payloads.
    update public.veyr_chat_generations g
    set assistant_message_id = m.id
    from public.messages m
    where g.id = any(v_ids)
      and g.state = 'completed'
      and g.assistant_message_id is null
      and m.user_id = g.user_id
      and m.session_id = g.session_id
      and m.role = 'assistant'
      and m.client_id::text = g.assistant_client_id;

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
  'Prunes chat-generation recovery/replay payloads while keeping active detached work intact; completed rows rely on canonical messages after the grace window, and failed/interrupted/stopped rows retain a 24-hour recovery window.';

notify pgrst, 'reload schema';
