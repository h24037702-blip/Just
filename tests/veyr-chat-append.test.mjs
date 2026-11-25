import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(new URL('../supabase/migrations/20261125105000_veyr_chat_branch_append.sql', import.meta.url), 'utf8').toLowerCase()

test('legacy branchless chats are linked without rewriting content or ids', () => {
  assert.match(sql, /lag\(m\.id\) over/)
  assert.match(sql, /having count\(\*\) filter \(where parent_message_id is not null\) = 0/)
  assert.doesNotMatch(sql, /set\s+content\s*=/)
  assert.doesNotMatch(sql, /delete from public\.messages/)
})

test('append is atomic and locks one session leaf before inserting', () => {
  assert.match(sql, /veyr_append_chat_message/)
  assert.match(sql, /for update/)
  assert.match(sql, /insert into public\.messages/)
  assert.match(sql, /update public\.sessions/)
  assert.match(sql, /current_message_id = v_message\.id/)
})

test('explicit branch parent can bypass current leaf', () => {
  assert.match(sql, /p_parent_message_id uuid default null/)
  assert.match(sql, /p_use_current_parent boolean default true/)
  assert.match(sql, /if p_use_current_parent and v_parent is null/)
})

test('branch position is allocated among siblings of the same parent', () => {
  assert.match(sql, /max\(m\.branch_position\)/)
  assert.match(sql, /m\.parent_message_id is not distinct from v_parent/)
})
