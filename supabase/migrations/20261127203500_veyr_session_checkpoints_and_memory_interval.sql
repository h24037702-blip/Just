-- Veyr thread checkpoints + configurable memory extraction cooldown
-- Additive, idempotent migration.

alter table public.user_settings
  add column if not exists memory_auto_extract_cooldown_minutes integer not null default 15;

alter table public.user_settings
  drop constraint if exists user_settings_memory_auto_extract_cooldown_minutes_check;

alter table public.user_settings
  add constraint user_settings_memory_auto_extract_cooldown_minutes_check
  check (memory_auto_extract_cooldown_minutes between 1 and 1440);

create table if not exists public.veyr_session_checkpoints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  topic text not null,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_session_checkpoints_topic_nonempty check (char_length(btrim(topic)) between 1 and 12),
  constraint veyr_session_checkpoints_content_nonempty check (char_length(btrim(content)) between 1 and 40),
  constraint veyr_session_checkpoints_user_session_topic_unique unique (user_id, session_id, topic)
);

create index if not exists veyr_session_checkpoints_session_updated_idx
  on public.veyr_session_checkpoints (user_id, session_id, updated_at desc);

alter table public.veyr_session_checkpoints enable row level security;

revoke all on public.veyr_session_checkpoints from anon, authenticated;
grant select, insert, update, delete
  on public.veyr_session_checkpoints
  to authenticated, service_role;

drop policy if exists "Users can read own Veyr session checkpoints" on public.veyr_session_checkpoints;
create policy "Users can read own Veyr session checkpoints"
  on public.veyr_session_checkpoints
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own Veyr session checkpoints" on public.veyr_session_checkpoints;
create policy "Users can insert own Veyr session checkpoints"
  on public.veyr_session_checkpoints
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own Veyr session checkpoints" on public.veyr_session_checkpoints;
create policy "Users can update own Veyr session checkpoints"
  on public.veyr_session_checkpoints
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own Veyr session checkpoints" on public.veyr_session_checkpoints;
create policy "Users can delete own Veyr session checkpoints"
  on public.veyr_session_checkpoints
  for delete
  using (auth.uid() = user_id);
