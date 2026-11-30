import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('chat route revisits preserve cached messages while remote sessions refresh', () => {
  const app = read('src/App.tsx')
  assert.match(app, /cachedMessagesForLiveSessions/u)
  assert.match(app, /liveSessionIds\.has\(message\.sessionId\)/u)
  assert.doesNotMatch(app, /applySnapshot\(nextSessions, pendingLocalMessages\)/u)
})

test('load older recovers even when the in-memory session window is temporarily empty', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const oldest = existing\[0\] \?\? null/u)
  assert.match(app, /: session\?\.currentMessageId[\s\S]*fetchRemoteBranchSegment\(sessionId, session\.currentMessageId, 100\)/u)
  assert.doesNotMatch(app, /if \(!oldest\) \{\s*return\s*\}/u)
})

test('long chat rows do not use estimated content-visibility heights', () => {
  const css = read('src/pages/ChatPage.css')
  assert.doesNotMatch(css, /content-visibility:\s*auto/u)
  assert.doesNotMatch(css, /contain-intrinsic-size:/u)
})
