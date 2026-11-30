import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Prompt Suite migration adds Minimal Veyr without replacing Full Veyr', () => {
  const sql = read('supabase/migrations/20261130110000_veyr_prompt_suites.sql')
  assert.match(sql, /app_chat_minimal/u)
  assert.match(sql, /veyr_minimal_core/u)
  assert.match(sql, /veyr_minimal_rules/u)
  assert.match(sql, /veyr_minimal_reply_style/u)
  assert.match(sql, /"max_history_tokens": 6000/u)
  assert.match(sql, /model_channel_name[\s\S]*?'app_chat'/u)
  assert.doesNotMatch(sql, /insert into public\.prompt_templates[\s\S]*?'user_background'[\s\S]*?values/iu)
})

test('conversation profile is persisted through local and remote session models', () => {
  const types = read('src/types.ts')
  const local = read('src/storage/chatStorage.ts')
  const remote = read('src/storage/supabaseSync.ts')
  assert.match(types, /conversationProfileKey\?: string \| null/u)
  assert.match(local, /updateSessionConversationProfile/u)
  assert.match(remote, /conversation_profile_key/u)
  assert.match(remote, /updateRemoteSessionConversationProfile/u)
})

test('Chat exposes a one-tap Full and Minimal Veyr suite switch', () => {
  const page = read('src/pages/ChatPage.tsx')
  const app = read('src/App.tsx')
  assert.match(page, /Prompt 套装/u)
  assert.match(page, />\s*完整\s*</u)
  assert.match(page, />\s*极简\s*</u)
  assert.match(page, /onSelectConversationProfile\('app_chat'\)/u)
  assert.match(page, /onSelectConversationProfile\('app_chat_minimal'\)/u)
  assert.match(page, /disabled=\{isStreaming\}/u)
  assert.match(app, /handleSessionConversationProfileChange/u)
})

test('Minimal Veyr caps ordinary Chat history and keeps automatic Search and Memo off', () => {
  const app = read('src/App.tsx')
  assert.match(app, /capChatHistoryByTokens/u)
  assert.match(app, /runtimePrompt\.contextRecipe\.maxHistoryTokens/u)
  assert.match(app, /runtimeProfileKey === 'app_chat_minimal'/u)
  assert.match(app, /minimalProfile[\s\S]*?\? null[\s\S]*?buildMemoInjectionBlock/u)
  assert.match(app, /archiveRecallRequested \|\| minimalProfile/u)
  assert.match(app, /previewArchiveRecall \|\| previewMinimalProfile/u)
})

test('runtime prompt returns the profile context recipe to the browser', () => {
  const edge = read('supabase/functions/conversation-dispatch/index.ts')
  const client = read('src/storage/conversationDispatch.ts')
  const context = read('supabase/functions/conversation-dispatch/context.ts')
  assert.match(edge, /context_recipe: runtimePrompt\.contextRecipe/u)
  assert.match(edge, /maxHistoryTokens: contextRecipe\.max_history_tokens/u)
  assert.match(client, /maxHistoryTokens: number \| null/u)
  assert.match(context, /max_history_tokens: number \| null/u)
  assert.match(context, /Math\.min\(modelBudget, profileCap\)/u)
})

test('Minimal Veyr uses compact provenance while Full Veyr keeps the established provenance', () => {
  const prompt = read('supabase/functions/conversation-dispatch/prompt.ts')
  const edge = read('supabase/functions/conversation-dispatch/index.ts')
  assert.match(prompt, /compactProvenance = false/u)
  assert.match(prompt, /Authorship and described subject are different concepts/u)
  assert.match(prompt, /<assistant_identity> describes Veyr/u)
  assert.match(edge, /compactProvenance: profileKey === 'app_chat_minimal'/u)
})

test('Prompt Library exposes suite bindings and publishes editable history budgets', () => {
  const page = read('src/pages/PromptLibraryPage.tsx')
  assert.match(page, /Prompt 套装/u)
  assert.match(page, /历史 token 上限/u)
  assert.match(page, /conversation_profile_publish/u)
  assert.match(page, /max_history_tokens/u)
  assert.match(page, /p_expected_active_version:suite\.version/u)
  assert.match(page, /user_background（共享）/u)
})
