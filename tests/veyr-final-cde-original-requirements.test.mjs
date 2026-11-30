import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Prompt Suite is a per-thread full/minimal Veyr switch', () => {
  const types = read('src/types.ts')
  const sync = read('src/storage/supabaseSync.ts')
  const local = read('src/storage/chatStorage.ts')
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')

  assert.match(types, /conversationProfileKey\?: string \| null/u)
  assert.match(sync, /conversation_profile_key: string \| null/u)
  assert.match(sync, /updateRemoteSessionConversationProfile/u)
  assert.match(local, /updateSessionConversationProfile/u)
  assert.match(app, /handleSessionConversationProfileChange/u)
  assert.match(page, /aria-label="选择 Veyr 模式"/u)
  assert.match(page, /<option value="app_chat">完整 Veyr<\/option>/u)
  assert.match(page, /<option value="app_chat_minimal">极简 Veyr<\/option>/u)
})

test('Minimal Veyr keeps Memory access and a bounded short history', () => {
  const migration = read('supabase/migrations/20261130113000_veyr_minimal_prompt_suite.sql')
  assert.match(migration, /'app_chat_minimal'/u)
  assert.match(migration, /'app_chat',\s*null,\s*'veyr_minimal_core'/su)
  assert.match(migration, /"external_sources": \["memory_entries"\]/u)
  assert.match(migration, /"max_history_tokens": 6000/u)
  assert.doesNotMatch(migration, /"external_sources": \[\]/u)
})

test('Minimal Veyr avoids automatic Memory injection, search and MCP discovery unless explicitly needed', () => {
  const app = read('src/App.tsx')
  const contract = read('supabase/functions/openrouter-chat/context-contract.ts')
  assert.match(app, /turnInjectionOptions\.memoEnabled[\s\S]*?buildMemoInjectionFromToggle\(content\)[\s\S]*?: minimalConversationProfile[\s\S]*?\? null[\s\S]*?: await buildMemoInjectionBlock\(content\)/u)
  assert.match(app, /automaticSearchIntent = archiveRecallRequested \|\| minimalConversationProfile[\s\S]*?\? null/u)
  assert.match(app, /shouldDiscoverMcpTools = !minimalConversationProfile/u)
  assert.match(app, /const alwaysOnNames = minimalConversationProfile[\s\S]*?new Set<string>\(\)/u)
  assert.match(app, /shouldDiscoverPreviewTools = !minimalConversationProfile/u)
  assert.match(app, /极简 Veyr：本轮没有显式工具需求，跳过 MCP 工具目录发现/u)
  assert.match(app, /if \(minimalConversationProfile\) return null[\s\S]*?const socialWikiReminder = await noteWikiPersonMentions\(content\)/u)
  assert.match(contract, /profile_key: string \| null/u)
  assert.match(contract, /contract\.profile_key === 'app_chat_minimal'\) return false/u)
  assert.match(contract, /contract\.external_sources\.includes\('memory_entries'\)/u)
})

test('H Input Decoder stores tiny learned state and does not trigger merely because tech English appears in Chinese', () => {
  const migration = read('supabase/migrations/20261130114000_veyr_input_decoder_config.sql')
  const storage = read('src/storage/inputDecoder.ts')
  const decoder = read('src/lib/inputDecoder.ts')
  const app = read('src/App.tsx')

  assert.match(migration, /alter table public\.user_settings/u)
  assert.match(migration, /input_decoder_config jsonb/u)
  assert.doesNotMatch(migration, /create table/u)
  assert.match(storage, /CACHE_TTL_MS = 5 \* 60 \* 1000/u)
  assert.match(storage, /rememberInputDecoderCandidate/u)
  assert.match(storage, /keepInputDecoderCandidate/u)
  assert.match(storage, /rejectInputDecoderPattern/u)
  assert.match(decoder, /confirmed_patterns/u)
  assert.match(decoder, /candidate_patterns/u)
  assert.match(decoder, /disabled_patterns/u)

  assert.match(decoder, /Normal project terms such as GitHub \/ API \/ MCP \/ Veyr must not inject/u)
  assert.match(decoder, /countPinyinSignals/u)
  assert.match(decoder, /SHORT_FRAGMENT_PATTERN\.test\(text\) && signalCount > 0/u)
  assert.match(decoder, /containsLearnedPattern/u)
  assert.match(decoder, /shouldActivateInputDecoder\(rawText, config\)/u)
  assert.match(decoder, /addInputDecoderCandidate/u)
  assert.match(decoder, /confirmInputDecoderCandidate/u)
  assert.match(decoder, /disableInputDecoderPattern/u)

  assert.match(app, /buildInputDecoderPrompt\(await loadInputDecoderConfig\(user\.id\), content\)/u)
  assert.match(app, /buildInputDecoderPrompt\(await loadInputDecoderConfig\(user\.id\), previewDraftText\)/u)
})

test('Language Practice reuses Snacks, keeps search explicit, caps evidence calls, and uses bounded Hybrid Memory', () => {
  const page = read('src/pages/SnacksPage.tsx')
  const lib = read('src/lib/languagePractice.ts')
  const edge = read('supabase/functions/openrouter-chat/index.ts')

  assert.match(page, /useState\(false\).*searchEnabled|searchEnabled.*useState\(false\)/su)
  assert.match(page, /if \(!searchEnabled\) \{/u)
  assert.match(page, /const allTools = await listMcpTools\(auth\)/u)
  assert.match(page, /\.slice\(0, 2\)/u)
  assert.match(page, /module: 'language-practice'/u)
  assert.match(page, /const \[practiceReasoning, setPracticeReasoning\] = useState\(false\)/u)
  assert.match(page, /veyr-language-practice-reasoning/u)
  assert.match(page, /Decoder \{showDecoderLearning \? '收起' : '学习'\}/u)
  assert.match(lib, /至少给三个有区别的可用方向/u)
  assert.match(lib, /只给一个很小的下一步/u)

  assert.match(edge, /LANGUAGE_PRACTICE_MEMORY_CONFIRMED_LIMIT = 4/u)
  assert.match(edge, /LANGUAGE_PRACTICE_MEMORY_PENDING_LIMIT = 2/u)
  assert.match(edge, /LANGUAGE_PRACTICE_MEMORY_FALLBACK_CONFIRMED_LIMIT = 2/u)
  assert.match(edge, /LANGUAGE_PRACTICE_MEMORY_FALLBACK_PENDING_LIMIT = 1/u)
  assert.match(edge, /retrieveMemoryContext\(userId, queryText, limits\)/u)
})

test('Novel Writing Assist keeps correction memory inside the current book and leaves pure Novel isolated', () => {
  const page = read('src/pages/NovelPage.tsx')
  const contract = read('supabase/functions/openrouter-chat/context-contract.ts')

  assert.match(page, /writing_assist: next/u)
  assert.match(page, /\.\.\.\(book\.modelConfig \?\? \{\}\)/u)
  assert.match(page, /已记住这次纠正，只作用于当前这本书/u)
  assert.match(page, /必须给出 A\/B\/C 三个真正不同的方向/u)
  assert.match(page, /任何【锁定词】必须逐字保留/u)
  assert.match(page, /\[selectedText, question\]\.filter\(Boolean\)\.join\('\\n'\)/u)
  assert.match(page, /assistVerificationEnabled[\s\S]*?useState\(false\)|useState\(false\)[\s\S]*?assistVerificationEnabled/u)
  assert.match(page, /sourceResult\.toolCalls[\s\S]*?\.slice\(0, 2\)/u)

  assert.match(page, /module: 'novel' \| 'novel-assist' = 'novel'/u)
  assert.match(contract, /return !payload\.module \|\| payload\.module === 'chitchat'/u)
  assert.doesNotMatch(contract, /payload\.module === 'novel'/u)
})

test('Nightmist override retires the legacy white/pink Snacks appearance without changing the compatible route', () => {
  const css = read('src/pages/SnacksPage.css')
  const home = read('src/pages/HomePage.tsx')
  assert.match(css, /Final Nightmist override/u)
  assert.match(css, /background: var\(--surface\)/u)
  assert.match(css, /border-color: var\(--glass-border\)/u)
  assert.match(css, /\.snacks-page \.snacks-composer textarea,/u)
  assert.match(css, /\.snacks-page \.tts-button--playing \{[\s\S]*?animation: none;/u)
  assert.match(home, /语言练习/u)
})
