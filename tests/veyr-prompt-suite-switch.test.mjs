import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('ordinary Chat exposes exactly the Full and Minimal Veyr Prompt Suites', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /aria-label="选择 Veyr 模式"/u)
  assert.match(page, /<option value="app_chat">完整 Veyr<\/option>/u)
  assert.match(page, /<option value="app_chat_minimal">极简 Veyr<\/option>/u)
  const suiteOptions = page.match(/<option value="app_chat(?:_minimal)?">/gu) ?? []
  assert.equal(suiteOptions.length, 2)
})

test('Prompt Suite choice is persisted per session locally and remotely', () => {
  const types = read('src/types.ts')
  const local = read('src/storage/chatStorage.ts')
  const remote = read('src/storage/supabaseSync.ts')
  const app = read('src/App.tsx')
  assert.match(types, /conversationProfileKey\?: string \| null/u)
  assert.match(local, /updateSessionConversationProfile/u)
  assert.match(remote, /conversation_profile_key/u)
  assert.match(remote, /updateRemoteSessionConversationProfile/u)
  assert.match(app, /handleSessionConversationProfileChange/u)
  assert.match(app, /onSelectConversationProfile/u)
})

test('Minimal Veyr is opt-in and shares the ordinary Chat model channel', () => {
  const migration = read('supabase/migrations/20261130110000_veyr_minimal_prompt_suite.sql')
  assert.match(migration, /profile_key = 'app_chat_minimal'/u)
  assert.match(migration, /port_key = 'app_chat_minimal'/u)
  assert.match(migration, /'app_chat_minimal',[\s\S]*?'api',[\s\S]*?'app_chat'/u)
  assert.match(migration, /'veyr_minimal_core'/u)
  assert.match(migration, /'veyr_minimal_behavior'/u)
  assert.match(migration, /'veyr_minimal_constraints'/u)
  assert.doesNotMatch(migration, /update\s+public\.sessions/iu)
})

test('Minimal Veyr keeps shared user_background but uses compact subject provenance', () => {
  const prompt = read('supabase/functions/conversation-dispatch/prompt.ts')
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  assert.match(prompt, /USER_BACKGROUND_PROMPT_NAME = 'user_background'/u)
  assert.match(prompt, /profileKey === 'app_chat_minimal'/u)
  assert.match(prompt, /\[SUBJECT BOUNDARY\]/u)
  assert.match(prompt, /\[PROMPT PROVENANCE\]/u)
  assert.match(dispatch, /composeConversationSystemPrompt\([\s\S]*?profileKey/u)
  assert.match(dispatch, /USER_BACKGROUND_PROMPT_NAME/u)
})

test('Full Veyr remains the resolver default when a session has no explicit suite', () => {
  const prompt = read('supabase/functions/conversation-dispatch/prompt.ts')
  assert.match(prompt, /const explicitProfile = conversationProfileKey\?\.trim\(\)/u)
  assert.match(prompt, /if \(explicitProfile\)[\s\S]*?return explicitProfile/u)
  assert.match(prompt, /return 'app_chat'/u)
})

test('Minimal Veyr keeps Memory but suppresses automatic Memo and inferred Search', () => {
  const app = read('src/App.tsx')
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(app, /minimalConversationProfile[\s\S]*?buildMemoInjectionBlock/u)
  assert.match(app, /archiveRecallRequested \|\| minimalConversationProfile[\s\S]*?\? null/u)
  assert.match(app, /turnInjectionOptions\.searchEnabled[\s\S]*?'manual'/u)
  assert.match(chat, /maybeInjectMemory/u)
  assert.match(chat, /module: 'chitchat'|shouldInjectChitchatMemory/u)
})

test('Minimal Veyr skips MCP discovery on plain turns and restores it for explicit tool needs', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const shouldDiscoverMcpTools = !minimalConversationProfile/u)
  assert.match(app, /searchMode !== 'off'/u)
  assert.match(app, /turnInjectionOptions\.dailyToolsEnabled/u)
  assert.match(app, /turnInjectionOptions\.archiveToolsEnabled/u)
  assert.match(app, /archiveRecallRequested/u)
  assert.match(app, /currentTurnHasTextFileAsset/u)
  assert.match(app, /imageToolRequested/u)
  assert.match(app, /vossToolRequested/u)
  assert.match(app, /externalMcpRequested/u)
  assert.match(app, /if \(!modelToolFused && shouldDiscoverMcpTools\)[\s\S]*?listMcpTools/u)
  assert.match(app, /else if \(!modelToolFused\)[\s\S]*?discoveredToolNames: \[\]/u)
})

test('Full Veyr retains the existing automatic tool surface', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const alwaysOnNames = minimalConversationProfile[\s\S]*?: new Set\(ALWAYS_ON_VOSS_TOOL_NAMES\)/u)
  assert.match(app, /if \(!minimalConversationProfile \|\| imageToolRequested\)/u)
  assert.match(app, /!minimalConversationProfile \|\| externalMcpRequested/u)
})
