import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const workerUrl = new URL('../supabase/functions/veyr-embedding-worker/index.ts', import.meta.url)
const migrationUrl = new URL('../supabase/migrations/20261126073000_veyr_embedding_worker_control.sql', import.meta.url)
const clientUrl = new URL('../src/storage/embeddingIndex.ts', import.meta.url)
const panelUrl = new URL('../src/components/EmbeddingSettingsPanel.tsx', import.meta.url)
const shelfUrl = new URL('../src/components/LibraryShelf.tsx', import.meta.url)
const providerUrl = new URL('../supabase/functions/_shared/embedding-provider.ts', import.meta.url)

test('embedding worker reuses canonical Provider and shared /embeddings adapter', async () => {
  const [source, provider] = await Promise.all([
    readFile(workerUrl, 'utf8'),
    readFile(providerUrl, 'utf8'),
  ])
  assert.match(source, /resolveLlmProviderById/u)
  assert.match(source, /resolveActiveLlmProvider/u)
  assert.match(source, /callProviderEmbeddings/u)
  assert.match(provider, /getProviderApiRoot\(normalized\)/u)
  assert.match(provider, /\/v1\/embeddings/u)
  assert.match(provider, /payload\.result/u)
  assert.match(provider, /row\.embedding \?\? row\.vector \?\? row\.values/u)
  assert.match(provider, /normalizeModelIdForProvider/u)
  assert.match(provider, /redirect: 'error'/u)
})

test('embedding worker is resumable and content-hash idempotent', async () => {
  const source = await readFile(workerUrl, 'utf8')
  assert.match(source, /existing\.get\(item\.id\) !== item\.contentHash/u)
  assert.match(source, /last_id/u)
  assert.match(source, /\.eq\('updated_at', claimedUpdatedAt\)/u)
  assert.match(source, /source_type === 'profile_rebuild'/u)
  assert.match(source, /phase: 'memory'/u)
})

test('embedding control migration keeps old profile active until new index is complete', async () => {
  const source = await readFile(migrationUrl, 'utf8')
  assert.match(source, /veyr_set_active_embedding_profile/u)
  assert.match(source, /Embedding profile is incomplete/u)
  assert.match(source, /e\.content_hash is distinct from c\.content_hash/u)
  assert.match(source, /veyr_set_embedding_job_status/u)
  assert.match(source, /veyr_library_file_index_status/u)
})

test('embedding UI exposes profile, rebuild, resume and per-file build controls', async () => {
  const [client, panel, shelf] = await Promise.all([
    readFile(clientUrl, 'utf8'),
    readFile(panelUrl, 'utf8'),
    readFile(shelfUrl, 'utf8'),
  ])
  assert.match(client, /veyr_enqueue_embedding_job/u)
  assert.match(client, /veyr-embedding-worker/u)
  assert.match(client, /action: 'verify'/u)
  assert.match(panel, /验证模型/u)
  assert.match(panel, /verifyEmbeddingProfile/u)
  assert.match(panel, /补建资料库/u)
  assert.match(panel, /完整重建/u)
  assert.match(panel, /启用为当前向量索引/u)
  assert.match(shelf, /补建向量/u)
})


test('embedding profile verification probes one short text before any rebuild', async () => {
  const [worker, client, panel] = await Promise.all([
    readFile(workerUrl, 'utf8'),
    readFile(clientUrl, 'utf8'),
    readFile(panelUrl, 'utf8'),
  ])
  assert.match(worker, /body\.action === 'verify'/u)
  assert.match(worker, /Veyr embedding capability probe\./u)
  assert.match(worker, /last_verified_dimensions/u)
  assert.match(worker, /status: 'ready'/u)
  assert.match(client, /verifyEmbeddingProfile/u)
  assert.match(panel, /Profile 已创建，但验证失败/u)
  assert.match(panel, /profile\.status !== 'ready'/u)
})
