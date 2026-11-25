-- Veyr library storage-provider metadata.
-- Additive only: existing Supabase-backed files remain valid and default to provider=supabase.

alter table public.veyr_library_files
  add column if not exists storage_provider text not null default 'supabase',
  add column if not exists storage_locator jsonb not null default '{}'::jsonb,
  add column if not exists etag text,
  add column if not exists source_modified_at timestamptz;

create index if not exists idx_veyr_library_files_provider
  on public.veyr_library_files(user_id, storage_provider, created_at);

comment on column public.veyr_library_files.storage_provider is
  'Physical object backend. Existing rows default to supabase; R2 can be enabled later without changing retrieval tables.';
comment on column public.veyr_library_files.storage_locator is
  'Provider-specific non-secret metadata such as account/bucket/object identifiers. Never store API keys here.';
comment on column public.veyr_library_files.etag is
  'Provider object version/etag when available, used to detect source changes without reparsing unchanged files.';
comment on column public.veyr_library_files.source_modified_at is
  'Last-modified timestamp reported by the physical storage provider, when available.';
