import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../supabase/functions/veyr-weread-mcp/index.ts', import.meta.url), 'utf8')

test('weread_shelf keeps whole-shelf transport server-side and returns bounded pages', () => {
  assert.match(source, /callGateway\(apiKey, '\/shelf\/sync'\)/u)
  assert.match(source, /Math\.min\(Math\.max\(Math\.floor\(options\.count \?\? 40\), 1\), 100\)/u)
  assert.match(source, /filtered\.slice\(offset, offset \+ count\)/u)
  assert.match(source, /nextOffset = offset \+ page\.length < filtered\.length/u)
})

test('weread_shelf keyword searches the personal shelf title and author fields', () => {
  assert.match(source, /book\.title/u)
  assert.match(source, /book\.author/u)
  assert.match(source, /album\.albumInfo\.name/u)
  assert.match(source, /album\.albumInfo\.authorName/u)
  assert.match(source, /searchText\.includes\(foldedKeyword\)/u)
})
