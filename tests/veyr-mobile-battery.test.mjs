import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8')

test('mobile battery saver keeps chat realtime visible but sleeps it in background', () => {
  const app = read('src/App.tsx')
  assert.match(app, /scheduleRemoteRefresh/u)
  assert.match(app, /document\.visibilityState !== 'visible'/u)
  assert.match(app, /disconnectRealtime/u)
  assert.match(app, /window\.setTimeout\(\(\) => \{[\s\S]*?refreshRemoteSessions\(\)[\s\S]*?\}, 400\)/u)
  assert.doesNotMatch(app, /table: 'messages',[\s\S]{0,260}\(\) => \{\s*void refreshRemoteSessions\(\)/u)
})

test('clocks preserve minute display without per-second wakeups', () => {
  const game = read('src/game/ui/GameTopBar.tsx')
  const home = read('src/pages/HomePage.tsx')
  assert.match(game, /untilNextMinute/u)
  assert.match(game, /visibilitychange/u)
  assert.doesNotMatch(game, /setInterval\(\(\) => setTime\(new Date\(\)\), 1000\)/u)
  assert.match(home, /untilNextMinute/u)
  assert.match(home, /visibilitychange/u)
  assert.doesNotMatch(home, /setInterval\(refresh, 60_000\)/u)
})

test('secondary polling sleeps while the app is hidden and XHS wakes at state transitions', () => {
  const consolePage = read('src/pages/VeyrConsolePage.tsx')
  const externalMcp = read('src/components/ExternalMcpSettingsPanel.tsx')
  assert.match(consolePage, /document\.visibilityState !== 'visible'/u)
  assert.match(consolePage, /stopPolling/u)
  assert.match(externalMcp, /nextTransition/u)
  assert.match(externalMcp, /xhsStatus\.armedUntil/u)
  assert.match(externalMcp, /xhsStatus\.blockedUntil/u)
  assert.doesNotMatch(externalMcp, /setInterval\(refresh, 15_000\)/u)
})

test('Lounge fallback timers pause while the page is hidden', () => {
  const lounge = read('src/hooks/useLoungeReplyStatus.ts')
  assert.match(lounge, /startRefetch/u)
  assert.match(lounge, /stopRefetch/u)
  assert.match(lounge, /document\.visibilityState !== 'visible'/u)
  assert.match(lounge, /startTimer/u)
})
