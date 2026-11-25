import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(new URL('../supabase/migrations/20261125105500_veyr_chat_branch_switch.sql', import.meta.url), 'utf8').toLowerCase()

test('branch switch is owner/session scoped and only accepts previous/next', () => {
  assert.match(sql, /p_direction not in \(-1, 1\)/)
  assert.match(sql, /m\.id = p_message_id and m\.user_id = owner_id/)
  assert.match(sql, /m\.session_id = v_session_id/)
})

test('branch switch resolves deepest descendant leaf and updates current tip', () => {
  assert.match(sql, /with recursive descendants/)
  assert.match(sql, /where not exists/)
  assert.match(sql, /order by l\.depth desc/)
  assert.match(sql, /set current_message_id = v_tip/)
})

test('branch switch never deletes or rewrites historical message content', () => {
  assert.doesNotMatch(sql, /delete from public\.messages/)
  assert.doesNotMatch(sql, /update public\.messages/)
  assert.doesNotMatch(sql, /set\s+content\s*=/)
})
