import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const source = fs.readFileSync(new URL('../supabase/functions/conversation-dispatch/index.ts', import.meta.url), 'utf8')

test('conversation-dispatch recovers a unique Auth owner when legacy owner UUID secret is invalid', () => {
  assert.match(source, /resolveConversationOwnerUserId/u)
  assert.match(source, /auth\.admin\.listUsers\(\{ page: 1, perPage: 2 \}\)/u)
  assert.match(source, /users\.length === 1/u)
  assert.match(source, /await resolveConversationOwnerUserId\(supabaseUrl\)/u)
  assert.match(source, /automatic owner recovery requires exactly one Auth user/u)
})
