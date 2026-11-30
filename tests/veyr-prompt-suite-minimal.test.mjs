import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Chat sessions persist a per-thread Prompt Suite profile', () => {
  const types = read('src/types.ts')
  const sync = read('src/storage/supabaseSync.ts')
  const local = read('src/storage/chatStorage.ts')
  const app = read('src/App.tsx')
  assert.match(types, /conversationProfileKey\?: string \| null/u)
  assert.match(sync, /conversation_profile_key: string \| null/u)
  assert.match(sync, /conversationProfileKey: row\.conversation_profile_key/u)
  assert.match(sync, /updateRemoteSessionConversationProfile/u)
  assert.match(local, /updateSessionConversationProfile/u)
  assert.match(app, /handleSessionConversationProfileChange/u)
})

test('Chat exposes exactly the initial full and minimal Veyr suites without changing model or reasoning controls', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /aria-label="提示词套装"/u)
  assert.match(page, /<option value="app_chat">完整 Veyr<\/option>/u)
  assert.match(page, /<option value="app_chat_minimal">极简 Veyr<\/option>/u)
  assert.match(page, /aria-label="选择模型"/u)
  assert.match(page, /思考链/u)
})

test('minimal suite reuses app_chat model channel and shared user_background', () => {
  const migration = read('supabase/migrations/20261130113000_veyr_minimal_prompt_suite.sql')
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  assert.match(migration, /'app_chat_minimal'/u)
  assert.match(migration, /'app_chat',\s*null,\s*'veyr_minimal_core'/su)
  assert.match(migration, /'veyr_minimal_rules'/u)
  assert.match(migration, /'veyr_minimal_reply_style'/u)
  assert.match(dispatch, /USER_BACKGROUND_PROMPT_NAME/u)
})

test('only minimal Chat opts into the compact provenance block', () => {
  const prompt = read('supabase/functions/conversation-dispatch/prompt.ts')
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  assert.match(prompt, /compactProvenance = false/u)
  assert.match(prompt, /\[PROMPT SUBJECTS\]/u)
  assert.match(prompt, /\[PROMPT PROVENANCE\]/u)
  assert.match(dispatch, /compactProvenance: profileKey === 'app_chat_minimal'/u)
})

test('minimal suite caps only its own browser history window', () => {
  const migration = read('supabase/migrations/20261130113000_veyr_minimal_prompt_suite.sql')
  const context = read('supabase/functions/conversation-dispatch/context.ts')
  const client = read('src/storage/conversationDispatch.ts')
  const app = read('src/App.tsx')
  assert.match(migration, /"max_history_tokens": 6000/u)
  assert.match(context, /max_history_tokens: number \| null/u)
  assert.match(client, /maxHistoryTokens/u)
  assert.match(app, /maxHistoryTokens\?: number \| null/u)
  assert.match(app, /historyTokenLimit = runtimePrompt\.contextRecipe\.maxHistoryTokens/u)
  assert.match(app, /runtimePrompt\?\.contextRecipe\.maxHistoryTokens \?\? null/u)
})
