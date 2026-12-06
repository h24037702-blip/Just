import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const app = read('src/App.tsx')
const inline = read('src/lib/inlineUiDirectives.ts')
const excludedStart = app.indexOf('const GENERIC_CHAT_EXCLUDED_TOOL_NAMES')
const excludedEnd = app.indexOf('])', excludedStart)
const excluded = app.slice(excludedStart, excludedEnd + 2)

test('ordinary Chat keeps diary authorship without carrying add_diary_entry as a model tool', () => {
  assert.doesNotMatch(app, /ALWAYS_ON_DIARY_WRITE_TOOL_NAME/u)
  assert.match(excluded, /'add_diary_entry'/u)
  assert.match(inline, /<veyr:diary/u)
  assert.match(inline, /Diary\/timeline directives are executed after the reply by the app/u)
  assert.match(app, /callMcpTool\([\s\S]*?'add_diary_entry'/u)
  assert.match(app, /activity_type: 'daily_note'/u)
  assert.match(app, /visibility: 'private'/u)
})

test('ordinary Chat also moves add_timeline to the inline write path while keeping read/update tools intact', () => {
  assert.match(excluded, /'add_timeline'/u)
  assert.match(inline, /<veyr:timeline date="YYYY-MM-DD">/u)
  assert.match(app, /callMcpTool\([\s\S]*?'add_timeline'/u)
  assert.doesNotMatch(excluded, /'update_timeline'/u)
})
