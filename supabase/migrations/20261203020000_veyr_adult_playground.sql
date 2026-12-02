-- Adult Playground: isolated adult-game sessions and event log.
-- Relationship preferences may seed a session in the client, but game state never writes back to preferences.

create table if not exists public.adult_play_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Adult Playground',
  scene_pack text not null default 'bedroom',
  mode text not null default 'manual'
    check (mode in ('manual','auto')),
  provider_id uuid references public.llm_providers(id) on delete set null,
  model_id text,
  intensity integer not null default 2
    check (intensity between 1 and 4),
  kink_pool jsonb not null default '[]'::jsonb,
  participants jsonb not null default '[]'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  round_no integer not null default 0
    check (round_no >= 0),
  status text not null default 'active'
    check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_adult_play_sessions_user_updated
  on public.adult_play_sessions(user_id, status, updated_at desc);

create table if not exists public.adult_play_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.adult_play_sessions(id) on delete cascade,
  round_no integer not null check (round_no > 0),
  actor_id text not null,
  target_ids jsonb not null default '[]'::jsonb,
  kink_key text not null,
  intensity integer not null check (intensity between 1 and 4),
  mechanical_log text not null,
  state_before jsonb not null default '{}'::jsonb,
  state_after jsonb not null default '{}'::jsonb,
  narration text,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_adult_play_events_session_round_unique
  on public.adult_play_events(user_id, session_id, round_no);

create index if not exists idx_adult_play_events_session_round
  on public.adult_play_events(user_id, session_id, round_no desc, created_at desc);

alter table public.adult_play_sessions enable row level security;
alter table public.adult_play_events enable row level security;

drop policy if exists adult_play_sessions_owner_all on public.adult_play_sessions;
create policy adult_play_sessions_owner_all
on public.adult_play_sessions
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists adult_play_events_owner_all on public.adult_play_events;
create policy adult_play_events_owner_all
on public.adult_play_events
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.adult_play_sessions to authenticated;
grant select, insert, update, delete on public.adult_play_events to authenticated;

comment on table public.adult_play_sessions is
  'Isolated adult-game state. Does not share novel/RP scope and never auto-promotes game events into relationship preferences.';
comment on table public.adult_play_events is
  'Mechanical adult-game events and optional narration. Model narration follows already-selected events rather than deciding long-term preferences.';
