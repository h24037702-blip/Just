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

test('manual daily and archive toggles expose stable routers while real schemas stay deferred', () => {
  assert.match(app, /const eligibleTools = scopeLibraryToolsToFiles\([\s\S]*?listedTools\.filter/)
  assert.match(app, /turnInjectionOptions\.dailyToolsEnabled[\s\S]*?DAILY_TOOL_ROUTER_NAME/u)
  assert.match(app, /turnInjectionOptions\.archiveToolsEnabled[\s\S]*?ARCHIVE_TOOL_ROUTER_NAME/u)
  assert.match(app, /selectedTools\.set\(DAILY_TOOL_ROUTER_NAME, dailyToolRouter\)/u)
  assert.match(app, /selectedTools\.set\(ARCHIVE_TOOL_ROUTER_NAME, archiveToolRouter\)/u)
  assert.doesNotMatch(app, /selectToolsByNames\(eligibleTools, selectDailyToolNamesForText\(content\)\)/u)
  assert.doesNotMatch(app, /selectToolsByNames\(eligibleTools, selectArchiveToolNamesForText\(content\)\)/u)
  assert.match(app, /mcpTools = Array\.from\(selectedTools\.values\(\)\)/)
  assert.doesNotMatch(app, /mcpTools = eligibleTools/)
})

test('archive recall adds a system instruction to retrieve before answering', () => {
  assert.match(app, /Use the chat archive tools before answering/)
  assert.match(app, /Prefer exact retrieved wording\/context over guessing/)
})
