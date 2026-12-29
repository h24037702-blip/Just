import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  createSpecialSourceRouterTool,
  inferSpecialSourceFromText,
  parseSpecialSourceRouterArguments,
  selectSpecialSourceTools,
} from '../src/lib/specialSourceRouting.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('selected sources use a deferred router only when local intent is ambiguous', () => {
  const router = createSpecialSourceRouterTool()
  assert.equal(router.function.name, 'special_source_router')
  assert.deepEqual(router.function.parameters.properties.source.enum, ['academic', 'ao3'])
  assert.deepEqual(parseSpecialSourceRouterArguments('{"source":"academic","reason":"need papers"}'), {
    source: 'academic',
    reason: 'need papers',
  })
  assert.deepEqual(parseSpecialSourceRouterArguments('{"source":"ao3","reason":"need fic tags"}'), {
    source: 'ao3',
    reason: 'need fic tags',
  })
  assert.deepEqual(parseSpecialSourceRouterArguments('{"source":"web"}'), {
    source: null,
    reason: '',
  })

  assert.equal(inferSpecialSourceFromText('找这篇 DOI 和相关论文'), 'academic')
  assert.equal(inferSpecialSourceFromText('去 AO3 查 relationship tag'), 'ao3')
  assert.equal(inferSpecialSourceFromText('比较 AO3 同人和一篇论文'), null)
  assert.equal(inferSpecialSourceFromText('看看这个来源'), null)

  const tools = [
    { type: 'function', function: { name: 'academic_search', description: '', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'ao3_search', description: '', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'ao3_tag', description: '', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'ao3_read', description: '', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'web_search', description: '', parameters: { type: 'object', properties: {} } } },
  ]
  assert.deepEqual(
    selectSpecialSourceTools(tools, 'academic').map((tool) => tool.function.name),
    ['academic_search'],
  )
  assert.deepEqual(
    selectSpecialSourceTools(tools, 'ao3').map((tool) => tool.function.name),
    ['ao3_search', 'ao3_tag', 'ao3_read'],
  )
})

test('Chat combines selected sources under deep search without duplicating resident search', () => {
  const app = read('src/App.tsx')
  const chat = read('src/pages/ChatPage.tsx')
  const search = read('src/lib/searchRouting.ts')
  const policy = read('src/lib/chatToolPolicy.ts')
  assert.match(chat, /label: '深度搜索'/u)
  assert.doesNotMatch(chat, /label: '来源精选'/u)
  assert.match(app, /SPECIAL_SOURCE_ROUTER_TOOL_NAME/u) // legacy handler remains compatible
  assert.match(app, /availableSpecialSourceTools/u)
  assert.match(policy, /inferSpecialSourceFromText/u)
  assert.match(policy, /!RESIDENT_SEARCH_NAMES\.has/u)
  assert.match(app, /【深度搜索】/u)
  assert.match(search, /academic: new Set\(\['academic_search'\]\)/u)
  assert.match(search, /ao3: new Set\(\['ao3_search', 'ao3_tag', 'ao3_read'\]\)/u)
})


test('AO3 tag search uses the current canonical wrangling form contract', () => {
  const ao3 = read('supabase/functions/_shared/ao3-source.ts')
  assert.match(ao3, /tag_search\[wrangling_status\].*canonical/u)
  assert.match(ao3, /fandom: 'Fandom'/u)
  assert.match(ao3, /character: 'Character'/u)
  assert.match(ao3, /relationship: 'Relationship'/u)
  assert.match(ao3, /freeform: 'Freeform'/u)
  assert.doesNotMatch(ao3, /tag_search\[canonical\]/u)
})


test('special_source_router cannot finalize before a real selected-source tool succeeds', () => {
  const app = read('src/App.tsx')
  const routing = read('src/lib/specialSourceRouting.ts')
  assert.match(app, /queueRoutedToolGroups\([\s\S]*?SPECIAL_SOURCE_ROUTER_TOOL_NAME[\s\S]*?new Set\(sourceTools\.map/u)
  assert.match(app, /pendingRoutedToolGroups = pendingRoutedToolGroups\.filter/u)
  assert.match(routing, /同一用户回合的下一次内部调用/u)
})
