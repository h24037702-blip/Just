-- Runtime worker heartbeat used only for fail-soft detached execution routing.

create table if not exists public.veyr_runtime_workers (
  worker_id text primary key,
  worker_kind text not null,
  status text not null default 'online',
  version text,
  capabilities jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint veyr_runtime_workers_kind_check check (worker_kind in ('chat','plugin')),
  constraint veyr_runtime_workers_status_check check (status in ('online','draining','offline'))
);

create index if not exists idx_veyr_runtime_workers_kind_seen
  on public.veyr_runtime_workers(worker_kind, last_seen_at desc);

alter table public.veyr_runtime_workers enable row level security;
revoke all on table public.veyr_runtime_workers from anon, authenticated;
grant select, insert, update, delete on table public.veyr_runtime_workers to service_role;

create or replace function public.veyr_worker_announce(
  p_worker_id text,
  p_worker_kind text,
  p_version text default null,
  p_capabilities jsonb default '{}'::jsonb,
  p_status text default 'online'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if btrim(coalesce(p_worker_id, '')) = '' then
    raise exception 'worker id is required' using errcode = '22023';
  end if;
  if p_worker_kind not in ('chat','plugin') then
    raise exception 'invalid worker kind' using errcode = '22023';
  end if;
  if p_status not in ('online','draining','offline') then
    raise exception 'invalid worker status' using errcode = '22023';
  end if;

  insert into public.veyr_runtime_workers(
    worker_id, worker_kind, status, version, capabilities, started_at, last_seen_at
  ) values (
    p_worker_id, p_worker_kind, p_status, p_version, coalesce(p_capabilities, '{}'::jsonb), now(), now()
  )
  on conflict (worker_id) do update
    set worker_kind = excluded.worker_kind,
        status = excluded.status,
        version = excluded.version,
        capabilities = excluded.capabilities,
        last_seen_at = now();

  return true;
end
$function$;

revoke all on function public.veyr_worker_announce(text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.veyr_worker_announce(text, text, text, jsonb, text)
  to service_role;

create or replace function public.veyr_chat_worker_available()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.veyr_runtime_workers w
    where w.worker_kind = 'chat'
      and w.status = 'online'
      and w.last_seen_at >= now() - interval '35 seconds'
  );
$function$;

revoke all on function public.veyr_chat_worker_available() from public, anon;
grant execute on function public.veyr_chat_worker_available() to authenticated, service_role;

notify pgrst, 'reload schema';
