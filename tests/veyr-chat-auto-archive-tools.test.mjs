import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')

test('explicit cross-thread recall phrases auto-enable only archive tools', () => {
  assert.match(app, /requestsChatArchiveRecall/)
  assert.match(app, /查\(\?:一下\)\?以前/)
  assert.match(app, /archiveRecallRequested/)
  assert.match(app, /CHAT_ARCHIVE_TOOL_NAMES\.has\(tool\.function\.name\)/)
})

test('manual tools toggle exposes eligible action tools while unified search stays separate', () => {
  assert.match(app, /const eligibleTools = listedTools\.filter/)
  assert.match(app, /tool\.function\.name !== IMAGE_GENERATION_TOOL_NAME \|\| imageToolEnabled/)
  assert.match(app, /if \(injectionOptions\?\.toolsEnabled\)/)
  assert.match(app, /if \(!SEARCH_TOOL_NAMES\.has\(tool\.function\.name\)\)/)
  assert.match(app, /mcpTools = Array\.from\(selectedTools\.values\(\)\)/)
  assert.doesNotMatch(app, /mcpTools = eligibleTools/)
})

test('archive recall adds a system instruction to retrieve before answering', () => {
  assert.match(app, /Use the chat archive tools before answering/)
  assert.match(app, /Prefer exact retrieved wording\/context over guessing/)
})
