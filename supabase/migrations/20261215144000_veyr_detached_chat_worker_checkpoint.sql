-- Checkpoint API for detached chat workers.
-- Stores only bounded in-flight runner state; canonical branch history remains server-managed.

create or replace function public.veyr_checkpoint_chat_generation(
  p_generation_id uuid,
  p_claim_token uuid,
  p_runner_snapshot jsonb,
  p_partial_content text default '',
  p_tool_rounds integer default 0,
  p_lease_seconds integer default 90
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_updated integer := 0;
  v_lease_seconds integer := greatest(15, least(coalesce(p_lease_seconds, 90), 300));
  v_snapshot_bytes integer := pg_column_size(coalesce(p_runner_snapshot, '{}'::jsonb));
begin
  if p_tool_rounds < 0 then
    raise exception 'tool rounds must be non-negative' using errcode = '22023';
  end if;
  if v_snapshot_bytes > 524288 then
    raise exception 'runner snapshot exceeds 512 KiB' using errcode = '22023';
  end if;

  update public.veyr_chat_generations
  set
    runner_snapshot = coalesce(p_runner_snapshot, '{}'::jsonb),
    partial_content = coalesce(p_partial_content, ''),
    tool_rounds = p_tool_rounds,
    worker_heartbeat_at = now(),
    worker_lease_expires_at = now() + make_interval(secs => v_lease_seconds),
    updated_at = now()
  where id = p_generation_id
    and worker_state = 'running'
    and worker_claim_token = p_claim_token
    and stop_requested = false;

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end
$function$;

revoke all on function public.veyr_checkpoint_chat_generation(uuid, uuid, jsonb, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.veyr_checkpoint_chat_generation(uuid, uuid, jsonb, text, integer, integer)
  to service_role;

notify pgrst, 'reload schema';
