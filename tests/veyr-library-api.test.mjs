import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const api = readFileSync(new URL('../supabase/functions/veyr-library-files/index.ts', import.meta.url), 'utf8')
const adapter = readFileSync(new URL('../supabase/functions/_shared/library_storage.ts', import.meta.url), 'utf8')
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8')

test('library API re-verifies the real user session and never accepts an owner id from the browser', () => {
  assert.match(api, /client\.auth\.getUser\(\)/)
  assert.match(api, /userId: user\.id/)
  assert.doesNotMatch(api, /x-veyr-owner/i)
})

test('library API exposes only authenticated object operations through the shared storage adapter', () => {
  for (const symbol of ['listLibraryObjects', 'headLibraryObject', 'readLibraryObject', 'writeLibraryObject', 'deleteLibraryObject']) {
    assert.match(api, new RegExp(symbol))
  }
  for (const method of ["'GET'", "'HEAD'", "'POST'", "'PUT'", "'DELETE'"]) {
    assert.match(api, new RegExp(method))
  }
})

test('large uploads can stream to R2 while Supabase fallback materializes only on that backend', () => {
  assert.match(adapter, /ReadableStream<Uint8Array>/)
  assert.match(api, /body: request\.body/)
  assert.match(adapter, /args\.body instanceof ReadableStream/)
  assert.match(adapter, /await new Response\(args\.body\)\.blob\(\)/)
})

test('browser cannot inject bridge credentials and storage provider override is narrow', () => {
  assert.doesNotMatch(api, /VEYR_LIBRARY_R2_SECRET/)
  assert.match(api, /x-veyr-storage-provider/)
  assert.match(api, /value === 'r2' \|\| value === 'supabase'/)
})

test('new Edge Function is handler-authenticated in Supabase config', () => {
  assert.match(config, /\[functions\.veyr-library-files\][\s\S]*?verify_jwt = false/)
})
