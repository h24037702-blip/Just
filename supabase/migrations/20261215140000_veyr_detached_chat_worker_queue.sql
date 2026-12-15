-- Detached chat worker queue atop the existing durable generation ledger.
-- Additive/idempotent. Does not reset or rewrite existing generations.

alter table public.veyr_chat_generations
  add column if not exists background_mode text not null default 'foreground',
  add column if not exists worker_state text not null default 'idle',
  add column if not exists worker_id text,
  add column if not exists worker_claim_token uuid,
  add column if not exists worker_claimed_at timestamptz,
  add column if not exists worker_heartbeat_at timestamptz,
  add column if not exists worker_lease_expires_at timestamptz,
  add column if not exists worker_attempt integer not null default 0,
  add column if not exists worker_next_attempt_at timestamptz,
  add column if not exists worker_last_error text,
  add column if not exists runner_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists background_requested_at timestamptz;

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'veyr_chat_generations_background_mode_check'
      and conrelid = 'public.veyr_chat_generations'::regclass
  ) then
    alter table public.veyr_chat_generations
      add constraint veyr_chat_generations_background_mode_check
      check (background_mode in ('foreground','detached'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'veyr_chat_generations_worker_state_check'
      and conrelid = 'public.veyr_chat_generations'::regclass
  ) then
    alter table public.veyr_chat_generations
      add constraint veyr_chat_generations_worker_state_check
      check (worker_state in ('idle','queued','running','retry','completed','failed','cancelled'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'veyr_chat_generations_worker_attempt_check'
      and conrelid = 'public.veyr_chat_generations'::regclass
  ) then
    alter table public.veyr_chat_generations
      add constraint veyr_chat_generations_worker_attempt_check
      check (worker_attempt >= 0);
  end if;
end
$constraints$;

create index if not exists idx_veyr_chat_generations_worker_queue
  on public.veyr_chat_generations(worker_state, worker_next_attempt_at, created_at)
  where background_mode = 'detached'
    and worker_state in ('queued','retry');

create index if not exists idx_veyr_chat_generations_worker_lease
  on public.veyr_chat_generations(worker_lease_expires_at)
  where worker_state = 'running';

create or replace function public.veyr_enqueue_chat_generation(
  p_generation_id uuid,
  p_runner_snapshot jsonb default '{}'::jsonb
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
    background_mode = 'detached',
    worker_state = case
      when state in ('completed','stopped') then worker_state
      else 'queued'
    end,
    runner_snapshot = coalesce(p_runner_snapshot, '{}'::jsonb),
    background_requested_at = coalesce(background_requested_at, now()),
    worker_next_attempt_at = null,
    worker_last_error = null,
    updated_at = now()
  where id = p_generation_id
    and user_id = auth.uid()
    and state not in ('completed','stopped');

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end
$function$;

revoke all on function public.veyr_enqueue_chat_generation(uuid, jsonb) from public, anon;
grant execute on function public.veyr_enqueue_chat_generation(uuid, jsonb) to authenticated, service_role;

create or replace function public.veyr_claim_chat_generation(
  p_worker_id text,
  p_lease_seconds integer default 90
)
returns table (
  generation_id uuid,
  user_id uuid,
  session_id uuid,
  user_message_id uuid,
  assistant_client_id text,
  attempt integer,
  claim_token uuid,
  worker_attempt integer,
  runner_snapshot jsonb,
  stop_requested boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_lease_seconds integer := greatest(15, least(coalesce(p_lease_seconds, 90), 300));
begin
  if btrim(coalesce(p_worker_id, '')) = '' then
    raise exception 'worker id is required' using errcode = '22023';
  end if;

  return query
  with candidate as (
    select g.id
    from public.veyr_chat_generations g
    where g.background_mode = 'detached'
      and g.worker_state in ('queued','retry','running')
      and g.state not in ('completed','stopped')
      and g.stop_requested = false
      and (g.worker_next_attempt_at is null or g.worker_next_attempt_at <= now())
      and (
        g.worker_state <> 'running'
        or g.worker_lease_expires_at is null
        or g.worker_lease_expires_at <= now()
      )
    order by
      case g.worker_state when 'queued' then 0 when 'retry' then 1 else 2 end,
      g.created_at asc
    for update skip locked
    limit 1
  ), claimed as (
    update public.veyr_chat_generations g
    set
      worker_state = 'running',
      worker_id = p_worker_id,
      worker_claim_token = gen_random_uuid(),
      worker_claimed_at = now(),
      worker_heartbeat_at = now(),
      worker_lease_expires_at = now() + make_interval(secs => v_lease_seconds),
      worker_attempt = g.worker_attempt + 1,
      worker_last_error = null,
      updated_at = now()
    from candidate c
    where g.id = c.id
    returning g.*
  )
  select
    c.id,
    c.user_id,
    c.session_id,
    c.user_message_id,
    c.assistant_client_id,
    c.attempt,
    c.worker_claim_token,
    c.worker_attempt,
    c.runner_snapshot,
    c.stop_requested
  from claimed c;
end
$function$;

revoke all on function public.veyr_claim_chat_generation(text, integer) from public, anon, authenticated;
grant execute on function public.veyr_claim_chat_generation(text, integer) to service_role;

create or replace function public.veyr_heartbeat_chat_generation(
  p_generation_id uuid,
  p_claim_token uuid,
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
begin
  update public.veyr_chat_generations
  set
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

revoke all on function public.veyr_heartbeat_chat_generation(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.veyr_heartbeat_chat_generation(uuid, uuid, integer) to service_role;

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
begin
  v_worker_state := case p_outcome
    when 'completed' then 'completed'
    when 'cancelled' then 'cancelled'
    when 'retry' then 'retry'
    else 'failed'
  end;

  update public.veyr_chat_generations
  set
    worker_state = v_worker_state,
    worker_id = null,
    worker_claim_token = null,
    worker_lease_expires_at = null,
    worker_next_attempt_at = case
      when v_worker_state = 'retry'
        then now() + make_interval(secs => greatest(1, least(coalesce(p_retry_after_seconds, 5), 3600)))
      else null
    end,
    worker_last_error = case when p_error is null then null else left(p_error, 2000) end,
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

comment on column public.veyr_chat_generations.background_mode is
  'foreground keeps the current browser-driven loop; detached means a server worker may resume/finish the generation.';
comment on column public.veyr_chat_generations.runner_snapshot is
  'Bounded resumable runner state. It must not contain provider secrets and must not reintroduce full client branch uploads.';
