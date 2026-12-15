-- Align detached worker terminal outcomes with the canonical generation state.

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

notify pgrst, 'reload schema';
