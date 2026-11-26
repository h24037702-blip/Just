import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('manual context exclusion persists as message metadata without deleting branch nodes', () => {
  const migration = read('supabase/migrations/20261126090000_veyr_context_exclusion.sql')
  assert.match(migration, /veyr_set_message_context_excluded/u)
  assert.match(migration, /jsonb_build_object\('contextExcluded', true\)/u)
  assert.doesNotMatch(migration, /delete from public\.messages/u)
  assert.match(migration, /m\.user_id = auth\.uid\(\)/u)
})

test('runtime reconstruction skips excluded messages but preserves the selected branch tip', () => {
  const source = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(source, /meta\?\.contextExcluded !== true && meta\?\.context_excluded !== true/u)
  assert.match(source, /payload\.branchTipMessageId\?\.trim\(\) \|\| fullHistory\[fullHistory\.length - 1\]\?\.id/u)
})

test('chat UI can exclude and restore a message without hiding it from history', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  const sync = read('src/storage/supabaseSync.ts')
  assert.match(app, /setMessageContextExcluded/u)
  assert.match(sync, /veyr_set_message_context_excluded/u)
  assert.match(page, /从上下文排除/u)
  assert.match(page, /恢复到上下文/u)
  assert.match(page, /已排除上下文/u)
})
