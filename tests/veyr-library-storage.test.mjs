import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const worker = readFileSync(new URL('../cloudflare/library-worker/worker.js', import.meta.url), 'utf8')
const wrangler = readFileSync(new URL('../cloudflare/library-worker/wrangler.jsonc', import.meta.url), 'utf8')
const adapter = readFileSync(new URL('../supabase/functions/_shared/library_storage.ts', import.meta.url), 'utf8')
const migration = readFileSync(new URL('../supabase/migrations/20261125103000_veyr_library_external_storage.sql', import.meta.url), 'utf8')
const uniquenessMigration = readFileSync(new URL('../supabase/migrations/20261125103500_veyr_library_provider_uniqueness.sql', import.meta.url), 'utf8')

const lower = (value) => value.toLowerCase()

test('R2 bridge stays private and owner-prefixed', () => {
  assert.match(worker, /VEYR_LIBRARY_BRIDGE_SECRET/)
  assert.match(worker, /x-veyr-owner/i)
  assert.match(worker, /const prefix = `\$\{owner\}\//)
  assert.match(worker, /segments\.some\(\(segment\) => segment === '\.' \|\| segment === '\.\.'\)/)
  assert.doesNotMatch(worker, /Access-Control-Allow-Origin/i)
})

test('R2 worker exposes only narrow object operations', () => {
  for (const route of ['/health', '/v1/list', '/v1/object']) assert.match(worker, new RegExp(route.replaceAll('/', '\\/')))
  for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'POST']) assert.match(worker, new RegExp(`'${method}'`))
  assert.match(wrangler, /"binding": "LIBRARY"/)
  assert.match(wrangler, /"bucket_name": "veyr-library"/)
})

test('library adapter falls back to Supabase when R2 is unconfigured', () => {
  assert.match(adapter, /getDefaultLibraryStorageProvider/)
  assert.match(adapter, /r2Config\(\)\.configured \? 'r2' : 'supabase'/)
  assert.match(adapter, /storage\.from\(bucket\)\.list/)
  assert.match(adapter, /storage\.from\(args\.bucket \|\| DEFAULT_BUCKET\)\.download/)
  assert.match(adapter, /VEYR_LIBRARY_R2_URL/)
  assert.match(adapter, /VEYR_LIBRARY_R2_SECRET/)
})

test('provider metadata is additive and stores no credentials', () => {
  const sql = lower(migration)
  assert.match(sql, /add column if not exists storage_provider/)
  assert.match(sql, /add column if not exists storage_locator/)
  assert.match(sql, /add column if not exists etag/)
  assert.doesNotMatch(sql, /api_key|access_key|secret_key|password/)
})


test('storage identity includes provider so R2 and Supabase paths cannot collide', () => {
  const sql = lower(uniquenessMigration)
  assert.match(sql, /drop index if exists public\.uq_veyr_library_files_user_path/)
  assert.match(sql, /user_id, storage_provider, storage_bucket, storage_path/)
})

test('Supabase fallback supports pagination and metadata lookup without downloading objects', () => {
  assert.match(adapter, /const parsedOffset = Number\(args\.cursor \|\| '0'\)/)
  assert.match(adapter, /cursor: truncated \? String\(offset \+ rows\.length\) : null/)
  assert.match(adapter, /search: name/)
  assert.match(adapter, /lastModified: item\.updated_at \|\| item\.created_at \|\| null/)
})

test('bridge credentials override any caller supplied auth headers', () => {
  assert.match(adapter, /headers\.set\('authorization', `Bearer \$\{config\.secret\}`\)/)
  assert.match(adapter, /headers\.set\('x-veyr-owner', owner\)/)
})

test('list prefixes have identical owner scoping semantics across storage backends', () => {
  assert.match(adapter, /normalizeLibraryObjectKey\(owner, args\.prefix\)/)
})
