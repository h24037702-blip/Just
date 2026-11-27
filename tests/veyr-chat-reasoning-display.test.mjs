import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const chat = readFileSync(new URL('../src/pages/ChatPage.tsx', import.meta.url), 'utf8')

test('daily chat displays provider reasoning summaries returned by the provider', () => {
  assert.match(app, /reasoning_details/u)
  assert.match(app, /record\.summary/u)
  assert.match(app, /record\.text/u)
  assert.match(chat, /ReasoningPanel/u)
})
