import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const chat = readFileSync(new URL('../src/pages/ChatPage.tsx', import.meta.url), 'utf8')

test('daily chat displays provider reasoning summaries without prompting the model to reveal chain of thought', () => {
  assert.match(app, /reasoning_details/u)
  assert.match(app, /record\.summary/u)
  assert.match(app, /record\.text/u)
  assert.doesNotMatch(app, /show your reasoning|chain of thought|write your reasoning/iu)
  assert.match(chat, /ReasoningPanel/u)
})
