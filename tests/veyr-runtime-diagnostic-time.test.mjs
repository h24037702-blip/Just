import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const page = readFileSync(new URL('../src/pages/ImprovementRoomPage.tsx', import.meta.url), 'utf8')

test('runtime diagnostics render stored UTC timestamps in local time', () => {
  assert.match(page, /formatLocalTimestamp\(mcp\.at\)/)
  assert.match(page, /formatLocalTimestamp\(chat\.at\)/)
  assert.match(page, /formatLocalTimestamp\(fuse\.at\)/)
})
