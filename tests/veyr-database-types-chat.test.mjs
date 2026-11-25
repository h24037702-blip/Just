import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const types = readFileSync(new URL('../src/supabase/database.types.ts', import.meta.url), 'utf8')
const section = (start, end) => types.slice(types.indexOf(start), types.indexOf(end, types.indexOf(start)))

test('generated-type mirror includes Veyr branch fields only on normal chat tables', () => {
  const messages = section('      messages: {', '      music_now_playing: {')
  const sessions = section('      sessions: {', '      snack_posts: {')
  const rpSessions = section('      rp_sessions: {', '      rp_story_groups: {')
  for (const field of ['parent_message_id', 'branch_position', 'external_message_id', 'import_source']) {
    assert.match(messages, new RegExp(field))
  }
  for (const field of ['current_message_id', 'root_message_id', 'external_conversation_id', 'import_source']) {
    assert.match(sessions, new RegExp(field))
    assert.doesNotMatch(rpSessions, new RegExp(field))
  }
})
