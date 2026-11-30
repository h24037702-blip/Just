import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('retired and low-frequency legacy pages stay out of the main app eager bundle', () => {
  const app = read('src/App.tsx')
  for (const page of [
    'SnacksPage',
    'SyzygyFeedPage',
    'AgentFeedPage',
    'ForumPage',
    'ForumNewThreadPage',
    'ForumThreadPage',
    'ForumSettingsPage',
    'LettersPage',
    'LoungePage',
    'LoungeRoomPage',
  ]) {
    assert.doesNotMatch(app, new RegExp(`import ${page} from`, 'u'), `${page} must not be eagerly imported`)
    assert.match(app, new RegExp(`const ${page} = lazy\\(\\(\\) => import`, 'u'), `${page} should be lazy-loaded`)
  }
})

test('legacy routes remain readable without restoring them to the default home', () => {
  const app = read('src/App.tsx')
  const home = read('src/storage/homeLayout.ts')
  for (const route of ['/forum', '/letters', '/snacks', '/syzygy']) {
    assert.match(app, new RegExp(`path=["']${route.replace('/', '\\/')}`, 'u'))
  }
  assert.match(app, /path="\/travel\/\*" element=\{<Navigate to="\/" replace \/>\}/u)
  assert.doesNotMatch(app, /TravelPage|TravelTripPage/u)
  const defaults = home.slice(home.indexOf('export const createDefaultHomePageLayouts'), home.indexOf('const DEFAULT_PAGE_LAYOUTS'))
  for (const retired of ['forum', 'letters', 'lounge', 'hamster-wallet', 'syzygy-feed', 'snacks', 'travel']) {
    assert.doesNotMatch(defaults, new RegExp(`['"]${retired}['"]`, 'u'))
  }
})

test('GameMode legacy panels load only when opened', () => {
  const game = read('src/game/GameModeShell.tsx')
  assert.doesNotMatch(game, /import SnacksPage from/u)
  assert.doesNotMatch(game, /import SyzygyFeedPage from/u)
  assert.match(game, /const SnacksPage = lazy\(\(\) => import\("\.\.\/pages\/SnacksPage"\)\)/u)
  assert.match(game, /const SyzygyFeedPage = lazy\(\(\) => import\("\.\.\/pages\/SyzygyFeedPage"\)\)/u)
  assert.match(game, /<Suspense fallback=/u)
})

test('Letters stays inert at app boot and historical data is not deleted', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const hasUnreadLetters = false/u)
  assert.doesNotMatch(app, /from\(['"]letters['"]\)/u)
  const branchDiffGuard = read('docs/VEYR_OPEN_BUGS_20261128.md')
  assert.match(branchDiffGuard, /preserve database tables\/migrations until confidence is high/u)
})
