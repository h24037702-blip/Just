import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const parseEdge = readFileSync(new URL('../supabase/functions/veyr-library-parse/index.ts', import.meta.url), 'utf8')
const shelf = readFileSync(new URL('../src/components/LibraryShelf.tsx', import.meta.url), 'utf8')
const storage = readFileSync(new URL('../supabase/functions/_shared/library_storage.ts', import.meta.url), 'utf8')
const ingest = readFileSync(new URL('../supabase/functions/veyr-library-ingest/index.ts', import.meta.url), 'utf8')
const client = readFileSync(new URL('../src/storage/libraryFiles.ts', import.meta.url), 'utf8')
const repair = readFileSync(new URL('../supabase/migrations/20261128160000_veyr_library_false_zero_size_fix.sql', import.meta.url), 'utf8')

test('Library parser preserves useful fields from structured non-Error failures', () => {
  assert.match(parseEdge, /const describeParseError/u)
  for (const key of ['name', 'message', 'code', 'details', 'hint', 'reason', 'error']) {
    assert.ok(parseEdge.includes(`'${key}'`), `missing structured error field ${key}`)
  }
  assert.match(parseEdge, /const message = describeParseError\(error\)/u)
  assert.doesNotMatch(parseEdge, /const message = error instanceof Error \? error\.message : String\(error\)/u)
  assert.match(parseEdge, /Unknown structured parser error/u)
})

test('missing R2 content-length stays unknown instead of becoming zero', () => {
  assert.match(storage, /const sizeHeader = response\.headers\.get\('content-length'\)/u)
  assert.match(storage, /sizeHeader === null \|\| sizeHeader\.trim\(\) === '' \? null : Number\(sizeHeader\)/u)
  assert.match(storage, /prefix: key, limit: 2/u)
  assert.doesNotMatch(storage, /const size = Number\(response\.headers\.get\('content-length'\)\)/u)
})

test('browser upload size is a second source for Library registration', () => {
  assert.match(client, /sizeBytes: blob\.size/u)
  assert.match(ingest, /sizeBytes\?: number \| null/u)
  assert.match(ingest, /head\.size \?\? clientReportedSize/u)
})

test('zero-byte UI is not treated as proof that a file is empty', () => {
  assert.doesNotMatch(shelf, /isEmptyFile/u)
  assert.doesNotMatch(shelf, /emptyFile \? '空文件'/u)
  assert.doesNotMatch(shelf, /空文件/u)
})

test('historical false-zero R2 files are narrowly requeued without touching parsed files', () => {
  assert.match(repair, /f\.size_bytes = 0/u)
  assert.match(repair, /not exists \([\s\S]*public\.veyr_library_chunks/u)
  assert.match(repair, /set size_bytes = null,[\s\S]*parse_status = 'pending'/u)
  assert.match(repair, /'repair', 'false_zero_size'/u)
})
