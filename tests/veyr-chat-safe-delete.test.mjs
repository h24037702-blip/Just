import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(new URL('../supabase/migrations/20261125106000_veyr_chat_safe_delete.sql', import.meta.url), 'utf8').toLowerCase()

test('parent foreign key no longer cascades a whole chat branch', () => {
  assert.match(sql, /on delete restrict/)
  assert.doesNotMatch(sql, /on delete cascade/)
})

test('deleting one message reconnects direct children to its parent', () => {
  assert.match(sql, /update public\.messages child/)
  assert.match(sql, /set parent_message_id = v_parent_id/)
  assert.match(sql, /child\.parent_message_id = p_message_id/)
})

test('deleting the current leaf safely moves session pointer backward', () => {
  assert.match(sql, /if v_current = p_message_id then/)
  assert.match(sql, /v_current := v_parent_id/)
  assert.match(sql, /set current_message_id = v_current/)
})
