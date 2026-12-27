import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('inline UI directives are extracted into message meta and kept out of stored content', () => {
  const app = read('src/App.tsx')
  const parser = read('src/lib/inlineUiDirectives.ts')
  const types = read('src/types.ts')

  assert.match(types, /inlineDirectives\?: ChatInlineDirective\[\]/u)
  assert.match(parser, /<veyr:feeling>/u)
  assert.match(parser, /<veyr:speak>/u)
  assert.match(parser, /<veyr:sticker/u)
  assert.match(parser, /<veyr:diary/u)
  assert.match(parser, /<veyr:timeline/u)
  assert.match(app, /parseAssistantInlineDirectives\(assistantContent\)/u)
  assert.match(app, /assistantContent = parsedInline\.visibleText/u)
  assert.match(app, /meta\.inlineDirectives = inlineDirectives/u)
})


test('sticker prompt actively prefers ordinary expressive use without forcing every reply', () => {
  // Read the literal source: Node's direct TS loader does not resolve the bundler's extensionless imports.
  const parser = read('src/lib/inlineUiDirectives.ts').replace(/\\'/gu, "'")
  assert.match(parser, /Local stickers are an ordinary part of Veyr's expression/u)
  assert.match(parser, /When a sticker fits even lightly, prefer using <veyr:sticker/u)
  assert.match(parser, /without waiting for Mimi to ask/u)
  assert.match(parser, /one well-matched sticker is usually enough/u)
  assert.match(parser, /a reply may also use none when no sticker fits/u)
})

test('inline UI parser ignores Markdown fenced code', () => {
  const parser = read('src/lib/inlineUiDirectives.ts')
  assert.match(parser, /fencePattern/u)
  assert.match(parser, /Directives belong in ordinary reply text outside Markdown code fences/u)
})

test('chat renders feeling, on-demand speak, and local stickers without a model tool round', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /message-inline-feeling/u)
  assert.match(page, /message-inline-speak/u)
  assert.match(page, /message-inline-sticker/u)
  assert.match(page, /handleTtsClick/u)
  assert.doesNotMatch(page, /callMcpTool\([^\n]*inline/u)
})

test('ordinary Chat excludes the real generate_tts MCP tool because speak uses click-to-generate TTS', () => {
  const app = read('src/App.tsx')
  assert.match(app, /GENERIC_CHAT_EXCLUDED_TOOL_NAMES[\s\S]*?'generate_tts'/u)
  assert.match(app, /Do not spend tool-schema tokens or a model tool round/u)
  const life = read('supabase/functions/hamster-life-mcp/index.ts')
  assert.match(life, /server\.registerTool\('generate_tts'/u)
})


test('diary and timeline inline actions execute after the reply and persist compact receipts', () => {
  const app = read('src/App.tsx')
  const sync = read('src/storage/supabaseSync.ts')
  const page = read('src/pages/ChatPage.tsx')
  assert.match(app, /executeInlineWriteActions/u)
  assert.match(app, /void executeInlineWriteActions\(assistantMessage\)/u)
  assert.match(app, /'add_diary_entry'/u)
  assert.match(app, /'add_timeline'/u)
  assert.match(sync, /export const updateRemoteMessageMeta/u)
  assert.match(page, /inlineActionReceipts/u)
  assert.match(page, /轻量写入回执/u)
})


test('network interruptions stay explicit and never trigger an automatic resend', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  assert.match(app, /networkFailure/u)
  assert.match(app, /本轮不会自动重发，避免重复计费/u)
  assert.doesNotMatch(app, /networkFailure[\s\S]{0,500}postChatRound\(/u)
  assert.match(page, /navigator\.onLine/u)
  assert.match(page, /addEventListener\('offline'/u)
  assert.match(page, /网络已断开/u)
})


test('streaming assistant output parses inline stickers instead of exposing raw key tags', () => {
  const chat = read('src/pages/ChatPage.tsx')
  const stickers = read('src/lib/veyrStickers.ts')
  assert.match(chat, /message\.pending\s*\?\s*parseAssistantInlineDirectives\(message\.content\)/u)
  assert.match(chat, /displayContent = liveParsed\?\.visibleText \?\? message\.content/u)
  assert.match(stickers, /normalized\.includes\(alias\) \|\| alias\.includes\(normalized\)/u)
})
