import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const page = readFileSync(new URL('../src/pages/ChatPage.tsx', import.meta.url), 'utf8')
const sync = readFileSync(new URL('../src/storage/supabaseSync.ts', import.meta.url), 'utf8')

test('editing a user message creates a new branch instead of overwriting the original row', () => {
  assert.match(page, /编辑并分支/)
  assert.match(app, /const parentMessageId = target\.parentMessageId \?\? null/)
  assert.match(app, /parentMessageId,/)
  assert.match(app, /useCurrentParent: false/)
  const branchStart = app.indexOf('const branchFromMessage = useCallback')
  const branchEnd = app.indexOf('const regenerateAssistant = useCallback', branchStart)
  assert.notEqual(branchStart, -1)
  assert.doesNotMatch(app.slice(branchStart, branchEnd), /sendMessage\(/)
  assert.match(sync, /veyr_append_chat_message/)
  assert.doesNotMatch(app, /from\('messages'\)\.update\([^)]*content/)
})

test('assistant replies are parented to the newly saved user branch message', () => {
  assert.match(app, /savedUserMessageId = savedUserMessage\.id/)
  assert.match(app, /parentMessageId: savedUserMessageId, useCurrentParent: false/)
})

test('message menu exposes previous and next branch navigation', () => {
  assert.match(page, /上一分支/)
  assert.match(page, /下一分支/)
  assert.match(app, /switchRemoteChatSibling\(messageId, direction\)/)
})

test('delete uses the safe branch-aware RPC instead of direct message delete', () => {
  assert.match(sync, /veyr_delete_chat_message/)
  assert.doesNotMatch(sync, /supabase\.from\('messages'\)\.delete\(\)\.eq\('id', messageId\)/)
})

test('reasoning toggle returns to the global default instead of pinning an equal override', () => {
  assert.match(page, /rawSessionOverrideReasoning === defaultReasoning/)
  assert.match(page, /nextReasoning === defaultReasoning \? null : nextReasoning/)
  assert.match(page, /onSelectReasoning\(null\)/)
  assert.match(page, /reasoningNormalizationRef/)
  assert.match(page, /reasoningHint = sessionOverrideReasoning === null \? '（默认）' : '（会话覆盖）'/u)
})
