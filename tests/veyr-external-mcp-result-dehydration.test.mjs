import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EXTERNAL_MCP_RESULT_MAX_CHARS,
  EXTERNAL_MCP_SOURCE_READ_TOOL_NAME,
  callExternalMcpSourceReadTool,
  capExternalMcpModelText,
  createExternalMcpSourceReadTool,
  dehydrateExternalMcpToolResult,
  selectExternalMcpBm25Passages,
} from '../src/lib/externalMcpResultDehydration.ts'

test('External MCP dehydration uses source-preserving BM25 selection under the hard cap', () => {
  const filler = Array.from(
    { length: 120 },
    (_, index) => `普通段落 ${index}：港口天气平静，商店营业，钟楼报时，路人沿河岸经过。`,
  ).join('\n\n')
  const relevant = [
    '目标人物 Neryan 在旧码头留下赤铜色封印，并提到北方航线。',
    '第二份记录确认 Neryan 随后从北门仓库取走一只刻有太阳纹的匣子。',
  ].join('\n\n')
  const source = [
    'https://example.com/article?id=42&utm_source=feed&fbclid=tracking',
    filler,
    relevant,
    filler,
  ].join('\n\n')

  const result = dehydrateExternalMcpToolResult({
    sessionId: 'session-a',
    query: '查 Neryan 旧码头 北方航线 赤铜封印',
    toolName: 'ext_scrapling__fetch',
    sourceText: source,
  })

  assert.equal(result.ok, true)
  assert.ok(result.text.length <= EXTERNAL_MCP_RESULT_MAX_CHARS)
  assert.match(result.text, /External MCP source_id=extsrc_/u)
  assert.match(result.text, /Neryan/u)
  assert.match(result.text, /旧码头/u)
  assert.match(result.text, /北方航线/u)
  assert.doesNotMatch(result.text, /utm_source|fbclid/u)
})

test('BM25 selection is deterministic and falls back to bounded source-preserving text', () => {
  const source = Array.from(
    { length: 30 },
    (_, index) => `段落 ${index}：alpha beta gamma delta epsilon zeta eta theta。`,
  ).join('\n\n')
  const first = selectExternalMcpBm25Passages({
    sourceText: source,
    query: 'alpha theta',
    targetChars: 900,
  })
  const second = selectExternalMcpBm25Passages({
    sourceText: source,
    query: 'alpha theta',
    targetChars: 900,
  })
  assert.equal(first, second)
  assert.ok(first.length <= 900)

  const fallback = selectExternalMcpBm25Passages({
    sourceText: source,
    query: '完全不命中的词语 xyz-never-match',
    targetChars: 700,
  })
  assert.ok(fallback.length <= 700)
  assert.match(fallback, /中间原文已保留于 source ID/u)
})

test('raw External MCP source can be reread locally by source id in the same session', () => {
  const raw = [
    'RAW-START',
    'https://example.com/page?utm_source=keep-in-raw',
    'A'.repeat(5000),
    'RAW-END',
  ].join('\n')
  const result = dehydrateExternalMcpToolResult({
    sessionId: 'session-reread',
    query: 'RAW-END',
    toolName: 'ext_notes__read',
    sourceText: raw,
  })
  const sourceId = result.text.match(/source_id=(extsrc_[^;\]]+)/u)?.[1]
  assert.ok(sourceId)

  const reread = callExternalMcpSourceReadTool({
    sessionId: 'session-reread',
    argumentsText: JSON.stringify({ source_id: sourceId, offset: 0, max_chars: 2100 }),
  })
  assert.equal(reread.ok, true)
  assert.ok(reread.text.length <= EXTERNAL_MCP_RESULT_MAX_CHARS)
  assert.match(reread.text, /RAW-START/u)
  assert.match(reread.text, /utm_source=keep-in-raw/u)

  const crossSession = callExternalMcpSourceReadTool({
    sessionId: 'another-session',
    argumentsText: JSON.stringify({ source_id: sourceId }),
  })
  assert.equal(crossSession.ok, false)
})

test('source reread tool is bounded and final plugin text cannot escape the 2400 char cap', () => {
  const tool = createExternalMcpSourceReadTool()
  assert.equal(tool.function.name, EXTERNAL_MCP_SOURCE_READ_TOOL_NAME)
  assert.equal(tool.function.parameters.properties.max_chars.maximum, 2100)

  const oversized = '[External MCP source_id=extsrc_test]\n' + 'x'.repeat(6000)
  const capped = capExternalMcpModelText('ext_notes__read', oversized)
  assert.equal(capped.length, EXTERNAL_MCP_RESULT_MAX_CHARS)
  assert.match(capped, /^\[External MCP source_id=/u)

  assert.equal(
    capExternalMcpModelText(EXTERNAL_MCP_SOURCE_READ_TOOL_NAME, oversized).length,
    EXTERNAL_MCP_RESULT_MAX_CHARS,
  )
  assert.equal(
    capExternalMcpModelText('library_read', oversized),
    oversized,
  )
})
