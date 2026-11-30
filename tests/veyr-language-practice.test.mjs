import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Language Practice reuses Snacks storage instead of creating a parallel content table', () => {
  const migration = read('supabase/migrations/20261130111000_veyr_language_practice.sql')
  assert.match(migration, /alter table public\.snack_posts/u)
  assert.match(migration, /exercise_mode/u)
  assert.match(migration, /assist_type/u)
  assert.match(migration, /default 'free_write'/u)
  assert.doesNotMatch(migration, /create table(?: if not exists)? public\.language_/iu)
})

test('Language Practice exposes four exercise modes and one assist field', () => {
  const types = read('src/types.ts')
  const page = read('src/pages/SnacksPage.tsx')
  for (const mode of ['random_word', 'themed_word', 'word_finding', 'free_write']) {
    assert.match(types, new RegExp(`'${mode}'`, 'u'))
    assert.match(page, new RegExp(`value: '${mode}'`, 'u'))
  }
  for (const assist of ['sentence', 'word', 'knowledge', 'register', 'imagery', 'usage']) {
    assert.match(types, new RegExp(`'${assist}'`, 'u'))
  }
  assert.match(page, /assistType/u)
  assert.match(page, /🧩 句式/u)
  assert.match(page, /🔎 找词/u)
  assert.match(page, /📚 知识/u)
  assert.match(page, /🎚️ 语感/u)
  assert.match(page, /🪶 意象/u)
  assert.match(page, /📖 用法/u)
})

test('Language Practice no longer inherits the old feed prompt or automatic Timeline', () => {
  const page = read('src/pages/SnacksPage.tsx')
  const app = read('src/App.tsx')
  assert.match(page, /module: 'language-practice'/u)
  assert.match(page, /loadLanguagePracticeSystemPrompt/u)
  assert.match(page, /buildHInputDecoderPrompt/u)
  assert.doesNotMatch(page, /module: 'snack-feed'/u)
  assert.doesNotMatch(page, /maybeInjectTimelineContext/u)
  assert.doesNotMatch(page, /DEFAULT_SYZYGY_REPLY_PROMPT/u)
  assert.doesNotMatch(page, /resolveSyzygyReplyPrompt/u)
  assert.doesNotMatch(page, /snackAiConfig\.systemPrompt/u)
  assert.doesNotMatch(page, /snackAiConfig\.syzygyReplySystemPrompt/u)
  assert.match(app, /const snackAiConfig = useMemo\(\(\) => \(\{[\s\S]*?temperature: activeSettings\.temperature/u)
  assert.doesNotMatch(app, /const snackAiConfig = useMemo\(\(\) => \(\{\s*\.\.\.feedAiConfigBase/su)
})

test('Language Practice owns its reasoning toggle and defaults it off', () => {
  const page = read('src/pages/SnacksPage.tsx')
  assert.match(page, /useState\(false\)[\s\S]*?reasoningEnabled|reasoningEnabled[\s\S]*?useState\(false\)/u)
  assert.match(page, /if \(reasoningEnabled\)/u)
  assert.doesNotMatch(page, /snackAiConfig\.reasoning/u)
})

test('Language Practice prompt uses mini Veyr plus shared user background', () => {
  const prompt = read('src/storage/languagePracticePrompt.ts')
  assert.match(prompt, /veyr_minimal_core/u)
  assert.match(prompt, /veyr_minimal_constraints/u)
  assert.match(prompt, /user_background/u)
  assert.match(prompt, /\[LANGUAGE PRACTICE\]/u)
  assert.match(prompt, /First respond naturally/u)
  assert.match(prompt, /slightly fuller, natural version/u)
  assert.match(prompt, /only one small next step/u)
})

test('Language Practice gets a smaller Hybrid Memory budget than ordinary Chat', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /shouldInjectLanguagePracticeMemory/u)
  assert.match(chat, /LANGUAGE_PRACTICE_MEMORY_CONFIRMED_LIMIT = 4/u)
  assert.match(chat, /LANGUAGE_PRACTICE_MEMORY_PENDING_LIMIT = 2/u)
  assert.match(chat, /LANGUAGE_PRACTICE_MEMORY_FALLBACK_CONFIRMED_LIMIT = 2/u)
  assert.match(chat, /LANGUAGE_PRACTICE_MEMORY_FALLBACK_PENDING_LIMIT = 1/u)
  assert.match(chat, /MEMORY_CONFIRMED_INJECT_LIMIT = 10/u)
  assert.match(chat, /MEMORY_PENDING_INJECT_LIMIT = 4/u)
})

test('visible entry points call Snacks storage Language Practice', () => {
  assert.match(read('src/pages/HomePage.tsx'), /label: "语言练习", route: "\/snacks"/u)
  assert.match(read('src/pages/ChatPage.tsx'), /语言练习/u)
  assert.match(read('src/game/GameModeShell.tsx'), /title: "语言练习"/u)
  assert.match(read('src/game/ui/GameMenuOverlay.tsx'), /title: '语言练习'/u)
})

test('Language Practice verification is explicit, bounded, and off by default', () => {
  const page = read('src/pages/SnacksPage.tsx')
  assert.match(page, /verificationEnabled[\s\S]*?useState\(false\)|useState\(false\)[\s\S]*?verificationEnabled/u)
  assert.match(page, /查证 \{verificationEnabled \? '开' : '关'\}/u)
  assert.match(page, /verificationEnabled[\s\S]*?requestVerifiedPracticeAnswer/u)
  assert.match(page, /createSearchRouterTool/u)
  assert.match(page, /parseSearchRouterArguments/u)
  assert.match(page, /selectSearchSourceTools/u)
  assert.match(page, /listMcpTools\(auth\)/u)
  assert.match(page, /sourceResult\.toolCalls[\s\S]*?slice\(0, 2\)/u)
  assert.match(page, /callMcpTool\(auth, call\.function\.name, call\.function\.arguments\)/u)
})

test('Language Practice plain replies do not discover MCP tools', () => {
  const page = read('src/pages/SnacksPage.tsx')
  assert.match(page, /const result = verificationEnabled[\s\S]*?requestVerifiedPracticeAnswer\(messagesPayload\)[\s\S]*?: await requestOpenRouter\(messagesPayload\)/u)
  const plainRequestStart = page.indexOf('const requestOpenRouter =')
  const verifiedStart = page.indexOf('const requestVerifiedPracticeAnswer =')
  assert.ok(plainRequestStart >= 0 && verifiedStart > plainRequestStart)
  const plainRequest = page.slice(plainRequestStart, verifiedStart)
  assert.doesNotMatch(plainRequest, /listMcpTools/u)
  assert.doesNotMatch(plainRequest, /callMcpTool/u)
})

test('Language Practice manual verification uses Router then one source-tool round then final synthesis', () => {
  const page = read('src/pages/SnacksPage.tsx')
  assert.match(page, /requestOpenRouter\(routedMessages, \[routerTool\]\)/u)
  assert.match(page, /selectSearchSourceTools\(listedTools, routed\.source\)/u)
  assert.match(page, /requestOpenRouter\([\s\S]*?sourceTools\)/u)
  assert.match(page, /Now answer the language exercise using only the retrieved evidence actually present above/u)
  assert.match(page, /const final = await requestOpenRouter\(finalMessages\)/u)
})
