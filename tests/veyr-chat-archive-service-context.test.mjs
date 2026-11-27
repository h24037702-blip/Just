import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(new URL('../supabase/migrations/20261125107000_veyr_chat_archive_service_context.sql', import.meta.url), 'utf8').toLowerCase()

test('archive context service is service-role only', () => {
  assert.match(sql, /revoke all on function public\.veyr_chat_archive_context_service[\s\S]*from public, anon, authenticated/)
  assert.match(sql, /grant execute on function public\.veyr_chat_archive_context_service[\s\S]*to service_role/)
})

test('archive context uses recursive parent/descendant paths and prefers current branch', () => {
  assert.match(sql, /with recursive/)
  assert.match(sql, /current_path as/)
  assert.match(sql, /ancestors as/)
  assert.match(sql, /descendants as/)
  assert.match(sql, /case when cp\.id is not null then 0 else 1 end/)
  assert.match(sql, /m\.parent_message_id = d\.id/)
})

test('archive context is bounded to small visible windows', () => {
  assert.match(sql, /least\(greatest\(coalesce\(p_before, 4\), 0\), 20\)/)
  assert.match(sql, /least\(greatest\(coalesce\(p_after, 4\), 0\), 20\)/)
})


test('archive context keeps reserved position output quoted', () => {
  assert.match(sql, /returns table \(\s*"position" integer,/)
  assert.match(sql, /as "position"/)
  assert.match(sql, /order by "position"/)
})
