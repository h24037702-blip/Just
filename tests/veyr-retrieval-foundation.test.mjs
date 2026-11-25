import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const foundation = readFileSync(
  new URL('../supabase/migrations/20261125100000_veyr_retrieval_foundation.sql', import.meta.url),
  'utf8',
)
const storage = readFileSync(
  new URL('../supabase/migrations/20261125100500_veyr_library_storage.sql', import.meta.url),
  'utf8',
)

const normalized = foundation.toLowerCase()
const storageNormalized = storage.toLowerCase()

const newTables = [
  'veyr_embedding_profiles',
  'veyr_memory_embeddings',
  'veyr_library_files',
  'veyr_library_chunks',
  'veyr_library_chunk_embeddings',
  'veyr_embedding_jobs',
]

test('retrieval foundation is additive and keeps memory_entries as canonical source data', () => {
  assert.match(normalized, /create unique index if not exists uq_memory_entries_user_id_id/)
  assert.doesNotMatch(normalized, /alter\s+table\s+public\.memory_entries\s+(add|drop|alter)\s+column/)
  assert.doesNotMatch(normalized, /drop\s+table\s+(if\s+exists\s+)?public\.memory_entries/)
  assert.doesNotMatch(normalized, /(update|delete\s+from|truncate)\s+public\.memory_entries/)
  assert.match(normalized, /references public\.memory_entries\(user_id, id\)/)
})

test('vector data is sidecar/profile based and does not pin a global vector dimension', () => {
  assert.match(normalized, /create extension if not exists vector with schema extensions/)
  assert.match(normalized, /embedding extensions\.vector not null/)
  assert.match(normalized, /profile_id uuid not null/)
  assert.match(normalized, /dimensions integer/)
  assert.doesNotMatch(normalized, /vector\s*\(\s*\d+\s*\)/i)
  assert.doesNotMatch(normalized, /\b(hnsw|ivfflat)\b/i)
})

test('all new data tables are protected by RLS and authenticated ownership policies', () => {
  for (const table of newTables) {
    assert.match(normalized, new RegExp(`alter table public\\.${table} enable row level security`))
    assert.match(normalized, new RegExp(`grant select, insert, update, delete on table public\\.${table} to authenticated, service_role`))
  }
  assert.match(normalized, /user_id = \(select auth\.uid\(\)\)/)
})

test('cross-user references are guarded with composite ownership foreign keys', () => {
  assert.match(normalized, /foreign key \(user_id, memory_id\)/)
  assert.match(normalized, /foreign key \(user_id, profile_id\)/)
  assert.match(normalized, /foreign key \(user_id, file_id\)/)
  assert.match(normalized, /foreign key \(user_id, chunk_id\)/)
  assert.match(normalized, /references public\.llm_providers\(user_id, id\)/)
  assert.match(normalized, /references public\.stash_items\(user_id, id\)/)
})

test('library chunks keep exact-search data and source locators alongside future vectors', () => {
  assert.match(normalized, /search_tsv tsvector generated always/)
  assert.match(normalized, /to_tsvector\('simple'/)
  assert.match(normalized, /source_locator jsonb/)
  assert.match(normalized, /page_start integer/)
  assert.match(normalized, /page_end integer/)
  assert.match(normalized, /start_offset bigint/)
  assert.match(normalized, /end_offset bigint/)
  assert.match(normalized, /using gin\(search_tsv\)/)
})

test('embedding jobs are explicitly resumable and keep progress/error state', () => {
  for (const field of ['total_items', 'completed_items', 'failed_items', 'retry_count', 'cursor', 'last_error']) {
    assert.match(normalized, new RegExp(`\\b${field}\\b`))
  }
  for (const state of ['queued', 'running', 'paused', 'failed', 'completed', 'cancelled']) {
    assert.match(normalized, new RegExp(`'${state}'::text`))
  }
})

test('library storage is private and object access is scoped to the auth uid prefix', () => {
  assert.match(storageNormalized, /values \('veyr-library', 'veyr-library', false\)/)
  assert.match(storageNormalized, /bucket_id = 'veyr-library'/)
  assert.match(storageNormalized, /storage\.foldername\(name\)/)
  assert.match(storageNormalized, /auth\.uid\(\)/)
  for (const op of ['select', 'insert', 'update', 'delete']) {
    assert.match(storageNormalized, new RegExp(`for ${op} to authenticated`))
  }
})

const modelCapabilities = readFileSync(
  new URL('../supabase/migrations/20261125101000_veyr_model_capabilities.sql', import.meta.url),
  'utf8',
).toLowerCase()

test('model capabilities are additive and preserve existing chat models', () => {
  assert.match(modelCapabilities, /alter table public\.enabled_models/)
  assert.match(modelCapabilities, /add column if not exists capabilities jsonb not null default '\{"text":true\}'::jsonb/)
  assert.match(modelCapabilities, /add column if not exists context_length integer/)
  assert.match(modelCapabilities, /add column if not exists metadata jsonb not null default '\{\}'::jsonb/)
  assert.doesNotMatch(modelCapabilities, /delete\s+from\s+public\.enabled_models/)
  assert.doesNotMatch(modelCapabilities, /update\s+public\.enabled_models/)
  assert.doesNotMatch(modelCapabilities, /drop\s+table/)
})

const textRetrieval = readFileSync(
  new URL('../supabase/migrations/20261125101500_veyr_text_retrieval.sql', import.meta.url),
  'utf8',
).toLowerCase()

test('text retrieval remains usable without any embedding provider', () => {
  assert.match(textRetrieval, /create index if not exists idx_memory_entries_veyr_fts/)
  assert.match(textRetrieval, /veyr_memory_search_text/)
  assert.match(textRetrieval, /m\.status = 'confirmed'/)
  assert.match(textRetrieval, /not m\.is_deleted/)
  assert.match(textRetrieval, /veyr_library_search_text/)
  assert.match(textRetrieval, /c\.search_tsv @@ q/)
  assert.doesNotMatch(textRetrieval, /veyr_memory_embeddings|veyr_library_chunk_embeddings|<=>/)
})

test('text retrieval RPCs are owner-scoped, bounded and unavailable to anon', () => {
  assert.match(textRetrieval, /owner_id uuid := auth\.uid\(\)/)
  assert.match(textRetrieval, /least\(greatest\(coalesce\(p_limit, 20\), 1\), 100\)/)
  assert.match(textRetrieval, /revoke all on function public\.veyr_memory_search_text\(text, integer\) from public, anon/)
  assert.match(textRetrieval, /revoke all on function public\.veyr_library_search_text\(text, uuid, integer\) from public, anon/)
  assert.match(textRetrieval, /grant execute on function public\.veyr_memory_search_text\(text, integer\) to authenticated, service_role/)
  assert.match(textRetrieval, /grant execute on function public\.veyr_library_search_text\(text, uuid, integer\) to authenticated, service_role/)
})

const embeddingStatus = readFileSync(
  new URL('../supabase/migrations/20261125102000_veyr_embedding_status.sql', import.meta.url),
  'utf8',
).toLowerCase()

test('embedding status is read-only and detects missing/stale indexes', () => {
  assert.match(embeddingStatus, /veyr_embedding_index_status/)
  assert.match(embeddingStatus, /extensions\.digest\(m\.content, 'sha256'\)/)
  assert.match(embeddingStatus, /e\.content_hash = c\.content_hash/)
  assert.match(embeddingStatus, /e\.content_hash <> c\.content_hash/)
  assert.match(embeddingStatus, /greatest\(coalesce\(mem_total, 0\) - coalesce\(mem_indexed, 0\) - coalesce\(mem_stale, 0\), 0\)/)
  assert.match(embeddingStatus, /greatest\(coalesce\(lib_total, 0\) - coalesce\(lib_indexed, 0\) - coalesce\(lib_stale, 0\), 0\)/)
  assert.doesNotMatch(embeddingStatus, /\b(insert|update|delete|truncate)\b\s+(into\s+|from\s+)?public\./)
})

test('embedding status verifies profile ownership and is not callable by anon', () => {
  assert.match(embeddingStatus, /p\.id = p_profile_id and p\.user_id = owner_id/)
  assert.match(embeddingStatus, /revoke all on function public\.veyr_embedding_index_status\(uuid\) from public, anon/)
  assert.match(embeddingStatus, /grant execute on function public\.veyr_embedding_index_status\(uuid\) to authenticated, service_role/)
})

const parseJobs = readFileSync(
  new URL('../supabase/migrations/20261125102500_veyr_parse_jobs.sql', import.meta.url),
  'utf8',
).toLowerCase()

test('large-file parsing has a resumable ledger independent from embeddings', () => {
  assert.match(parseJobs, /create table if not exists public\.veyr_parse_jobs/)
  assert.match(parseJobs, /foreign key \(user_id, file_id\)/)
  for (const field of ['total_units', 'completed_units', 'failed_units', 'retry_count', 'cursor', 'last_error']) {
    assert.match(parseJobs, new RegExp(`\\b${field}\\b`))
  }
  assert.doesNotMatch(parseJobs, /veyr_embedding_jobs|veyr_library_chunk_embeddings|profile_id|extensions\.vector/)
})

test('parse jobs are owner-scoped and service-role deployable', () => {
  assert.match(parseJobs, /alter table public\.veyr_parse_jobs enable row level security/)
  assert.match(parseJobs, /grant select, insert, update, delete on table public\.veyr_parse_jobs to authenticated, service_role/)
  assert.match(parseJobs, /user_id = \(select auth\.uid\(\)\)/)
})


test('embedding status categories are mutually exclusive', () => {
  const sql = embeddingStatus
  assert.match(sql, /mem_total, 0\) - coalesce\(mem_indexed, 0\) - coalesce\(mem_stale, 0\)/)
  assert.match(sql, /lib_total, 0\) - coalesce\(lib_indexed, 0\) - coalesce\(lib_stale, 0\)/)
})
