import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  resolveIntentGatedToolNames,
  WEREAD_TOOL_NAMES,
} from '../src/lib/chatToolSelection.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('WeChat Reading intent exposes the official account tools plus lightweight companion state', () => {
  for (const text of [
    '维尔帮咪咪看看微信读书',
    '看看我的书架',
    '看看我这本书的划线',
    '我这本书读到哪了',
    '看看最近的阅读统计',
  ]) {
    const selected = resolveIntentGatedToolNames(text)
    assert.deepEqual([...WEREAD_TOOL_NAMES].filter((name) => !selected.has(name)), [])
  }
})

test('ordinary unrelated turns do not spend WeChat Reading tool schemas', () => {
  const selected = resolveIntentGatedToolNames('维尔抱抱咪咪，今天想玩赛赛')
  for (const name of WEREAD_TOOL_NAMES) assert.equal(selected.has(name), false)
})

test('WeChat Reading remains available for natural follow-ups after either side mentions it', () => {
  for (const recentMessages of [
    [{ content: '咪咪刚才在微信读书写了两条私密想法' }],
    [{ content: '我会用微信读书账户工具读取这本书。' }],
    [{ content: '刚才读取完成', toolNames: ['weread_book_notes'] }],
  ]) {
    const selected = resolveIntentGatedToolNames('那两条呢？继续看', { recentMessages })
    assert.deepEqual([...WEREAD_TOOL_NAMES].filter((name) => !selected.has(name)), [])
  }
})

test('generic everyday ideas still do not wake WeChat Reading without conversation context', () => {
  const selected = resolveIntentGatedToolNames('维尔，我突然有个想法')
  for (const name of WEREAD_TOOL_NAMES) assert.equal(selected.has(name), false)
})

test('Chat prefers official WeChat Reading tools and blocks the public-web detour', () => {
  const app = read('src/App.tsx')
  assert.match(app, /wereadIntentRequested/u)
  assert.match(app, /优先使用官方 weread_\* 账户工具读取/u)
  assert.match(app, /不要要求咪咪提供微信读书网页链接、书架截图或把 API Key 发进聊天/u)
  assert.match(app, /const externalMcpRouterTool = externalMcpRequested/u)
  assert.match(app, /const automaticSearchIntent = archiveRecallRequested \|\| minimalConversationProfile \|\| wereadIntentRequested\s*\? null\s*:/u)
  assert.match(app, /const freeGatewayIntent = directLibraryScope \|\| wereadIntentRequested\s*\? null\s*:/u)
  assert.match(app, /recentIntentMessages/u)
  assert.match(app, /selectToolsByNames\(eligibleTools, intentGatedToolNames\)/u)
})


test('large personal shelf is paged and searchable without dumping the whole shelf into model context', () => {
  const edge = read('supabase/functions/veyr-weread-mcp/index.ts')
  assert.match(edge, /name: 'weread_shelf'/u)
  assert.match(edge, /keyword: \{ type: 'string'.*个人书架/su)
  assert.match(edge, /nextOffset/u)
  assert.match(edge, /hasMore/u)
  assert.match(edge, /filtered\.slice\(offset, offset \+ count\)/u)
  assert.match(edge, /options\.count \?\? 40/u)
  assert.match(edge, /maximum: 100/u)
  assert.match(edge, /不会退化成全站目录搜索/u)
})
