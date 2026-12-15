import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { dehydrateScraplingText, selectRelevantScraplingOriginalText } from '../src/lib/scraplingPrefilter.ts'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('Scrapling realtime pre-filter is local, source-preserving, and does not require a model pool', () => {
  const app = read('src/App.tsx')
  const client = read('src/lib/scraplingPrefilter.ts')
  const edge = read('supabase/functions/veyr-scrapling-prefilter/index.ts')
  const settings = read('src/pages/SettingsPage.tsx')

  assert.match(app, /dehydrateExternalMcpToolResult/u)
  assert.doesNotMatch(app, /maybePrefilterScraplingToolResult/u)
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
