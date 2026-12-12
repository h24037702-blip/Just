import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')

test('explicit cross-thread recall phrases auto-enable only archive tools', () => {
  assert.match(app, /requestsChatArchiveRecall/)
  assert.match(app, /查\(\?:一下\)\?以前/)
  assert.match(app, /archiveRecallRequested/)
  assert.match(app, /selectToolsByNames\(eligibleTools, CHAT_ARCHIVE_TOOL_NAMES\)/)
})

test('manual daily and archive toggles expose only their static allowlists while unified search stays separate', () => {
  assert.match(app, /const eligibleTools = scopeLibraryToolsToFiles\([\s\S]*?listedTools\.filter/)
  assert.match(app, /tool\.function\.name !== IMAGE_GENERATION_TOOL_NAME \|\| imageToolEnabled/)
  assert.match(app, /turnInjectionOptions\.dailyToolsEnabled/)
  assert.match(app, /turnInjectionOptions\.archiveToolsEnabled/)
  assert.match(app, /selectToolsByNames\(eligibleTools, selectDailyToolNamesForText\(content\)\)/)
  assert.match(app, /selectToolsByNames\(eligibleTools, selectArchiveToolNamesForText\(content\)\)/)
  assert.match(app, /mcpTools = Array\.from\(selectedTools\.values\(\)\)/)
  assert.doesNotMatch(app, /mcpTools = eligibleTools/)
})

test('archive recall adds a system instruction to retrieve before answering', () => {
  assert.match(app, /Use the chat archive tools before answering/)
  assert.match(app, /Prefer exact retrieved wording\/context over guessing/)
})
