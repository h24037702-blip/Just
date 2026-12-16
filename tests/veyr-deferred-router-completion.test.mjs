import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Language Practice search cannot stop after routing or an unexecuted source', () => {
  const snacks = read('src/pages/SnacksPage.tsx')
  assert.match(snacks, /Internal step 1 of the same user turn/u)
  assert.match(snacks, /模型没有执行 search_router/u)
  assert.match(snacks, /Internal step 2 of the same user turn/u)
  assert.match(snacks, /已阻止把路由结果当成查证完成/u)
  assert.match(snacks, /results\.some\(\(\{ result \}\) => result\.ok\)/u)
  assert.doesNotMatch(snacks, /actualCalls\.length === 0\) \{\s*return \{ \.\.\.searched/u)
})

test('Novel sourced assist requires at least one successful real retrieval result', () => {
  const novel = read('src/pages/NovelPage.tsx')
  assert.match(novel, /已选定查证来源，但模型没有执行检索工具/u)
  assert.match(novel, /toolResults\.some\(\(\{ result \}\) => result\.ok\)/u)
  assert.match(novel, /Writing Assist 不会把失败结果当作查证完成/u)
  assert.match(novel, /available_same_user_turn_internal_call/u)
})

test('ordinary Chat applies one merged completion gate to all deferred routers', () => {
  const app = read('src/App.tsx')
  for (const router of [
    'SEARCH_ROUTER_TOOL_NAME',
    'SPECIAL_SOURCE_ROUTER_TOOL_NAME',
    'EXTERNAL_MCP_ROUTER_TOOL_NAME',
    'DAILY_TOOL_ROUTER_NAME',
    'ARCHIVE_TOOL_ROUTER_NAME',
  ]) {
    assert.match(app, new RegExp(`queueRoutedToolGroups\\(\\s*${router}`, 'u'))
  }
  assert.match(app, /DEFERRED ROUTER TOOL EXECUTION REQUIRED/u)
  assert.match(app, /pendingRoutedToolGroups\.some\(\(group\) => group\.has\(call\.name\)\)/u)
})


test('ordinary Chat requires one successful real tool from every source the router itself selected', () => {
  const app = read('src/App.tsx')
  const routing = read('src/lib/searchRouting.ts')
  assert.match(routing, /maxItems: 2/u)
  assert.match(app, /sourceGroups = request\.sources\.map/u)
  assert.match(app, /queueRoutedToolGroups\([\s\S]*?SEARCH_ROUTER_TOOL_NAME[\s\S]*?sourceGroups\.map/u)
  assert.match(app, /pendingRoutedToolGroups = pendingRoutedToolGroups\.filter/u)
  assert.match(app, /每个来源都至少执行一个真实检索\/读取工具/u)
})


test('Bilibili executed failures may settle the External MCP router without weakening other router success gates', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const bilibiliFailSoftCompleted =/u)
  assert.match(app, /call\.name\.startsWith\('ext_bilibili__'\)/u)
  assert.match(app, /result\.text\.includes\('\[Bilibili fail-soft\]'\)/u)
  assert.match(app, /\(result\.ok \|\| bilibiliFailSoftCompleted\)[\s\S]*?pendingRoutedToolGroups/u)
  assert.doesNotMatch(app, /const bilibiliFailSoftCompleted =[\s\S]{0,220}ext_xiaohongshu__/u)
})
