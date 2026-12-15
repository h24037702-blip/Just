-- Veyr Plugin Host foundation.
-- Canonical raw package bytes live in private Storage; these tables hold bounded metadata,
-- compatibility state and deterministic runtime configuration.

create table if not exists public.veyr_plugin_packages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  display_name text not null,
  version text not null default '',
  source_format text not null,
  package_hash text not null,
  storage_path text not null,
  manifest_json jsonb not null default '{}'::jsonb,
  enabled boolean not null default false,
  installed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_plugin_packages_name_check check (char_length(btrim(name)) between 1 and 120),
  constraint veyr_plugin_packages_display_name_check check (char_length(btrim(display_name)) between 1 and 160),
  constraint veyr_plugin_packages_source_format_check check (
    source_format in ('codex', 'claude', 'mixed', 'skill', 'hooks', 'mcp', 'legacy', 'unknown')
  ),
  constraint veyr_plugin_packages_hash_check check (package_hash ~ '^[0-9a-f]{64}$'),
  constraint veyr_plugin_packages_storage_path_check check (char_length(btrim(storage_path)) between 1 and 1200),
  unique (user_id, package_hash),
  unique (id, user_id)
);

create table if not exists public.veyr_plugin_runtime_configs (
  plugin_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  config jsonb not null default '{}'::jsonb,
  compatibility jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint veyr_plugin_runtime_configs_owner_fkey
    foreign key (plugin_id, user_id)
    references public.veyr_plugin_packages(id, user_id)
    on delete cascade
);

create index if not exists veyr_plugin_packages_user_enabled_idx
  on public.veyr_plugin_packages (user_id, enabled, updated_at desc);

create index if not exists veyr_plugin_runtime_configs_user_idx
  on public.veyr_plugin_runtime_configs (user_id, updated_at desc);

alter table public.veyr_plugin_packages enable row level security;
alter table public.veyr_plugin_runtime_configs enable row level security;

drop policy if exists veyr_plugin_packages_owner_select on public.veyr_plugin_packages;
create policy veyr_plugin_packages_owner_select
on public.veyr_plugin_packages for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists veyr_plugin_packages_owner_insert on public.veyr_plugin_packages;
create policy veyr_plugin_packages_owner_insert
on public.veyr_plugin_packages for insert to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists veyr_plugin_packages_owner_update on public.veyr_plugin_packages;
create policy veyr_plugin_packages_owner_update
on public.veyr_plugin_packages for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists veyr_plugin_packages_owner_delete on public.veyr_plugin_packages;
create policy veyr_plugin_packages_owner_delete
on public.veyr_plugin_packages for delete to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists veyr_plugin_runtime_configs_owner_select on public.veyr_plugin_runtime_configs;
create policy veyr_plugin_runtime_configs_owner_select
on public.veyr_plugin_runtime_configs for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists veyr_plugin_runtime_configs_owner_insert on public.veyr_plugin_runtime_configs;
create policy veyr_plugin_runtime_configs_owner_insert
on public.veyr_plugin_runtime_configs for insert to authenticated
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.veyr_plugin_packages p
    where p.id = plugin_id and p.user_id = (select auth.uid())
  )
);

drop policy if exists veyr_plugin_runtime_configs_owner_update on public.veyr_plugin_runtime_configs;
create policy veyr_plugin_runtime_configs_owner_update
on public.veyr_plugin_runtime_configs for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists veyr_plugin_runtime_configs_owner_delete on public.veyr_plugin_runtime_configs;
create policy veyr_plugin_runtime_configs_owner_delete
on public.veyr_plugin_runtime_configs for delete to authenticated
using ((select auth.uid()) = user_id);

revoke all on table public.veyr_plugin_packages from public, anon;
revoke all on table public.veyr_plugin_runtime_configs from public, anon;
grant select, insert, update, delete on table public.veyr_plugin_packages to authenticated;
grant select, insert, update, delete on table public.veyr_plugin_runtime_configs to authenticated;
grant all on table public.veyr_plugin_packages to service_role;
grant all on table public.veyr_plugin_runtime_configs to service_role;

insert into storage.buckets (id, name, public)
values ('veyr-plugin-packages', 'veyr-plugin-packages', false)
on conflict (id) do update set public = false;

drop policy if exists veyr_plugin_packages_objects_select_own on storage.objects;
create policy veyr_plugin_packages_objects_select_own
on storage.objects for select to authenticated
using (
  bucket_id = 'veyr-plugin-packages'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_plugin_packages_objects_insert_own on storage.objects;
create policy veyr_plugin_packages_objects_insert_own
on storage.objects for insert to authenticated
with check (
  bucket_id = 'veyr-plugin-packages'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_plugin_packages_objects_update_own on storage.objects;
create policy veyr_plugin_packages_objects_update_own
on storage.objects for update to authenticated
using (
  bucket_id = 'veyr-plugin-packages'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'veyr-plugin-packages'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_plugin_packages_objects_delete_own on storage.objects;
create policy veyr_plugin_packages_objects_delete_own
on storage.objects for delete to authenticated
using (
  bucket_id = 'veyr-plugin-packages'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
