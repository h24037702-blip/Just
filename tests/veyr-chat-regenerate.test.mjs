import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('regenerate reuses the existing user node and creates an assistant sibling', () => {
  const app = read('src/App.tsx')
  assert.match(app, /reuseUserMessage\?: ChatMessage/)
  assert.match(app, /const regenerateAssistant = useCallback/)
  assert.match(app, /reuseUserMessage: userMessage/)
  assert.match(app, /parentMessageId: reusedUserMessage\?\.id \?\? clientId/)
  assert.match(app, /if \(!reusedUserMessage\) \{\s*const \{ message: savedUserMessage/s)
})

test('regenerate pins runtime reconstruction to the reused user branch tip', () => {
  const app = read('src/App.tsx')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(app, /branchTipMessageId: savedUserMessageId \?\? undefined/)
  assert.match(edge, /branchTipMessageId\?: string/)
  assert.match(edge, /p_tip_message_id: branchTipMessageId \?\? null/)
  assert.match(edge, /payload\.branchTipMessageId \?\? null/)
})

test('assistant message actions expose independent regenerate without editing the user message', () => {
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(chat, /onRegenerateMessage/)
  assert.match(chat, />\s*重新生成\s*</u)
  assert.match(chat, /targetMessage\.id/)
})
