import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(new URL('../supabase/migrations/20261125106500_veyr_chat_search_cjk.sql', import.meta.url), 'utf8').toLowerCase()

test('cross-thread search keeps FTS and adds CJK-friendly trigram/substring fallback', () => {
  assert.match(sql, /create extension if not exists pg_trgm/)
  assert.match(sql, /gin_trgm_ops/)
  assert.match(sql, /to_tsvector\('simple', m\.content\) @@ q/)
  assert.match(sql, /m\.content ilike like_pattern/)
  assert.match(sql, /public\.similarity\(m\.content, raw_query\)/)
})

test('search remains owner scoped and bounded', () => {
  assert.match(sql, /owner_id uuid := auth\.uid\(\)/)
  assert.match(sql, /m\.user_id = owner_id/)
  assert.match(sql, /least\(greatest\(coalesce\(p_limit, 30\), 1\), 100\)/)
})
