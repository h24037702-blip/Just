-- Idempotent detached-worker tool receipts.
-- A crash after a remote write but before checkpoint must never replay that write blindly.

create table if not exists public.veyr_chat_worker_tool_executions (
  generation_id uuid not null references public.veyr_chat_generations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  fingerprint text not null,
  round_index integer not null,
  tool_name text not null,
  arguments_json jsonb not null default '{}'::jsonb,
  status text not null default 'running',
  result jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (generation_id, fingerprint),
  constraint veyr_chat_worker_tool_status_check
    check (status in ('running','completed','failed','unknown')),
  constraint veyr_chat_worker_tool_round_check check (round_index >= 0)
);

create index if not exists idx_veyr_chat_worker_tool_generation
  on public.veyr_chat_worker_tool_executions(generation_id, round_index, started_at);

alter table public.veyr_chat_worker_tool_executions enable row level security;
revoke all on table public.veyr_chat_worker_tool_executions from public, anon, authenticated;
grant select, insert, update, delete on table public.veyr_chat_worker_tool_executions to service_role;

create or replace function public.veyr_claim_chat_worker_tool(
  p_generation_id uuid,
  p_claim_token uuid,
  p_fingerprint text,
  p_round_index integer,
  p_tool_name text,
  p_arguments jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  g public.veyr_chat_generations%rowtype;
  e public.veyr_chat_worker_tool_executions%rowtype;
begin
  if btrim(coalesce(p_fingerprint, '')) = '' or btrim(coalesce(p_tool_name, '')) = '' then
    raise exception 'tool fingerprint and name are required' using errcode = '22023';
  end if;

  select * into g
  from public.veyr_chat_generations
  where id = p_generation_id
    and worker_state = 'running'
    and worker_claim_token = p_claim_token
    and stop_requested = false
  for update;
  if not found then
    raise exception 'worker claim is stale or missing' using errcode = 'P0002';
  end if;

  select * into e
  from public.veyr_chat_worker_tool_executions
  where generation_id = p_generation_id and fingerprint = p_fingerprint;

  if found then
    return jsonb_build_object(
      'action', case when e.status in ('completed','failed') then 'replay' else 'unknown' end,
      'status', e.status,
      'result', e.result
    );
  end if;

  insert into public.veyr_chat_worker_tool_executions(
    generation_id,user_id,fingerprint,round_index,tool_name,arguments_json,status
  ) values (
    p_generation_id,g.user_id,p_fingerprint,p_round_index,p_tool_name,coalesce(p_arguments,'{}'::jsonb),'running'
  );

  return jsonb_build_object('action','execute','status','running');
end
$function$;

revoke all on function public.veyr_claim_chat_worker_tool(uuid, uuid, text, integer, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.veyr_claim_chat_worker_tool(uuid, uuid, text, integer, text, jsonb)
  to service_role;

create or replace function public.veyr_finish_chat_worker_tool(
  p_generation_id uuid,
  p_claim_token uuid,
  p_fingerprint text,
  p_status text,
  p_result jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_updated integer := 0;
begin
  if p_status not in ('completed','failed','unknown') then
    raise exception 'invalid tool execution status' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.veyr_chat_generations g
    where g.id = p_generation_id
      and g.worker_state = 'running'
      and g.worker_claim_token = p_claim_token
  ) then
    return false;
  end if;

  update public.veyr_chat_worker_tool_executions
  set
    status = p_status,
    result = coalesce(p_result, '{}'::jsonb),
    completed_at = case when p_status in ('completed','failed') then now() else completed_at end,
    updated_at = now()
  where generation_id = p_generation_id
    and fingerprint = p_fingerprint
    and status = 'running';

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end
$function$;

revoke all on function public.veyr_finish_chat_worker_tool(uuid, uuid, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.veyr_finish_chat_worker_tool(uuid, uuid, text, text, jsonb)
  to service_role;

notify pgrst, 'reload schema';
