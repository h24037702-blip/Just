import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(
  new URL('../supabase/migrations/20261128153000_veyr_library_vector_operator_fix.sql', import.meta.url),
  'utf8',
)

test('hybrid Library search schema-qualifies pgvector cosine operators under empty search_path', () => {
  assert.match(sql, /set search_path = ''/u)
  const qualified = sql.match(/operator\(extensions\.<=>\)/gu) ?? []
  assert.equal(qualified.length, 2)
  assert.doesNotMatch(sql, /e\.embedding\s+<=>\s+p_query_embedding/u)
})
