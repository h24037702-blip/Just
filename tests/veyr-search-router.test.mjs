import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  AUTOMATIC_SEARCH_COOLDOWN_MS,
  createSearchRouterTool,
  detectAutomaticSearchIntent,
  detectRepeatedUnresolvedSearchIntent,
  enrichWebSearchArguments,
  inferWebSearchFreshness,
  isCurrentRecommendationIntent,
  isExpandedWebResearchIntent,
  parseSearchRouterArguments,
  selectSearchSourceTools,
  selectSearchSourcesTools,
  shouldSuppressAutomaticSearch,
} from '../src/lib/searchRouting.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('search_router opens one or two complementary sources in the same user turn', () => {
  const tool = createSearchRouterTool()
  assert.equal(tool.function.name, 'search_router')
  assert.deepEqual(
    tool.function.parameters.properties.sources.items.enum,
    ['web', 'wiki', 'library', 'chat_archive'],
  )
  assert.equal(tool.function.parameters.properties.sources.maxItems, 2)
  assert.deepEqual(parseSearchRouterArguments('{"sources":["library","web"],"reason":"need file and current context"}'), {
    sources: ['library', 'web'],
    source: 'library',
    reason: 'need file and current context',
  })
  assert.deepEqual(parseSearchRouterArguments('{"source":"library","reason":"legacy provider shape"}'), {
    sources: ['library'],
    source: 'library',
    reason: 'legacy provider shape',
  })
  const invalid = parseSearchRouterArguments('{"sources":["unknown"]}')
  assert.deepEqual(invalid.sources, [])
  assert.equal(invalid.source, null)
})

test('source expansion exposes only the selected real retrieval tools', () => {
  const tools = [
    'web_search', 'search_wiki', 'read_wiki', 'library_search', 'library_read',
    'search_chat_archive', 'read_chat_context', 'roll_dice',
  ].map((name) => ({ type: 'function', function: { name, parameters: {} } }))
  assert.deepEqual(
    selectSearchSourceTools(tools, 'library').map((tool) => tool.function.name),
    ['library_search', 'library_read'],
  )
  assert.deepEqual(
    selectSearchSourceTools(tools, 'web').map((tool) => tool.function.name),
    ['web_search'],
  )
  assert.deepEqual(
    selectSearchSourcesTools(tools, ['web', 'wiki']).map((tool) => tool.function.name),
    ['web_search', 'search_wiki', 'read_wiki'],
  )
})

test('automatic search intent is narrow and chooses the likely source', () => {
  assert.equal(detectAutomaticSearchIntent('今天心情不错'), null)
  assert.equal(detectAutomaticSearchIntent('帮我查一下最新版本')?.suggestedSource, 'web')
  assert.equal(detectAutomaticSearchIntent('搜索资料库里的 Vern 原文')?.suggestedSource, 'library')
  assert.equal(detectAutomaticSearchIntent('查一下 Wiki 人物卡')?.suggestedSource, 'wiki')
  assert.equal(detectAutomaticSearchIntent('翻一下之前聊天原话')?.suggestedSource, 'chat_archive')
})

test('automatic search cooldown suppresses only the same recent intent', () => {
  const intent = detectAutomaticSearchIntent('帮我查一下最新版本')
  assert.ok(intent)
  const now = 10_000
  assert.equal(shouldSuppressAutomaticSearch({
    intent,
    previous: { fingerprint: intent.fingerprint, at: now - AUTOMATIC_SEARCH_COOLDOWN_MS + 1 },
    now,
  }), true)
  assert.equal(shouldSuppressAutomaticSearch({
    intent,
    previous: { fingerprint: 'different', at: now - 1 },
    now,
  }), false)
})

test('manual search composes with direct Library access instead of letting Library suppress Web', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const manualLibraryWebSearch = searchMode === 'manual' && directLibraryScope/u)
  assert.match(app, /manualLibraryWebSearch[\s\S]*?selectSearchSourcesTools\(availableSearchTools, \['library', 'web'\]\)/u)
  assert.match(app, /Library 与 Web Search 必须保持并行可用/u)
  assert.match(app, /资料库直达不能屏蔽 web_search/u)
  assert.match(app, /previewManualLibraryWebSearch[\s\S]*?selectSearchSourcesTools\(eligibleTools, \['library', 'web'\]\)/u)
  assert.match(app, /searchMode === 'manual' && !inferredSearchSource && !manualLibraryWebSearch/u)
  assert.match(app, /call\.name === SEARCH_ROUTER_TOOL_NAME/u)
  assert.match(app, /mcpTools = Array\.from\(nextTools\.values\(\)\)/u)
  assert.match(app, /available_next_internal_call/u)
})

test('manual automatic and off search states are visible in diagnostics and Inspector', () => {
  const app = read('src/App.tsx')
  const diagnostics = read('src/lib/runtimeToolDiagnostics.ts')
  const inspector = read('src/storage/contextInspector.ts')
  const page = read('src/pages/ChatPage.tsx')
  assert.match(app, /const searchMode: SearchActivationMode/u)
  assert.match(app, /automaticSearchStateRef/u)
  assert.match(diagnostics, /searchMode: 'manual' \| 'automatic' \| 'off'/u)
  assert.match(diagnostics, /recordChatSearchRouterActivation/u)
  assert.match(inspector, /searchReason: string \| null/u)
  assert.match(page, /由 search_router 按需展开/u)
})


test('repeated unresolved questions trigger search narrowly', () => {
  assert.equal(
    detectRepeatedUnresolvedSearchIntent({
      text: '这个版本到底是哪一个？',
      previousUserText: '这个版本到底是哪一个？',
      previousAssistantText: '我目前无法确认，需要搜索核实。',
    })?.suggestedSource,
    'web',
  )
  assert.equal(
    detectRepeatedUnresolvedSearchIntent({
      text: '资料库里的 Vern 原文到底怎么写？',
      previousUserText: '资料库里的 Vern 原文到底怎么写？',
      previousAssistantText: '我没找到，信息不足。',
    })?.suggestedSource,
    'library',
  )
  assert.equal(
    detectRepeatedUnresolvedSearchIntent({
      text: '这个版本到底是哪一个？',
      previousUserText: '这个版本到底是哪一个？',
      previousAssistantText: '答案是 V4。',
    }),
    null,
  )
  assert.equal(
    detectRepeatedUnresolvedSearchIntent({
      text: '换一个完全不同的问题',
      previousUserText: '这个版本到底是哪一个？',
      previousAssistantText: '我目前无法确认。',
    }),
    null,
  )
})

test('runtime and Inspector both consider repeated unresolved search intent', () => {
  const app = read('src/App.tsx')
  assert.match(app, /repeatedUnresolvedSearchIntent = detectRepeatedUnresolvedSearchIntent/u)
  assert.match(app, /previewRepeatedUnresolvedSearchIntent = detectRepeatedUnresolvedSearchIntent/u)
})

test('Chat does not let deferred routers masquerade as completed work', () => {
  const app = read('src/App.tsx')
  assert.match(app, /pendingRoutedToolGroups/u)
  assert.match(app, /DEFERRED ROUTER TOOL EXECUTION REQUIRED/u)
  assert.match(app, /roundTools = pendingRoutedToolGroups\.length > 0/u)
  assert.match(app, /queueRoutedToolGroups\([\s\S]*?SEARCH_ROUTER_TOOL_NAME[\s\S]*?sourceGroups\.map/u)
  assert.match(app, /pendingRoutedToolGroups\.some\(\(group\) => group\.has\(call\.name\)\)/u)
  assert.match(app, /已阻止把路由结果冒充任务完成/u)
})


test('same user turn wording stays explicit after router expansion', () => {
  const app = read('src/App.tsx')
  const routing = read('src/lib/searchRouting.ts')
  assert.match(app, /同一用户回合的下一次内部调用/u)
  assert.match(routing, /同一用户回合的下一次内部调用/u)
  assert.doesNotMatch(routing, /下一轮才会提供该来源/u)
})


test('current service recommendations are freshness-aware and batch ten results in one Web call', () => {
  assert.equal(isCurrentRecommendationIntent('推荐几个现在还能用的订阅服务'), true)
  assert.equal(isCurrentRecommendationIntent('推荐几本小说'), false)
  assert.equal(inferWebSearchFreshness('推荐几个现在还能用的订阅服务'), 'year')
  assert.equal(isExpandedWebResearchIntent('做一次深入搜索并交叉查证'), true)

  const enriched = JSON.parse(enrichWebSearchArguments(
    JSON.stringify({ query: 'subscription services', count: 3 }),
    '推荐几个现在还能用的订阅服务',
  ))
  assert.equal(enriched.freshness, 'year')
  assert.equal(enriched.count, 10)
  assert.match(enriched.query, new RegExp(String(new Date().getUTCFullYear()), 'u'))
})

test('ordinary Chat batches recommendations without hard-capping distinct follow-up searches', () => {
  const app = read('src/App.tsx')
  assert.match(app, /seenWebSearchArguments/u)
  assert.match(app, /duplicate_search_skipped/u)
  assert.match(app, /CURRENT RECOMMENDATION AVAILABILITY GUARD/u)
  assert.match(app, /Do not add candidates from model memory/u)
  assert.match(app, /webSearchResultHasEvidence\(result\.text\)/u)
  assert.doesNotMatch(app, /maxSuccessfulWebSearchCalls|maxWebSearchAttempts|search_budget_exhausted/u)
})
