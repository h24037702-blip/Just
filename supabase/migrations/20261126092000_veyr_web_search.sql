-- Veyr Web Search settings: a thin adapter selection layer, not a second Provider registry.
-- Secrets and upstream base URLs remain fixed in Edge runtime code.

create table if not exists public.veyr_web_search_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  provider text not null default 'brave' check (provider in ('brave', 'tavily')),
  max_results integer not null default 5 check (max_results between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.veyr_web_search_settings enable row level security;

drop policy if exists "veyr_web_search_settings_select_own" on public.veyr_web_search_settings;
create policy "veyr_web_search_settings_select_own"
on public.veyr_web_search_settings for select to authenticated
using (user_id = auth.uid());

drop policy if exists "veyr_web_search_settings_insert_own" on public.veyr_web_search_settings;
create policy "veyr_web_search_settings_insert_own"
on public.veyr_web_search_settings for insert to authenticated
with check (user_id = auth.uid());

drop policy if exists "veyr_web_search_settings_update_own" on public.veyr_web_search_settings;
create policy "veyr_web_search_settings_update_own"
on public.veyr_web_search_settings for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "veyr_web_search_settings_delete_own" on public.veyr_web_search_settings;
create policy "veyr_web_search_settings_delete_own"
on public.veyr_web_search_settings for delete to authenticated
using (user_id = auth.uid());

grant select, insert, update, delete on table public.veyr_web_search_settings to authenticated;
grant all on table public.veyr_web_search_settings to service_role;
