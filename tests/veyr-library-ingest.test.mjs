import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const migration = readFileSync(new URL('../supabase/migrations/20261125104000_veyr_library_register.sql', import.meta.url), 'utf8')
const edge = readFileSync(new URL('../supabase/functions/veyr-library-ingest/index.ts', import.meta.url), 'utf8')
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8')
const lower = (value) => value.toLowerCase()

test('registration is owned, atomic and idempotent by provider/bucket/path', () => {
  const sql = lower(migration)
  assert.match(sql, /owner_id uuid := auth\.uid\(\)/)
  assert.match(sql, /storage_provider = v_provider/)
  assert.match(sql, /storage_bucket = v_bucket/)
  assert.match(sql, /storage_path = v_object_path/)
  assert.match(sql, /for update/)
})

test('changed files invalidate stale chunks and active parse jobs before requeue', () => {
  const sql = lower(migration)
  assert.match(sql, /delete from public\.veyr_library_chunks/)
  assert.match(sql, /superseded by a newer source object/)
  assert.match(sql, /status = 'cancelled'/)
  assert.match(sql, /insert into public\.veyr_parse_jobs/)
})

test('unchanged ready files do not create duplicate parse jobs', () => {
  const sql = lower(migration)
  assert.match(sql, /v_active_job is null/)
  assert.match(sql, /v_changed or target\.parse_status = any/)
})

test('parser hint is derived without parsing the file inside registration', () => {
  const sql = lower(migration)
  for (const parser of ['text', 'markdown', 'pdf', 'docx', 'epub', 'unknown']) assert.match(sql, new RegExp(`'${parser}'`))
  assert.doesNotMatch(sql, /pdfjs|mammoth|epub2/i)
})

test('ingest edge verifies user, heads storage, then calls the atomic registration rpc', () => {
  assert.match(edge, /client\.auth\.getUser\(\)/)
  assert.match(edge, /headLibraryObject/)
  assert.match(edge, /veyr_register_library_file/)
  assert.match(edge, /object not found/)
})


test('ingest function uses handler-level auth in Supabase config', () => {
  assert.match(config, /\[functions\.veyr-library-ingest\][\s\S]*?verify_jwt = false/)
})
