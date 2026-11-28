import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('retired legacy surfaces no longer load into the main App runtime', () => {
  const app = read('src/App.tsx')
  for (const page of ['SnacksPage', 'SyzygyFeedPage', 'ForumPage', 'ForumNewThreadPage', 'ForumThreadPage', 'ForumSettingsPage', 'TravelPage', 'TravelTripPage']) {
    assert.doesNotMatch(app, new RegExp(`import .*\\b${page}\\b`, 'u'))
  }
  assert.match(app, /path="\/forum\/\*" element=\{<Navigate to="\/" replace \/>\}/u)
  assert.match(app, /path="\/snacks" element=\{<Navigate to="\/" replace \/>\}/u)
  assert.match(app, /path="\/syzygy" element=\{<Navigate to="\/" replace \/>\}/u)
  assert.match(app, /path="\/travel\/\*" element=\{<Navigate to="\/" replace \/>\}/u)
})

test('game mode no longer imports or renders Snacks or Syzygy surfaces', () => {
  const shell = read('src/game/GameModeShell.tsx')
  const menu = read('src/game/ui/GameMenuOverlay.tsx')
  assert.doesNotMatch(shell, /SnacksPage|SyzygyFeedPage|snackAiConfig|syzygyAiConfig/u)
  assert.doesNotMatch(menu, /'snacks'|'syzygy'|留言板|观察日志/u)
  assert.match(menu, /'checkin' \| 'export'/u)
  assert.match(menu, /id: 'checkin'/u)
  assert.match(menu, /id: 'export'/u)
})

test('Chat actions do not expose retired social surfaces', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.doesNotMatch(page, /navigate\('\/snacks'\)/u)
  assert.doesNotMatch(page, /navigate\('\/syzygy'\)/u)
  assert.doesNotMatch(page, />\s*留言板\s*</u)
  assert.doesNotMatch(page, />\s*Veyr 观察日志\s*</u)
})

test('retirement preserves legacy source files for historical recovery', () => {
  for (const path of [
    'src/pages/SnacksPage.tsx',
    'src/pages/SyzygyFeedPage.tsx',
    'src/pages/ForumPage.tsx',
    'src/pages/TravelPage.tsx',
  ]) {
    assert.equal(existsSync(new URL(`../${path}`, import.meta.url)), true, path)
  }
})

test('legacy surface retirement adds no destructive database migration', () => {
  const plan = read('docs/VEYR_OPEN_BUGS_20261128.md')
  assert.match(plan, /APP-01[\s\S]*RESOLVED 2026-11-29/u)
  assert.match(plan, /source files and historical database data are deliberately retained/u)
  assert.match(plan, /APP-02 Letters dependency audit still pending/u)
})
