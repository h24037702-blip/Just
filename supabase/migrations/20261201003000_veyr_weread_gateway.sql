-- Server-side WeChat Reading credential and enablement state.
-- The API key is never selectable by browser roles; the Edge function is the only UI/tool bridge.

set lock_timeout = '5s';
set statement_timeout = '2min';

create table if not exists public.veyr_weread_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  api_key text not null,
  updated_at timestamptz not null default now(),
  constraint veyr_weread_api_key_check check (
    char_length(api_key) between 12 and 512
    and api_key like 'wrk-%'
  )
);

alter table public.veyr_weread_settings enable row level security;

drop policy if exists veyr_weread_settings_browser_deny on public.veyr_weread_settings;
create policy veyr_weread_settings_browser_deny
on public.veyr_weread_settings
for all to authenticated
using (false)
with check (false);

revoke all on table public.veyr_weread_settings from public, anon, authenticated;
grant all on table public.veyr_weread_settings to service_role;

comment on table public.veyr_weread_settings is
  'Server-only WeChat Reading Agent Gateway API key and enablement state. Browser access is intentionally denied.';
