import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8')

test('full API Veyr always has only the lightweight diary write tool, while the rest remains intent-gated',()=>{
  assert.match(app,/ALWAYS_ON_DIARY_WRITE_TOOL_NAME = 'add_diary_entry'/u)
  assert.match(app,/alwaysOnNames\.add\(ALWAYS_ON_DIARY_WRITE_TOOL_NAME\)/u)
  assert.doesNotMatch(app,/ALWAYS_ON_DIARY.*read_diary/u)
})
