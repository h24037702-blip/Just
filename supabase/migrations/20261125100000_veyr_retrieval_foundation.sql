-- Veyr retrieval foundation.
-- Purely additive: existing memory/chat behaviour is unchanged until callers opt in.

create extension if not exists vector with schema extensions;

-- Composite ownership keys used by the new tables. These are additive indexes only.
create unique index if not exists uq_memory_entries_user_id_id
  on public.memory_entries (user_id, id);
create unique index if not exists uq_llm_providers_user_id_id
  on public.llm_providers (user_id, id);
create unique index if not exists uq_stash_items_user_id_id
  on public.stash_items (user_id, id);

-- One logical embedding configuration. The vector index is deliberately decoupled
-- from memory_entries/files so a model can be replaced and rebuilt without touching source data.
create table if not exists public.veyr_embedding_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_id uuid,
  name text not null,
  model_id text not null,
  dimensions integer,
  active boolean not null default false,
  status text not null default 'unverified',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_embedding_profiles_provider_fkey
    foreign key (user_id, provider_id)
    references public.llm_providers(user_id, id),
  constraint veyr_embedding_profiles_name_not_blank check (btrim(name) <> ''),
  constraint veyr_embedding_profiles_model_not_blank check (btrim(model_id) <> ''),
  constraint veyr_embedding_profiles_dimensions_check check (dimensions is null or dimensions > 0),
  constraint veyr_embedding_profiles_status_check check (status = any (array[
    'unverified'::text, 'ready'::text, 'paused'::text, 'error'::text
  ]))
);

create unique index if not exists uq_veyr_embedding_profiles_user_name
  on public.veyr_embedding_profiles(user_id, lower(name));
create unique index if not exists uq_veyr_embedding_profiles_one_active
  on public.veyr_embedding_profiles(user_id) where active;
create unique index if not exists uq_veyr_embedding_profiles_user_id_id
  on public.veyr_embedding_profiles(user_id, id);

-- Sidecar vectors for the existing memory_entries table.
create table if not exists public.veyr_memory_embeddings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid not null,
  profile_id uuid not null,
  content_hash text not null,
  embedding extensions.vector not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_memory_embeddings_memory_fkey
    foreign key (user_id, memory_id)
    references public.memory_entries(user_id, id)
    on delete cascade,
  constraint veyr_memory_embeddings_profile_fkey
    foreign key (user_id, profile_id)
    references public.veyr_embedding_profiles(user_id, id)
    on delete cascade,
  constraint veyr_memory_embeddings_hash_not_blank check (btrim(content_hash) <> '')
);

create unique index if not exists uq_veyr_memory_embeddings_memory_profile
  on public.veyr_memory_embeddings(user_id, memory_id, profile_id);
create index if not exists idx_veyr_memory_embeddings_profile
  on public.veyr_memory_embeddings(user_id, profile_id);

-- File records extend stash rather than replacing it. stash_item_id is optional so
-- existing text/link stash entries need no migration.
create table if not exists public.veyr_library_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  stash_item_id uuid,
  file_name text not null,
  mime_type text,
  storage_bucket text not null default 'veyr-library',
  storage_path text not null,
  size_bytes bigint,
  sha256 text,
  parse_status text not null default 'pending',
  parser text,
  parser_version text,
  page_count integer,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_library_files_stash_fkey
    foreign key (user_id, stash_item_id)
    references public.stash_items(user_id, id),
  constraint veyr_library_files_name_not_blank check (btrim(file_name) <> ''),
  constraint veyr_library_files_path_not_blank check (btrim(storage_path) <> ''),
  constraint veyr_library_files_size_check check (size_bytes is null or size_bytes >= 0),
  constraint veyr_library_files_page_count_check check (page_count is null or page_count >= 0),
  constraint veyr_library_files_parse_status_check check (parse_status = any (array[
    'pending'::text, 'parsing'::text, 'ready'::text, 'partial'::text,
    'failed'::text, 'unsupported'::text
  ]))
);

create unique index if not exists uq_veyr_library_files_user_path
  on public.veyr_library_files(user_id, storage_bucket, storage_path);
create unique index if not exists uq_veyr_library_files_user_id_id
  on public.veyr_library_files(user_id, id);
create index if not exists idx_veyr_library_files_stash
  on public.veyr_library_files(user_id, stash_item_id);
create index if not exists idx_veyr_library_files_parse_status
  on public.veyr_library_files(user_id, parse_status, created_at);

-- Parsed source text. source_locator is deliberately JSON so PDF pages, EPUB chapters,
-- DOCX headings and plain-text offsets can share one table without lossy coercion.
create table if not exists public.veyr_library_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_id uuid not null,
  chunk_index integer not null,
  content text not null,
  heading text,
  chapter text,
  page_start integer,
  page_end integer,
  start_offset bigint,
  end_offset bigint,
  token_count integer,
  content_hash text not null,
  source_locator jsonb not null default '{}'::jsonb,
  search_tsv tsvector generated always as (
    to_tsvector('simple', coalesce(heading, '') || ' ' || coalesce(chapter, '') || ' ' || content)
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_library_chunks_file_fkey
    foreign key (user_id, file_id)
    references public.veyr_library_files(user_id, id)
    on delete cascade,
  constraint veyr_library_chunks_index_check check (chunk_index >= 0),
  constraint veyr_library_chunks_content_not_blank check (btrim(content) <> ''),
  constraint veyr_library_chunks_page_order check (
    page_start is null or page_end is null or page_end >= page_start
  ),
  constraint veyr_library_chunks_offset_order check (
    start_offset is null or end_offset is null or end_offset >= start_offset
  ),
  constraint veyr_library_chunks_token_count_check check (token_count is null or token_count >= 0),
  constraint veyr_library_chunks_hash_not_blank check (btrim(content_hash) <> '')
);

create unique index if not exists uq_veyr_library_chunks_file_index
  on public.veyr_library_chunks(user_id, file_id, chunk_index);
create unique index if not exists uq_veyr_library_chunks_user_id_id
  on public.veyr_library_chunks(user_id, id);
create index if not exists idx_veyr_library_chunks_file
  on public.veyr_library_chunks(user_id, file_id, chunk_index);
create index if not exists idx_veyr_library_chunks_fts
  on public.veyr_library_chunks using gin(search_tsv);

create table if not exists public.veyr_library_chunk_embeddings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  chunk_id uuid not null,
  profile_id uuid not null,
  content_hash text not null,
  embedding extensions.vector not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_library_chunk_embeddings_chunk_fkey
    foreign key (user_id, chunk_id)
    references public.veyr_library_chunks(user_id, id)
    on delete cascade,
  constraint veyr_library_chunk_embeddings_profile_fkey
    foreign key (user_id, profile_id)
    references public.veyr_embedding_profiles(user_id, id)
    on delete cascade,
  constraint veyr_library_chunk_embeddings_hash_not_blank check (btrim(content_hash) <> '')
);

create unique index if not exists uq_veyr_library_chunk_embeddings_chunk_profile
  on public.veyr_library_chunk_embeddings(user_id, chunk_id, profile_id);
create index if not exists idx_veyr_library_chunk_embeddings_profile
  on public.veyr_library_chunk_embeddings(user_id, profile_id);

-- Generic resumable job ledger. source_id is intentionally not an FK because jobs can
-- target a single memory, file, folder or an entire profile rebuild.
create table if not exists public.veyr_embedding_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null,
  source_type text not null,
  source_id uuid,
  status text not null default 'queued',
  total_items integer not null default 0,
  completed_items integer not null default 0,
  failed_items integer not null default 0,
  retry_count integer not null default 0,
  cursor jsonb not null default '{}'::jsonb,
  last_error text,
  metadata jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_embedding_jobs_profile_fkey
    foreign key (user_id, profile_id)
    references public.veyr_embedding_profiles(user_id, id)
    on delete cascade,
  constraint veyr_embedding_jobs_source_type_check check (source_type = any (array[
    'memory'::text, 'memory_all'::text, 'library_file'::text,
    'library_folder'::text, 'library_all'::text, 'profile_rebuild'::text
  ])),
  constraint veyr_embedding_jobs_status_check check (status = any (array[
    'queued'::text, 'running'::text, 'paused'::text, 'failed'::text,
    'completed'::text, 'cancelled'::text
  ])),
  constraint veyr_embedding_jobs_counts_check check (
    total_items >= 0 and completed_items >= 0 and failed_items >= 0 and retry_count >= 0
    and completed_items + failed_items <= total_items
  )
);

create index if not exists idx_veyr_embedding_jobs_queue
  on public.veyr_embedding_jobs(user_id, status, created_at);
create index if not exists idx_veyr_embedding_jobs_profile
  on public.veyr_embedding_jobs(user_id, profile_id, status);

-- updated_at follows the repository's existing trigger convention.
drop trigger if exists trg_veyr_embedding_profiles_updated_at on public.veyr_embedding_profiles;
create trigger trg_veyr_embedding_profiles_updated_at
  before update on public.veyr_embedding_profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_veyr_memory_embeddings_updated_at on public.veyr_memory_embeddings;
create trigger trg_veyr_memory_embeddings_updated_at
  before update on public.veyr_memory_embeddings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_veyr_library_files_updated_at on public.veyr_library_files;
create trigger trg_veyr_library_files_updated_at
  before update on public.veyr_library_files
  for each row execute function public.set_updated_at();

drop trigger if exists trg_veyr_library_chunks_updated_at on public.veyr_library_chunks;
create trigger trg_veyr_library_chunks_updated_at
  before update on public.veyr_library_chunks
  for each row execute function public.set_updated_at();

drop trigger if exists trg_veyr_library_chunk_embeddings_updated_at on public.veyr_library_chunk_embeddings;
create trigger trg_veyr_library_chunk_embeddings_updated_at
  before update on public.veyr_library_chunk_embeddings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_veyr_embedding_jobs_updated_at on public.veyr_embedding_jobs;
create trigger trg_veyr_embedding_jobs_updated_at
  before update on public.veyr_embedding_jobs
  for each row execute function public.set_updated_at();

-- RLS: same user_id ownership model as the rest of Just.
alter table public.veyr_embedding_profiles enable row level security;
alter table public.veyr_memory_embeddings enable row level security;
alter table public.veyr_library_files enable row level security;
alter table public.veyr_library_chunks enable row level security;
alter table public.veyr_library_chunk_embeddings enable row level security;
alter table public.veyr_embedding_jobs enable row level security;

revoke all on table public.veyr_embedding_profiles from anon;
revoke all on table public.veyr_memory_embeddings from anon;
revoke all on table public.veyr_library_files from anon;
revoke all on table public.veyr_library_chunks from anon;
revoke all on table public.veyr_library_chunk_embeddings from anon;
revoke all on table public.veyr_embedding_jobs from anon;

grant select, insert, update, delete on table public.veyr_embedding_profiles to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_memory_embeddings to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_library_files to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_library_chunks to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_library_chunk_embeddings to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_embedding_jobs to authenticated, service_role;

-- One reusable ownership policy shape per table.
do $policies$
declare
  t text;
begin
  foreach t in array array[
    'veyr_embedding_profiles',
    'veyr_memory_embeddings',
    'veyr_library_files',
    'veyr_library_chunks',
    'veyr_library_chunk_embeddings',
    'veyr_embedding_jobs'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_delete_own', t);
  end loop;
end
$policies$;

comment on table public.veyr_embedding_profiles is 'Veyr embedding configurations. Source data is never stored here; profiles can be rebuilt/switched independently.';
comment on table public.veyr_memory_embeddings is 'Sidecar semantic vectors for existing memory_entries; memory_entries remains the canonical source of truth.';
comment on table public.veyr_library_files is 'File metadata for the Veyr library, optionally linked to an existing stash item.';
comment on table public.veyr_library_chunks is 'Parsed file chunks with source locators and PostgreSQL full-text search.';
comment on table public.veyr_library_chunk_embeddings is 'Sidecar vectors for library chunks, versioned by embedding profile.';
comment on table public.veyr_embedding_jobs is 'Resumable embedding work ledger. Safe to pause/retry without re-embedding completed items.';
