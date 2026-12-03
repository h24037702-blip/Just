import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (path) => fs.readFileSync(path, 'utf8')
const escapeRegExp = (value) => value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')

test('every Home icon route points to a real App route', () => {
  const home = read('src/pages/HomePage.tsx')
  const app = read('src/App.tsx')
  const entries = [...home.matchAll(/id:\s*"([^"]+)"[^\n]*route:\s*"([^"]+)"/gu)]
    .map((match) => ({ id: match[1], route: match[2] }))
  assert.ok(entries.length >= 20, 'home icon parser should see the current icon catalog')
  for (const entry of entries) {
    assert.match(
      app,
      new RegExp('path="' + escapeRegExp(entry.route) + '"', 'u'),
      'Home icon ' + entry.id + ' points to missing route ' + entry.route,
    )
  }
})

test('every default Home icon id exists in the Home catalog', () => {
  const home = read('src/pages/HomePage.tsx')
  const layout = read('src/storage/homeLayout.ts')
  const start = layout.indexOf('export const createDefaultHomePageLayouts')
  const end = layout.indexOf('const DEFAULT_PAGE_LAYOUTS')
  assert.ok(start >= 0 && end > start)
  const defaults = layout.slice(start, end)
  const ids = [...defaults.matchAll(/iconOrder:\s*\[([^\]]+)\]/gu)]
    .flatMap((match) => [...match[1].matchAll(/'([^']+)'/gu)].map((item) => item[1]))
  assert.ok(ids.length >= 15)
  for (const id of ids) {
    assert.match(home, new RegExp('id:\\s*"' + escapeRegExp(id) + '"', 'u'), 'Default Home id missing from catalog: ' + id)
  }
})

test('every Veyr migration is explicitly approved by the fail-closed remote release', () => {
  const release = read('scripts/veyr-remote-release.sh')
  const migrations = fs.readdirSync('supabase/migrations')
    .filter((name) => /^20\d{12}_veyr_.*\.sql$/u.test(name))
    .sort()
  assert.ok(migrations.length > 50)
  for (const migration of migrations) {
    assert.match(release, new RegExp(escapeRegExp(migration), 'u'), 'Veyr migration absent from release allowlist: ' + migration)
  }
})

test('hamster-mcp registered tools exactly match the committed snapshot', () => {
  const server = read('supabase/functions/hamster-mcp/index.ts')
  const snapshot = JSON.parse(read('tests/fixtures/mcp-tools.snapshot.json'))
  const actual = [...server.matchAll(/server\.registerTool\('([^']+)'/gu)].map((match) => match[1]).sort()
  const expected = [...(snapshot['hamster-mcp'] ?? [])].sort()
  assert.deepEqual(actual, expected)
})

test('critical Veyr state surfaces have both persistence and runtime consumers', () => {
  const app = read('src/App.tsx')
  const affect = read('src/lib/affectEngine.ts')
  const self = read('src/storage/veyrSelfProfile.ts')
  const adult = read('src/pages/AdultPlaygroundPage.tsx')
  const novel = read('src/pages/NovelPage.tsx')

  assert.match(app, /assistantAffectDiagnostic = parsedAffect\.diagnostic/u)
  assert.match(affect, /inferVeyrAffectEventFromReply/u)
  assert.doesNotMatch(app, /buildVeyrSelfContext|shouldUseIntimateContext/u)
  assert.match(self, /shouldUseIntimateContext/u)
  assert.match(adult, /ADULT_PLAY_PREFERENCE_CATEGORIES/u)
  assert.match(adult, /appendAdultPlayEvent/u)
  assert.match(adult, /saveAdultPlaySession/u)
  assert.match(novel, /effectiveExplicitProviderId/u)
  assert.match(novel, /setExplicitSuggestions\(parseNovelExplicitSuggestions\(raw\)\)/u)
})
