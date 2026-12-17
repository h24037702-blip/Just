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
  assert.match(app, /shouldExposeMapAtlasTool\(content, sessionId\)/u)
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


test('Map Lab exposes chat binding plus world canon and per-session story state', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  const page = read('src/pages/MapLabPage.tsx')
  assert.match(atlas, /SESSION_WORLD_BINDINGS_KEY/u)
  assert.match(atlas, /bindMapWorldToSession/u)
  assert.match(atlas, /getMapWorldIdForSession/u)
  assert.match(page, /Chat 绑定/u)
  assert.match(page, /世界正典/u)
  assert.match(page, /当前剧情线/u)
  assert.match(page, /已记录的世界正典/u)
  assert.match(page, /这条剧情线已经记住的状态/u)
  assert.match(page, /getWorldRootEntityKey/u)
})

test('Normal Chat can write map lore only behind explicit current-turn intent gating', () => {
  const app = read('src/App.tsx')
  const atlas = read('src/lib/mapAtlas.ts')
  assert.match(app, /shouldExposeMapLoreWriteTool\(content, sessionId\)/u)
  assert.match(app, /createMapLoreWriteTool\(\)/u)
  assert.match(app, /callMapLoreWriteTool\(effectiveArgumentsText, sessionId\)/u)
  assert.match(atlas, /MAP_ATLAS_WRITE_TOOL_NAME = 'write_fantasy_map_lore'/u)
  assert.match(atlas, /不要把推测、备选方案或未确认内容写成正典/u)
  assert.match(atlas, /记到\|写进\|存到\|保存到/u)
  assert.match(atlas, /scope: \['world', 'session'\]|enum: \['world', 'session'\]/u)
  assert.match(atlas, /slice\(0, 8\)/u)
})

test('Session-bound map reads and lore writes stay on the current chat world', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  assert.match(atlas, /getMapWorldIdForSession\(sessionId\)/u)
  assert.match(atlas, /scopeId = scope === 'session' \? sessionId : ''/u)
  assert.match(atlas, /WORLD_ROOT_ENTITY_KEY/u)
  assert.match(atlas, /rootWorldLore/u)
  assert.match(atlas, /rootStoryState/u)
  assert.match(atlas, /worldLore/u)
  assert.match(atlas, /storyState/u)
})

test('Lore archive is indexed locally rather than uploaded to Supabase', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  assert.match(atlas, /loadMapLoreIndex/u)
  assert.match(atlas, /index\('worldId'\)/u)
  assert.doesNotMatch(atlas, /from\(['"]map_lore/u)
})


test('Map Atlas Veyr narrator birth is explicit, world-scoped, and location is session-scoped', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  const panel = read('src/components/MapVeyrPanel.tsx')
  assert.match(atlas, /export const rollMapVeyrBirth/u)
  assert.match(atlas, /export const acceptMapVeyrBirth/u)
  assert.match(atlas, /veyrBirthDraft/u)
  assert.match(atlas, /veyrBirth/u)
  assert.match(atlas, /VEYR_PRESENCE_KEY/u)
  assert.match(atlas, /setMapVeyrCurrentLocation/u)
  assert.match(atlas, /history:.*slice\(-24\)/su)
  assert.match(panel, /不骰就没有/u)
  assert.match(panel, /给维尔/u)
  assert.match(panel, /不倒改旧聊天/u)
  assert.match(panel, /当前位置未指定/u)
})

test('Map Atlas free worker prefers SiliconFlow and stores a reusable semantic index', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  const panel = read('src/components/MapVeyrPanel.tsx')
  assert.match(panel, /硅基\|silicon\\s\*flow\|siliconflow/u)
  assert.match(panel, /providerId: selectedWorkerModel\.providerId/u)
  assert.match(panel, /module: 'map-atlas-worker'/u)
  assert.match(panel, /max_tokens: 1800/u)
  assert.match(panel, /后台模型不读取整段聊天/u)
  assert.match(atlas, /buildMapAtlasWorkerPacket/u)
  assert.match(atlas, /saveMapAtlasSemanticIndex/u)
  assert.match(atlas, /semanticIndex/u)
  assert.match(atlas, /地图更新后清空/u.test?.toString ? /semanticIndex: ''/u : /semanticIndex: ''/u)
})

test('Map tool responses use compact text while internal Azgaar data remains structured and local', () => {
  const atlas = read('src/lib/mapAtlas.ts')
  assert.match(atlas, /const compactToolValue/u)
  assert.match(atlas, /text: compactToolValue/u)
  assert.match(atlas, /const DB_NAME = 'veyr-map-atlas'/u)
  assert.match(atlas, /data: GenericRecord/u)
  assert.match(atlas, /const compactAzgaarData/u)
})
