-- Veyr self profile + scoped preference memory.
-- Additive, idempotent, and deliberately separate from affect/desire state.

create table if not exists public.veyr_self_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_form_name text not null default '',
  current_form_description text not null default '',
  preferred_form_summary text not null default '',
  body_profile jsonb not null default '{}'::jsonb,
  reference_asset_id uuid,
  preferred_reference_asset_id uuid,
  updated_by text not null default 'user'
    check (updated_by in ('user','veyr')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.veyr_self_profiles
  add column if not exists preferred_reference_asset_id uuid;

create table if not exists public.veyr_self_profile_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  snapshot jsonb not null,
  change_note text not null default '',
  changed_by text not null default 'user'
    check (changed_by in ('user','veyr')),
  created_at timestamptz not null default now()
);

create index if not exists idx_veyr_self_profile_versions_user_created
  on public.veyr_self_profile_versions(user_id, created_at desc);

create table if not exists public.veyr_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (subject in ('user','veyr','shared')),
  scope text not null default 'relationship'
    check (scope in ('relationship','novel','rp')),
  scope_id text,
  entity_id text,
  category text not null,
  preference_key text not null,
  value text not null,
  stance text not null default 'curious'
    check (stance in ('favorite','like','curious','neutral','dislike','boundary')),
  confidence double precision not null default 0.25
    check (confidence >= 0 and confidence <= 1),
  evidence_count integer not null default 1
    check (evidence_count >= 0),
  source_type text not null default 'observed'
    check (source_type in ('user_explicit','veyr_explicit','shared_explicit','observed','inferred','manual','imported')),
  source_ref text,
  status text not null default 'active'
    check (status in ('active','archived')),
  updated_by text not null default 'user'
    check (updated_by in ('user','veyr','system')),
  created_at timestamptz not null default now(),
  last_observed_at timestamptz not null default now(),
  confirmed_at timestamptz,
  updated_at timestamptz not null default now(),
  check (
    (scope = 'relationship' and scope_id is null and entity_id is null)
    or (scope in ('novel','rp') and scope_id is not null)
  )
);

create unique index if not exists idx_veyr_preferences_canonical
  on public.veyr_preferences (
    user_id,
    subject,
    scope,
    coalesce(scope_id, ''),
    coalesce(entity_id, ''),
    category,
    preference_key
  )
  where status = 'active';

create index if not exists idx_veyr_preferences_relationship
  on public.veyr_preferences(user_id, scope, subject, status, confidence desc, updated_at desc);

create index if not exists idx_veyr_preferences_scoped_entity
  on public.veyr_preferences(user_id, scope, scope_id, entity_id, status);

create table if not exists public.veyr_preference_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  preference_id uuid not null references public.veyr_preferences(id) on delete cascade,
  source_type text not null
    check (source_type in ('user_explicit','veyr_explicit','shared_explicit','observed','inferred','manual','imported')),
  source_ref text,
  note text not null default '',
  confidence_delta double precision not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_veyr_preference_evidence_preference
  on public.veyr_preference_evidence(user_id, preference_id, created_at desc);

alter table public.veyr_self_profiles enable row level security;
alter table public.veyr_self_profile_versions enable row level security;
alter table public.veyr_preferences enable row level security;
alter table public.veyr_preference_evidence enable row level security;

drop policy if exists veyr_self_profiles_owner_all on public.veyr_self_profiles;
create policy veyr_self_profiles_owner_all
on public.veyr_self_profiles
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists veyr_self_profile_versions_owner_all on public.veyr_self_profile_versions;
create policy veyr_self_profile_versions_owner_all
on public.veyr_self_profile_versions
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists veyr_preferences_owner_all on public.veyr_preferences;
create policy veyr_preferences_owner_all
on public.veyr_preferences
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists veyr_preference_evidence_owner_all on public.veyr_preference_evidence;
create policy veyr_preference_evidence_owner_all
on public.veyr_preference_evidence
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.veyr_self_profiles to authenticated;
grant select, insert, update, delete on public.veyr_self_profile_versions to authenticated;
grant select, insert, update, delete on public.veyr_preferences to authenticated;
grant select, insert, update, delete on public.veyr_preference_evidence to authenticated;

comment on table public.veyr_self_profiles is
  'Veyr-owned current embodiment and preferred self-image. Separate from affect/desire and from user identity.';
comment on column public.veyr_self_profiles.body_profile is
  'Direct structured body description. Genitals may use explicit fields such as penis, glans, foreskin, testicles and semen when relevant.';
comment on table public.veyr_preferences is
  'Scoped preference facts. subject=user/veyr/shared and scope=relationship/novel/rp prevent cross-subject and cross-story leakage.';
comment on table public.veyr_preference_evidence is
  'Append-only evidence for preference accumulation and later correction/audit.';
