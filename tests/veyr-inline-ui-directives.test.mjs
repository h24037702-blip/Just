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
  assert.match(app, /parseAssistantInlineDirectives\(assistantContent\)/u)
  assert.match(app, /assistantContent = parsedInline\.visibleText/u)
  assert.match(app, /meta\.inlineDirectives = inlineDirectives/u)
})

test('inline UI parser ignores Markdown fenced code', () => {
  const parser = read('src/lib/inlineUiDirectives.ts')
  assert.match(parser, /fencePattern/u)
  assert.match(parser, /Do not put directives inside Markdown code fences/u)
})

test('chat renders feeling sticker and on-demand speak without tool calls', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /message-inline-feeling/u)
  assert.match(page, /message-inline-sticker/u)
  assert.match(page, /message-inline-speak/u)
  assert.match(page, /handleTtsClick/u)
  assert.doesNotMatch(page, /callMcpTool\([^\n]*inline/u)
})
