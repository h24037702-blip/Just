-- Plugin security guard: safe mode + persistent import/runtime security events.
-- Additive only; existing plugin enabled state, chats, package bytes and configs are preserved.

alter table public.user_settings
  add column if not exists plugin_safe_mode boolean not null default false;

create table if not exists public.veyr_plugin_security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plugin_id uuid references public.veyr_plugin_packages(id) on delete set null,
  plugin_name text not null default '',
  phase text not null,
  severity text not null,
  rule_id text not null,
  source_path text,
  domain text,
  detail text not null,
  created_at timestamptz not null default now(),
  constraint veyr_plugin_security_events_phase_check
    check (phase in ('import','install','runtime','network','update','safe_mode')),
  constraint veyr_plugin_security_events_severity_check
    check (severity in ('info','warning','blocked')),
  constraint veyr_plugin_security_events_detail_check
    check (char_length(detail) between 1 and 4000)
);

create index if not exists veyr_plugin_security_events_user_recent_idx
  on public.veyr_plugin_security_events (user_id, created_at desc);

create index if not exists veyr_plugin_security_events_plugin_recent_idx
  on public.veyr_plugin_security_events (plugin_id, created_at desc)
  where plugin_id is not null;

alter table public.veyr_plugin_security_events enable row level security;

drop policy if exists veyr_plugin_security_events_owner_select on public.veyr_plugin_security_events;
create policy veyr_plugin_security_events_owner_select
on public.veyr_plugin_security_events for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists veyr_plugin_security_events_owner_insert on public.veyr_plugin_security_events;
create policy veyr_plugin_security_events_owner_insert
on public.veyr_plugin_security_events for insert to authenticated
with check ((select auth.uid()) = user_id);

revoke all on table public.veyr_plugin_security_events from public, anon;
grant select, insert on table public.veyr_plugin_security_events to authenticated;
grant all on table public.veyr_plugin_security_events to service_role;

comment on column public.user_settings.plugin_safe_mode is
  'When true, all third-party plugin middleware, hooks, plugin Skills and plugin-linked MCP activation are skipped without changing package enabled state.';
comment on table public.veyr_plugin_security_events is
  'Bounded human-readable audit trail for plugin import/install/runtime security findings and safe-mode changes.';
