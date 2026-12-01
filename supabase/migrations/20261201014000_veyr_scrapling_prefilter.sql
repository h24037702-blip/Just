-- Optional Scrapling pre-filter model pool.
-- Cheap/free text models select original crawler chunks before the main chat
-- model sees them. This layer is always optional and defaults to bypass.

create table if not exists public.veyr_scrapling_prefilter_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  strategy text not null default 'round_robin'
    check (strategy in ('round_robin', 'failover')),
  failure_mode text not null default 'bypass'
    check (failure_mode in ('bypass', 'stop')),
  min_chars integer not null default 32000
    check (min_chars between 8000 and 500000),
  candidates jsonb not null default '[]'::jsonb,
  rotation_cursor integer not null default 0
    check (rotation_cursor >= 0),
  health jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.veyr_scrapling_prefilter_settings enable row level security;

drop policy if exists "veyr_scrapling_prefilter_select_own"
  on public.veyr_scrapling_prefilter_settings;
create policy "veyr_scrapling_prefilter_select_own"
  on public.veyr_scrapling_prefilter_settings
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "veyr_scrapling_prefilter_insert_own"
  on public.veyr_scrapling_prefilter_settings;
create policy "veyr_scrapling_prefilter_insert_own"
  on public.veyr_scrapling_prefilter_settings
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "veyr_scrapling_prefilter_update_own"
  on public.veyr_scrapling_prefilter_settings;
create policy "veyr_scrapling_prefilter_update_own"
  on public.veyr_scrapling_prefilter_settings
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "veyr_scrapling_prefilter_delete_own"
  on public.veyr_scrapling_prefilter_settings;
create policy "veyr_scrapling_prefilter_delete_own"
  on public.veyr_scrapling_prefilter_settings
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete
  on public.veyr_scrapling_prefilter_settings
  to authenticated;

comment on table public.veyr_scrapling_prefilter_settings is
  'Optional Scrapling crawler pre-filter. Reuses canonical llm_providers/enabled_models and never becomes a hard dependency.';
