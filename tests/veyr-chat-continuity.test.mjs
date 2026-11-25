import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(new URL('../supabase/migrations/20261125104500_veyr_chat_continuity.sql', import.meta.url), 'utf8').toLowerCase()

test('chat continuity migration is additive to existing sessions/messages', () => {
  assert.match(sql, /alter table public\.sessions/)
  assert.match(sql, /alter table public\.messages/)
  assert.doesNotMatch(sql, /drop table .*public\.(sessions|messages)/)
  assert.doesNotMatch(sql, /delete from public\.(sessions|messages)/)
})

test('imported ChatGPT provenance is retained without mixing with memory', () => {
  for (const field of ['import_source', 'external_conversation_id', 'external_message_id', 'source_metadata']) {
    assert.match(sql, new RegExp(field))
  }
  assert.doesNotMatch(sql, /memory_entries/)
})

test('message parent links cannot cross owners or sessions', () => {
  assert.match(sql, /foreign key \(user_id, session_id, parent_message_id\)/)
  assert.match(sql, /references public\.messages\(user_id, session_id, id\)/)
  assert.match(sql, /parent_message_id is null or parent_message_id <> id/)
})

test('cross-thread full-text search remains available without embeddings', () => {
  assert.match(sql, /veyr_chat_search_text/)
  assert.match(sql, /to_tsvector\('simple', m\.content\)/)
  assert.match(sql, /websearch_to_tsquery/)
  assert.match(sql, /s\.title/)
  assert.doesNotMatch(sql, /veyr_.*embedding|extensions\.vector|<=>/)
})

test('branch compression cache is separate from legacy compression_cache', () => {
  assert.match(sql, /create table if not exists public\.veyr_branch_compression_cache/)
  assert.match(sql, /branch_tip_message_id/)
  assert.match(sql, /primary key \(user_id, conversation_id, branch_tip_message_id\)/)
  assert.doesNotMatch(sql, /alter table public\.compression_cache .*drop/i)
})


test('branch-cache ownership key exists before its foreign key table and parent deletes are well-defined', () => {
  const ownerKey = sql.indexOf('create unique index if not exists uq_sessions_user_id_id')
  const cacheTable = sql.indexOf('create table if not exists public.veyr_branch_compression_cache')
  assert.ok(ownerKey >= 0 && cacheTable > ownerKey)
  assert.match(sql, /messages_parent_same_session_fkey[\s\S]*?on delete restrict/)
})

test('ChatGPT import is idempotent, batched and resolves parent links', () => {
  assert.match(sql, /veyr_import_chat_session/)
  assert.match(sql, /veyr_import_chat_message_batch/)
  assert.match(sql, /message batch too large \(max 500\)/)
  assert.match(sql, /external_parent_message_id/)
  assert.match(sql, /set parent_message_id = parent\.id/)
  assert.match(sql, /veyr_finalize_chat_import/)
})

test('branch path and sibling navigation are owner-scoped and cycle-bounded', () => {
  assert.match(sql, /veyr_chat_branch_path/)
  assert.match(sql, /array\[m\.id\]::uuid\[\]/)
  assert.match(sql, /not parent\.id = any\(chain\.visited\)/)
  assert.match(sql, /chain\.depth < 10000/)
  assert.match(sql, /veyr_chat_branch_siblings/)
  assert.match(sql, /parent_message_id is not distinct from t\.parent_message_id/)
  assert.match(sql, /veyr_set_current_chat_branch/)
})
