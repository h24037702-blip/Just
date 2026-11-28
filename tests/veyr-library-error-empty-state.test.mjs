import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const parseEdge = readFileSync(new URL('../supabase/functions/veyr-library-parse/index.ts', import.meta.url), 'utf8')
const shelf = readFileSync(new URL('../src/components/LibraryShelf.tsx', import.meta.url), 'utf8')

test('Library parser preserves useful fields from structured non-Error failures', () => {
  assert.match(parseEdge, /const describeParseError/u)
  for (const key of ['name', 'message', 'code', 'details', 'hint', 'reason', 'error']) {
    assert.ok(parseEdge.includes(`'${key}'`), `missing structured error field ${key}`)
  }
  assert.match(parseEdge, /const message = describeParseError\(error\)/u)
  assert.doesNotMatch(parseEdge, /const message = error instanceof Error \? error\.message : String\(error\)/u)
  assert.match(parseEdge, /Unknown structured parser error/u)
})

test('zero-byte completed files are not presented as searchable Library content', () => {
  assert.match(shelf, /file\.parseStatus === 'ready' && file\.sizeBytes === 0 && file\.chunkCount === 0/u)
  assert.match(shelf, /空文件/u)
  assert.match(shelf, /const pending = files\.length - ready - empty/u)
  assert.match(shelf, /emptyFile \? '空文件' : parseLabel\[file\.parseStatus\]/u)
})
