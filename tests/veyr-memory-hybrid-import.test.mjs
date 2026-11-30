import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Memory JSON import is previewed in the Vault and preserves supported metadata', () => {
  const page = read('src/pages/MemoryVaultPage.tsx')
  const storage = read('src/storage/supabaseSync.ts')
  assert.match(page, /JSON 批量导入/u)
  assert.match(page, /memory_entries/u)
  assert.match(page, /saved_memories/u)
  assert.match(page, /statusBuckets/u)
  assert.match(page, /\['confirmed', 'confirmed'\]/u)
  assert.match(page, /importMemoryEntries/u)
  assert.match(storage, /export type MemoryImportItem/u)
  assert.match(storage, /source: typeof item\.source/u)
  assert.match(storage, /created_at: createdAt/u)
  assert.match(storage, /updated_at: normalizeMemoryImportTimestamp/u)
  assert.match(storage, /seen\.has\(content\)/u)
})

test('confirmed Memory mutations enqueue vector work without making vectors canonical', () => {
  const storage = read('src/storage/supabaseSync.ts')
  const embedding = read('src/storage/embeddingIndex.ts')
  assert.match(storage, /enqueueMemoryVectorBestEffort/u)
  assert.match(storage, /enqueueAllMemoryEmbeddingsIfActive/u)
  assert.match(embedding, /veyr_enqueue_memory_embedding_job/u)
  assert.match(embedding, /sourceType: 'memory_all'/u)
  assert.match(embedding, /continueEmbeddingJob\(jobId, maxBatches\)/u)
  assert.match(embedding, /后台推进 Memory 向量任务失败/u)
})

test('Memory hybrid retrieval searches the full corpus and rejects stale vectors', () => {
  const migration = read('supabase/migrations/20261130103000_veyr_memory_hybrid_retrieval.sql')
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(migration, /veyr_memory_search_hybrid/u)
  assert.match(migration, /m\.status = desired_status/u)
  assert.match(migration, /desired_status = 'confirmed'/u)
  assert.match(migration, /extensions\.digest\(m\.content, 'sha256'\)/u)
  assert.match(migration, /veyr_enqueue_memory_embedding_job/u)
  assert.match(migration, /metadata->>'content_hash' = v_hash/u)
  assert.match(migration, /operator\(extensions\.<=>\)/u)
  assert.match(chat, /veyr_memory_search_hybrid/u)
  assert.match(chat, /fetchRecentMemoriesByStatus/u)
  assert.doesNotMatch(chat, /limit: '50'/u)
  assert.doesNotMatch(chat, /selectRelevantMemories/u)
})

test('pending Memory retrieval never requests a query embedding', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /const profile = status === 'confirmed'/u)
  assert.match(chat, /const queryEmbedding = status === 'confirmed'/u)
  assert.match(chat, /p_status: status/u)
})

test('grouped Memory JSON keeps the bucket status when a nested status is invalid', () => {
  const page = read('src/pages/MemoryVaultPage.tsx')
  assert.match(page, /recordItem\.status === 'confirmed' \|\| recordItem\.status === 'pending'/u)
  assert.match(page, /: status/u)
  assert.doesNotMatch(page, /status: \(item as JsonRecord\)\.status \?\? status/u)
})

test('Memory import upgrades an existing pending row only when the incoming status resolves to confirmed', () => {
  const storage = read('src/storage/supabaseSync.ts')
  const page = read('src/pages/MemoryVaultPage.tsx')
  assert.match(storage, /existingEntry\.status === 'pending' && status === 'confirmed'/u)
  assert.match(storage, /\.eq\('status', 'pending'\)/u)
  assert.match(storage, /confirmedInserted \+ confirmedUpdated > 0/u)
  assert.match(page, /升级已有 pending/u)
  assert.doesNotMatch(storage, /existingEntry\.status === 'confirmed' && status === 'pending'[\s\S]*?update/u)
})
