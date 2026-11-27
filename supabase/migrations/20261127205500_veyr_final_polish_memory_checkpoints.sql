-- Veyr final polish: configurable memory extraction cadence + per-thread task checkpoints.

alter table public.user_settings
  add column if not exists memory_extract_cooldown_minutes integer not null default 15;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'user_settings_memory_extract_cooldown_minutes_check'
      and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_memory_extract_cooldown_minutes_check
      check (memory_extract_cooldown_minutes between 1 and 1440);
  end if;
end $$;

create table if not exists public.veyr_session_checkpoints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  topic text not null,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, session_id, topic),
  constraint veyr_session_checkpoints_topic_check
    check (char_length(btrim(topic)) between 1 and 12),
  constraint veyr_session_checkpoints_content_check
    check (char_length(btrim(content)) between 1 and 80)
);

create index if not exists veyr_session_checkpoints_session_updated_idx
  on public.veyr_session_checkpoints (user_id, session_id, updated_at desc);

alter table public.veyr_session_checkpoints enable row level security;

drop policy if exists veyr_session_checkpoints_owner_all on public.veyr_session_checkpoints;
create policy veyr_session_checkpoints_owner_all
  on public.veyr_session_checkpoints
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.veyr_session_checkpoints to authenticated;

comment on table public.veyr_session_checkpoints is
  'Short per-chat task checkpoints emitted by memory extraction; intentionally separate from global memos and long-term memory.';
