import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const sync = readFileSync(new URL('../src/storage/supabaseSync.ts', import.meta.url), 'utf8')

test('app startup/session activation no longer fetches all chat bodies for every thread', () => {
  assert.doesNotMatch(app, /fetchRemoteMessages\(user\.id\)/)
  assert.match(app, /fetchRemoteMessageCounts\(\)/)
  assert.match(app, /fetchRemoteMessagesPage\(user\.id, sessionId, \{ limit: 100 \}\)/)
})

test('branch-aware sessions load parent-chain segments instead of timestamp-mixing siblings', () => {
  assert.match(app, /session\?\.currentMessageId\s*\?\s*await fetchRemoteBranchSegment/)
  assert.match(sync, /veyr_chat_branch_segment/)
})

test('older chat loading is explicitly bounded', () => {
  assert.match(sync, /Math\.min\(Math\.max\(options\?\.limit \?\? 100, 1\), 200\)/)
  assert.match(app, /fetchRemoteBranchSegment\(sessionId, oldest\.parentMessageId, 100\)/)
})


test('empty remote session results cannot overwrite a non-empty browser snapshot', () => {
  assert.match(app, /nextSessions\.length === 0 && sessionsRef\.current\.length > 0/)
  assert.match(app, /localSessionsBeforeRemote = sessionsRef\.current/)
  assert.match(app, /nextSessions\.length === 0 && localSessionsBeforeRemote\.length > 0/)
  assert.match(app, /applySnapshot\(localSessionsBeforeRemote, localMessagesBeforeRemote\)/)
})
