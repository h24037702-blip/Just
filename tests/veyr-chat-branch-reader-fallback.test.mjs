import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')

test('Chat branch reader keeps RPC primary and uses owner-scoped fallback on RPC failure', () => {
  assert.match(source, /rest\/v1\/rpc\/veyr_chat_branch_path/u)
  assert.match(source, /if \(response\.ok\)/u)
  assert.match(source, /fetchConversationMessagesFallback\(userId, conversationId, branchTipMessageId\)/u)
  assert.match(source, /\.from\('sessions'\)[\s\S]*?\.eq\('user_id', userId\)[\s\S]*?\.eq\('id', conversationId\)/u)
  assert.match(source, /\.from\('messages'\)[\s\S]*?\.eq\('user_id', userId\)[\s\S]*?\.eq\('session_id', conversationId\)/u)
  assert.match(source, /parent_message_id/u)
  assert.match(source, /chain\.reverse\(\)/u)
})

test('Chat branch fallback preserves diagnostics instead of collapsing errors to a generic message', () => {
  assert.match(source, /branch RPC failed; using owner-scoped fallback/u)
  assert.match(source, /RPC \$\{response\.status\}/u)
  assert.doesNotMatch(source, /throw new Error\('load branch messages failed'\)/u)
})

test('all Chat branch reader callers provide the verified owner id', () => {
  const calls = [...source.matchAll(/fetchConversationMessages\([\s\S]*?\n\s*\)/gu)]
    .map((match) => match[0])
    .filter((call) => !call.startsWith('fetchConversationMessages ='))
  assert.ok(calls.length >= 3)
  for (const call of calls) assert.match(call, /userId/u)
})
