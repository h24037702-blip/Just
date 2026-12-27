import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Memory hybrid retrieval searches the full canonical corpus and degrades to text', () => {
  const sql = read('supabase/migrations/20261130093000_veyr_memory_hybrid_retrieval.sql')
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(sql, /idx_memory_entries_veyr_content_trgm/u)
  assert.match(sql, /veyr_memory_search_hybrid/u)
  assert.match(sql, /m\.content ilike/u)
  assert.match(sql, /public\.similarity/u)
  assert.match(sql, /requested_status = 'confirmed'/u)
  assert.match(sql, /e\.content_hash = encode\(extensions\.digest\(m\.content, 'sha256'\)/u)
  assert.match(sql, /0\.45 \/ \(60\.0 \+ l\.rank_no\)/u)
  assert.match(sql, /0\.55 \/ \(60\.0 \+ v\.rank_no\)/u)
  assert.match(chat, /resolveLlmProviderById/u)
  assert.match(chat, /callProviderEmbeddings/u)
  assert.match(chat, /memory query embedding failed; using text retrieval/u)
  assert.match(chat, /shouldCreateMemoryQueryEmbedding/u)
  assert.match(chat, /informativeCharacters >= 6/u)
  assert.match(chat, /hybrid memory retrieval failed; using recent fallback/u)
  assert.doesNotMatch(chat, /fetchMemoriesByStatus/u)
})

test('pending Memory remains text-only while confirmed may use vectors', () => {
  const sql = read('supabase/migrations/20261130093000_veyr_memory_hybrid_retrieval.sql')
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(sql, /when requested_status <> 'confirmed' or p_query_embedding is null then null/u)
  assert.match(sql, /where requested_status = 'confirmed'/u)
  assert.match(chat, /p_query_embedding: status === 'confirmed' \? queryEmbedding : null/u)
  assert.match(chat, /p_profile_id: status === 'confirmed' \? profile\?\.id \?\? null : null/u)
})

test('confirmed mutations queue resumable indexing without blocking source writes', () => {
  const storage = read('src/storage/supabaseSync.ts')
  const embedding = read('src/storage/embeddingIndex.ts')
  assert.match(storage, /scheduleConfirmedMemoryEmbeddingBestEffort/u)
  assert.match(storage, /await import\('\.\/embeddingIndex'\)/u)
  assert.doesNotMatch(storage, /from '\.\/embeddingIndex'/u)
  assert.match(storage, /await scheduleMemoryEmbeddingIfActive\(entry\.id\)/u)
  assert.match(embedding, /sourceType: 'memory'/u)
  assert.match(embedding, /void continueEmbeddingJob\(jobId, 1\)\.catch/u)
  assert.match(embedding, /automatic embedding advance failed; queued job remains resumable/u)
})

test('JSON Memory import is idempotent and batches vector backfill', () => {
  const storage = read('src/storage/supabaseSync.ts')
  const page = read('src/pages/MemoryVaultPage.tsx')
  assert.match(storage, /normalizeMemoryImportKey/u)
  assert.match(storage, /existing\.status === 'pending' && item\.status === 'confirmed'/u)
  assert.match(storage, /const BATCH_SIZE = 100/u)
  assert.match(storage, /\.insert\(batch\.map\(\(item\) => item\.row\)\)/u)
  assert.match(storage, /pending→confirmed 升级未写入/u)
  assert.match(storage, /batch JSON import failed; retrying rows individually/u)
  assert.match(storage, /scheduleMissingMemoryEmbeddingsIfActive/u)
  assert.match(page, /data\.memoryEntries/u)
  assert.match(page, /memory_entries/u)
  assert.match(page, /confirmed\+pending/u)
  assert.match(page, /useState<MemoryStatus>\('pending'\)/u)
  assert.match(page, /先预览再写入/u)
})


test('Memory JSON export keeps round-trip metadata used by the importer', () => {
  const page = read('src/pages/ExportPage.tsx')
  assert.match(page, /source: string/u)
  assert.match(page, /updated_at: string/u)
  const start = page.indexOf('if (modules.memory) {', page.indexOf('const handleExport ='))
  const end = page.indexOf('if (modules.checkins)', start)
  assert.ok(start >= 0 && end > start)
  const loader = page.slice(start, end)
  assert.match(loader, /readAllPages<MemoryEntryRow>/u)
  assert.match(loader, /select\('id,content,source,status,created_at,updated_at,is_deleted', includeCount \? \{ count: 'exact' \} : \{\}\)/u)
  assert.match(loader, /\.eq\('user_id', user.id\)/u)
  assert.match(loader, /\.range\(from, to\)/u)
})

test('Memory migration is named for the guarded database sync path', () => {
  const workflow = read('.github/workflows/sync-veyr-database.yml')
  assert.match(workflow, /supabase\/migrations\/\*_veyr_\*\.sql/u)
  assert.match(workflow, /release:remote:preflight/u)
  assert.match(workflow, /release:remote:apply/u)
})
