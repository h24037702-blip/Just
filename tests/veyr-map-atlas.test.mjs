import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Map Lab is a real lazy route and home surface', () => {
  const app = read('src/App.tsx')
  const home = read('src/pages/HomePage.tsx')
  const layout = read('src/storage/homeLayout.ts')
  assert.match(app, /const MapLabPage = lazy\(\(\) => import\('\.\/pages\/MapLabPage'\)\)/u)
  assert.match(app, /path="\/maps"/u)
  assert.match(home, /id: "maps".*label: "地图工作台".*route: "\/maps"/u)
  assert.match(layout, /'novels', 'maps', 'council'/u)
})

test('Fantasy map data stays local and accepts Azgaar Minimal or Full JSON', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  assert.match(atlas, /DB_NAME = 'veyr-map-atlas'/u)
  assert.match(atlas, /indexedDB\.open/u)
  assert.match(atlas, /pack\.burgs/u)
  assert.match(atlas, /pack\.states/u)
  assert.match(atlas, /climateReady/u)
  assert.match(atlas, /Minimal JSON/u)
  assert.match(atlas, /Full JSON/u)
  assert.doesNotMatch(atlas, /supabase/u)
})

test('Normal chat exposes one local map tool without replacing the chat system prompt', () => {
  const app = read('src/App.tsx')
  const atlas = read('src/lib/mapAtlas.ts')
  assert.match(app, /shouldExposeMapAtlasTool\(content\)/u)
  assert.match(app, /createMapAtlasTool\(\)/u)
  assert.match(app, /callMapAtlasTool\(effectiveArgumentsText, sessionId\)/u)
  assert.match(atlas, /MAP_ATLAS_TOOL_NAME = 'read_fantasy_map'/u)
  assert.match(atlas, /maxItems: 8/u)
  assert.doesNotMatch(atlas, /systemPrompt/u)
})

test('Map climate scopes can read world, state, continent feature and burg neighborhood', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  assert.match(atlas, /cell\.state/u)
  assert.match(atlas, /cell\.f/u)
  assert.match(atlas, /cell\.burg/u)
  assert.match(atlas, /row\.subtype === 'continent'/u)
  assert.match(atlas, /gridById\.get\(String\(cell\.g\)\)/u)
  assert.match(atlas, /wettestDirection/u)
  assert.match(atlas, /driestDirection/u)
  assert.match(atlas, /spatialPattern/u)
  assert.match(atlas, /scopeSummary/u)
  assert.match(atlas, /'analyze'/u)
  assert.match(atlas, /'rank'/u)
  assert.match(atlas, /compareMapAtlasBurgs/u)
  assert.match(atlas, /majorBurgs/u)
  assert.match(atlas, /millimetres|mm|precipitation/u)
})

test('Replacing a map preserves aliases and entity lore by stable type plus id', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  assert.match(atlas, /buildAliasesAfterReplace/u)
  assert.match(atlas, /entityKey\(type, id\)/u)
  assert.match(atlas, /scope: 'world' \| 'session'/u)
  assert.match(atlas, /replaceWorldId/u)
  assert.match(atlas, /worldLore/u)
  assert.match(atlas, /storyState/u)
})
