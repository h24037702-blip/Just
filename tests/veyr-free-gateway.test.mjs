import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FREE_GATEWAY_SLUG,
  FREE_GATEWAY_TOOL_NAMES,
  detectFreeGatewayIntent,
  freeGatewayOriginalToolName,
  selectFreeGatewayTools,
} from '../src/lib/freeGateway.ts'

test('Free Gate stays asleep for casual mentions but wakes for explicit source research', () => {
  assert.equal(detectFreeGatewayIntent('今天想聊战锤和赛维塔'), null)

  const warhammer = detectFreeGatewayIntent('帮我查一下战锤里赛维塔的官方资料和出处')
  assert.ok(warhammer)
  assert.deepEqual(warhammer.preferredSources, ['lexicanum'])
  assert.deepEqual(warhammer.toolNames, [FREE_GATEWAY_TOOL_NAMES.source])

  const fandom = detectFreeGatewayIntent('Fanlore 上这个同人圈术语是什么？')
  assert.ok(fandom)
  assert.deepEqual(fandom.preferredSources, ['fanlore'])

  const academic = detectFreeGatewayIntent('查这个 DOI 和论文引用元数据')
  assert.ok(academic)
  assert.deepEqual(academic.preferredSources, ['openalex', 'crossref'])
  assert.deepEqual(
    academic.toolNames,
    [FREE_GATEWAY_TOOL_NAMES.search, FREE_GATEWAY_TOOL_NAMES.source],
  )
})

test('Free Gate reads ordinary public URLs but leaves dedicated media URLs to their own tools', () => {
  const ordinary = detectFreeGatewayIntent('看看这篇 https://example.com/article?id=1')
  assert.ok(ordinary)
  assert.deepEqual(
    ordinary.toolNames,
    [FREE_GATEWAY_TOOL_NAMES.fetch, FREE_GATEWAY_TOOL_NAMES.resolve],
  )

  assert.equal(
    detectFreeGatewayIntent('看这个 https://www.bilibili.com/video/BV1234567890'),
    null,
  )
  assert.equal(
    detectFreeGatewayIntent('看这个 https://www.xiaohongshu.com/explore/abc'),
    null,
  )
})

test('Free Gate exposes fixed local schemas and stable remote tool mapping', () => {
  const intent = detectFreeGatewayIntent('查一下 Warhammer 40K 的 Lexicanum 资料')
  const tools = selectFreeGatewayTools(intent)

  assert.equal(FREE_GATEWAY_SLUG, 'veyr_gateway')
  assert.ok(tools.some((tool) => tool.function.name === FREE_GATEWAY_TOOL_NAMES.source))
  assert.equal(
    freeGatewayOriginalToolName(FREE_GATEWAY_TOOL_NAMES.source),
    'gateway_source',
  )
  assert.equal(
    freeGatewayOriginalToolName(FREE_GATEWAY_TOOL_NAMES.fetch),
    'gateway_fetch',
  )
  assert.equal(freeGatewayOriginalToolName('web_search'), null)
})


test('Chat exposes fixed Free Gate tools with ordinary Web fallback and no new router', async () => {
  const app = await import('node:fs').then(({ readFileSync }) => readFileSync('src/App.tsx', 'utf8'))
  assert.match(app, /detectFreeGatewayIntent\(content\)/u)
  assert.match(app, /selectFreeGatewayTools\(freeGatewayIntent\)/u)
  assert.match(app, /freeGatewayFallbackWebTools/u)
  assert.match(app, /selectSearchSourceTools\(availableSearchTools, 'web'\)/u)
  assert.match(app, /同一个失败的 Free Gate 工具不要连续重试/u)
  assert.doesNotMatch(app, /FREE_GATEWAY_ROUTER/u)
})
