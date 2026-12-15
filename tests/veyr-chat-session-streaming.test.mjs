import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('chat streaming state is isolated by session', () => {
  const app = read('src/App.tsx')
  assert.match(app, /streamingSessionIds/u)
  assert.match(app, /streamingControllersRef = useRef<Map<string, AbortController>>/u)
  assert.match(app, /streamingControllersRef\.current\.get\(sessionId\)\?\.abort\(\)/u)
  assert.match(app, /streamingControllersRef\.current\.set\(sessionId, controller\)/u)
  assert.match(app, /setSessionStreaming\(sessionId, true\)/u)
  assert.match(app, /isStreaming=\{streamingSessionIds\.has\(activeSession\.id\)\}/u)
  assert.match(app, /onStopStreaming=\{\(\) => onStopStreaming\(activeSession\.id\)\}/u)
  assert.doesNotMatch(app, /streamingControllerRef\.current\?\.abort\(\)/u)
})
