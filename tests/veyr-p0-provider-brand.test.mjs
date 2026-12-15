import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Veyr console uses the canonical provider/model catalog', () => {
  const consolePage = read('src/pages/VeyrConsolePage.tsx')
  assert.match(consolePage, /fetchEnabledModelsWithProviders/)
  assert.match(consolePage, /enableModelForProvider/)
  assert.doesNotMatch(consolePage, /\.from\(['\"]provider_models['\"]\)/)
  assert.doesNotMatch(consolePage, /\.from\(['\"]providers['\"]\)/)
})

test('enabled model types expose capabilities metadata', () => {
  const types = read('src/supabase/database.types.ts')
  const storage = read('src/storage/llmProviders.ts')
  assert.match(types, /capabilities: NonNullable<Json>/)
  assert.match(types, /context_length: number \| null/)
  assert.match(types, /metadata: NonNullable<Json>/)
  assert.match(storage, /normalizeCapabilities/)
  assert.match(storage, /updateModelMetadataForProvider/)
})

test('legacy provider migration is non-destructive and canonicalizes data', () => {
  const migration = read('supabase/migrations/20261125107800_veyr_provider_canonicalization.sql')
  assert.match(migration, /insert into public\.llm_providers/i)
  assert.match(migration, /insert into public\.enabled_models/i)
  assert.doesNotMatch(migration, /drop table/i)
})

test('PWA-visible brand is Veyr and cache namespace is bumped', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest'))
  const sw = read('public/sw.js')
  const index = read('index.html')
  assert.equal(manifest.name, 'Veyr')
  assert.equal(manifest.short_name, 'Veyr')
  assert.match(sw, /veyr-app-shell-v20/)
  assert.match(sw, /DEFAULT_NOTIFICATION_TITLE = 'Veyr'/)
  assert.match(index, /<title>Veyr<\/title>/)
  assert.doesNotMatch(index, /vite\.svg/)
})
