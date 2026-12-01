import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Chat never silently persists an empty reply after a successful tool round', () => {
  const app = read('src/App.tsx')
  assert.match(app, /emptyPostToolFinalizationRetries = 0/u)
  assert.match(app, /toolRounds > 0 && roundVisibleContent\.length === 0/u)
  assert.match(app, /toolsEnabled = false/u)
  assert.match(app, /Return a visible assistant reply now that directly answers the user from the tool result/u)
  assert.match(app, /工具调用已经完成，但模型连续返回空回复；已阻止静默截断/u)
})

test('WeChat Reading shelf results are compact but preserve the official counting semantics', () => {
  const edge = read('supabase/functions/veyr-weread-mcp/index.ts')
  assert.match(edge, /const compactShelfResult/u)
  assert.match(edge, /visibleCount: books\.length \+ albums\.length \+ \(mpPresent \? 1 : 0\)/u)
  assert.match(edge, /privateCount: privateBooks \+ privateAlbums \+ \(mpPresent \? 1 : 0\)/u)
  assert.match(edge, /electronicBookCount: books\.length/u)
  assert.match(edge, /albumCount: albums\.length/u)
  assert.match(edge, /case 'weread_shelf':[\s\S]*?compactShelfResult\([\s\S]*?callGateway\(apiKey, '\/shelf\/sync'\)[\s\S]*?offset:[\s\S]*?count:[\s\S]*?keyword:/u)
  const compactStart = edge.indexOf('const compactShelfResult')
  const compactEnd = edge.indexOf('const TOOLS', compactStart)
  const compactBlock = edge.slice(compactStart, compactEnd)
  assert.ok(compactStart >= 0 && compactEnd > compactStart)
  assert.doesNotMatch(compactBlock, /cover:/u)
  assert.doesNotMatch(compactBlock, /intro:/u)
})
