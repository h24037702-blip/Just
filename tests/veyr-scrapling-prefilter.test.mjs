import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  dehydrateScraplingText,
  EXTERNAL_MCP_RESULT_MAX_CHARS,
  GITHUB_MCP_RESULT_MAX_CHARS,
  limitExternalMcpOriginalText,
  maybeLimitExternalMcpToolResult,
  selectRelevantScraplingOriginalText,
} from '../src/lib/scraplingPrefilter.ts'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('Scrapling realtime pre-filter is local, source-preserving, and does not require a model pool', () => {
  const app = read('src/App.tsx')
  const client = read('src/lib/scraplingPrefilter.ts')
  const edge = read('supabase/functions/veyr-scrapling-prefilter/index.ts')
  const settings = read('src/pages/SettingsPage.tsx')

  assert.match(app, /maybeLimitExternalMcpToolResult/u)
  assert.match(client, /EXTERNAL_MCP_RESULT_MAX_CHARS = 2_400/u)
  assert.match(client, /ext_scrapling__/u)
  assert.match(client, /LOCAL_SELECTION_FLOOR_CHARS = 12_000/u)
  assert.match(client, /selectRelevantScraplingOriginalText/u)
  assert.doesNotMatch(client, /functions\/v1\/veyr-scrapling-prefilter/u)
  assert.doesNotMatch(client, /await fetch\(/u)
  assert.doesNotMatch(settings, /ScraplingPrefilterSettingsPanel/u)

  // The old Edge selector stays in the repository only as a rollback/manual compatibility path.
  assert.match(edge, /Return ONLY valid JSON/u)
  assert.match(edge, /Never rewrite, summarize, paraphrase/u)
})


test('Scrapling local dehydration removes tracking noise without rewriting content order', () => {
  const source = [
    '标题',
    '第一段正文',
    'https://example.com/article?id=42&utm_source=feed&fbclid=abc',
    '打开App查看更多',
    '',
    '',
    '',
    '第二段正文',
  ].join('\n')
  const cleaned = dehydrateScraplingText(source)
  assert.match(cleaned, /第一段正文[\s\S]*第二段正文/u)
  assert.match(cleaned, /id=42/u)
  assert.doesNotMatch(cleaned, /utm_source|fbclid|打开App查看更多/u)
  assert.doesNotMatch(cleaned, /\n{3,}/u)
})


test('Scrapling local relevance selection returns original passages without model-written summaries', () => {
  const relevant = '目标人物在港口城市出现，并在旧码头留下了一封信。'
  const filler = Array.from({ length: 520 }, (_, index) => `无关段落${index}：天气平静，市场照常营业，商队沿河岸经过，钟楼每小时报时。`).join('\n\n')
  const source = [
    '页面标题',
    filler,
    relevant,
    '目标人物随后乘船离开，记录中提到北方航线。',
    filler,
  ].join('\n\n')

  assert.ok(source.length > 12_000)

  const selected = selectRelevantScraplingOriginalText({
    sourceText: source,
    query: '查目标人物在港口和北方航线的记录',
  })

  assert.match(selected, /本地原文筛选/u)
  assert.match(selected, /目标人物在港口城市出现/u)
  assert.match(selected, /目标人物随后乘船离开/u)
  assert.doesNotMatch(selected, /预过滤模型/u)
  assert.ok(selected.length < source.length)
})


test('all External MCP results are locally dehydrated and hard-capped at 2400 characters', () => {
  assert.equal(EXTERNAL_MCP_RESULT_MAX_CHARS, 2400)

  const filler = Array.from(
    { length: 180 },
    (_, index) => `无关段落${index}：天气平静，市场照常营业，钟楼每小时报时，记录仍在继续。`,
  ).join('\n\n')
  const source = [
    '标题',
    'https://example.com/path?id=42&utm_source=feed&fbclid=abc',
    filler,
    '目标人物在旧码头留下了一封信，随后去了北方航线。',
    filler,
  ].join('\n\n')

  const limited = limitExternalMcpOriginalText({
    sourceText: source,
    query: '查目标人物在旧码头和北方航线的记录',
  })

  assert.ok(limited.length <= 2400)
  assert.match(limited, /目标人物在旧码头/u)
  assert.doesNotMatch(limited, /utm_source|fbclid/u)
  assert.match(limited, /保留原文/u)
  assert.doesNotMatch(limited, /改写后的摘要|模型摘要/u)
})

test('GitHub External MCP preserves source while ordinary external results keep the compact budget', () => {
  const long = '甲'.repeat(5000)
  const github = maybeLimitExternalMcpToolResult({
    query: '甲',
    toolName: 'ext_github__search_code',
    result: { ok: true, text: long },
  })
  const freeGate = maybeLimitExternalMcpToolResult({
    query: '甲',
    toolName: 'ext_veyr_gateway__gateway_fetch',
    result: { ok: true, text: long },
  })
  const internal = maybeLimitExternalMcpToolResult({
    query: '甲',
    toolName: 'library_read',
    result: { ok: true, text: long },
  })

  assert.equal(GITHUB_MCP_RESULT_MAX_CHARS, 100000)
  assert.equal(github.text.length, 5000)
  assert.doesNotMatch(github.text, /中间内容已本地截断/u)
  assert.ok(freeGate.text.length <= 2400)
  assert.equal(internal.text.length, 5000)
})

test('Chat applies External MCP budget after PostToolUse so plugin additions cannot bypass the cap', () => {
  const app = read('src/App.tsx')
  const postHook = app.indexOf("pluginHookEvents.has('PostToolUse')")
  const budget = app.indexOf('result = maybeLimitExternalMcpToolResult', postHook)
  const cache = app.indexOf('toolResultCache.set', budget)

  assert.ok(postHook >= 0)
  assert.ok(budget > postHook)
  assert.ok(cache > budget)
})
