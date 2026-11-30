import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')

test('ChatRoute refreshes remote messages only when the active session id changes', () => {
  assert.match(app, /if \(activeSession\?\.id\)/u)
  assert.match(app, /\[activeSession\?\.id, onActiveSessionChange\]/u)
  assert.doesNotMatch(app, /\[activeSession, onActiveSessionChange\]/u)
})
