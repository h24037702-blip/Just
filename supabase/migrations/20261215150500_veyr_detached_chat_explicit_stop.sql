-- Explicit stop for foreground/detached chat generations.
-- Navigation, visibility changes and client disconnects never call this RPC.

create or replace function public.veyr_request_stop_chat_generation(
  p_generation_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_updated integer := 0;
begin
  update public.veyr_chat_generations
  set
    stop_requested = true,
    worker_state = case
      when worker_state in ('queued','retry') then 'cancelled'
      else worker_state
    end,
    state = case
      when worker_state in ('queued','retry') and state not in ('completed','stopped')
        then 'stopped'
      else state
    end,
    updated_at = now()
  where id = p_generation_id
    and user_id = auth.uid()
    and state not in ('completed','stopped');

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end
$function$;

revoke all on function public.veyr_request_stop_chat_generation(uuid) from public, anon;
grant execute on function public.veyr_request_stop_chat_generation(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
