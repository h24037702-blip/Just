import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('pure Novel generation is explicitly isolated from chitchat Memory', () => {
  const page = read('src/pages/NovelPage.tsx')
  const contract = read('supabase/functions/openrouter-chat/context-contract.ts')
  assert.match(page, /const body: Record<string, unknown> = \{ model, module, messages, stream: false \}/u)
  assert.match(page, /module: 'novel' \| 'novel-assist' = 'novel'/u)
  assert.match(page, /invokeNovelRequest\(model, module, \[\{ role: 'user', content: prompt \}\]\)/u)
  assert.match(contract, /return !payload\.module \|\| payload\.module === 'chitchat'/u)
  assert.doesNotMatch(contract, /payload\.module === 'novel'/u)
})

test('Writing Assist stores memory inside the current book model_config only', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /writing_assist: next/u)
  assert.match(page, /\.\.\.\(book\.modelConfig \?\? \{\}\)/u)
  assert.match(page, /book\.title === GLOBAL_CONFIG_TITLE/u)
  assert.doesNotMatch(page, /globalConfigBook[\s\S]{0,2000}writing_assist/u)
})

test('Writing Assist memory keeps locked terms, preferences with reasons, and corrections', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /lockedTerms: string\[\]/u)
  assert.match(page, /type NovelWritingPreference/u)
  assert.match(page, /reason: string/u)
  assert.match(page, /type NovelWritingCorrection/u)
  assert.match(page, /saveLockedTerm/u)
  assert.match(page, /saveWritingPreference/u)
  assert.match(page, /saveWritingCorrection/u)
  assert.match(page, /removeLockedTerm/u)
})

test('Writing Assist demands three genuinely different A B C options and exact locked terms', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /必须给出 A\/B\/C 三个真正不同的方向/u)
  assert.match(page, /任何【锁定词】必须逐字保留/u)
  assert.match(page, /"label":"A"/u)
  assert.match(page, /"label":"B"/u)
  assert.match(page, /"label":"C"/u)
  assert.match(page, /options\.length !== 3/u)
})

test('Writing Assist reuses the shared H Input Decoder', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /buildHInputDecoderPrompt\(question\)/u)
  assert.match(page, /decoderPrompt/u)
})

test('changing a book writing model preserves extra model_config fields such as writing_assist', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /const nextModelConfig = \{[\s\S]*?\.\.\.\(book\.modelConfig \?\? \{\}\)[\s\S]*?\.\.\.activeBookConfig[\s\S]*?writing_model/u)
})

test('Writing Assist is a separate panel and never auto-edits chapter content', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /<details className='novel-writing-assist'>/u)
  assert.match(page, /读取当前选中/u)
  assert.match(page, /用这个继续改/u)
  const assistStart = page.indexOf("const onGenerateWritingAssist")
  const continueStart = page.indexOf("const onContinue", assistStart)
  const assistCode = page.slice(assistStart, continueStart)
  assert.doesNotMatch(assistCode, /updateNovelChapter/u)
})

test('Writing Assist evidence lookup is explicit and bounded', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /assistVerificationEnabled[\s\S]*?useState\(false\)|useState\(false\)[\s\S]*?assistVerificationEnabled/u)
  assert.match(page, /查证 \{assistVerificationEnabled \? '开' : '关'\}/u)
  assert.match(page, /assistVerificationEnabled[\s\S]*?requestVerifiedNovelAssist\(model, prompt\)/u)
  assert.match(page, /createSearchRouterTool\(\)/u)
  assert.match(page, /parseSearchRouterArguments/u)
  assert.match(page, /selectSearchSourceTools\(listedTools, routed\.source\)/u)
  assert.match(page, /sourceResult\.toolCalls[\s\S]*?slice\(0, 2\)/u)
  assert.match(page, /callMcpTool\(auth, call\.function\.name, call\.function\.arguments\)/u)
})

test('pure Novel generation never exposes search tools', () => {
  const page = read('src/pages/NovelPage.tsx')
  const invokeStart = page.indexOf('const invokeModel =')
  const aiGenerateStart = page.indexOf('const requestVerifiedNovelAssist =')
  assert.ok(invokeStart >= 0 && aiGenerateStart > invokeStart)
  const pureWrapper = page.slice(invokeStart, aiGenerateStart)
  assert.doesNotMatch(pureWrapper, /listMcpTools/u)
  assert.doesNotMatch(pureWrapper, /callMcpTool/u)
  assert.doesNotMatch(pureWrapper, /createSearchRouterTool/u)
})

test('verified Writing Assist performs Router, one source round, then JSON synthesis', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /invokeNovelRequest\(model, 'novel-assist', routedMessages, \[routerTool\]\)/u)
  assert.match(page, /Use at least one available source tool/u)
  assert.match(page, /Return the exact JSON schema requested in the original user prompt/u)
  assert.match(page, /invokeNovelRequest\(model, 'novel-assist', finalMessages\)/u)
})
