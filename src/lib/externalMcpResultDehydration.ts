import type { McpToolCallResult, McpToolDefinition } from './mcpTools'
import { dehydrateScraplingText } from './scraplingPrefilter.ts'

export const EXTERNAL_MCP_RESULT_MAX_CHARS = 2_400
export const EXTERNAL_MCP_SOURCE_READ_TOOL_NAME = 'external_mcp_source_read'

const RESULT_BODY_TARGET_CHARS = 2_050
const SOURCE_READ_DEFAULT_CHARS = 1_800
const SOURCE_READ_MAX_CHARS = 2_100
const SOURCE_CACHE_MAX_ENTRIES = 16
const BM25_K1 = 1.2
const BM25_B = 0.75
const BLOCK_TARGET_CHARS = 760

type RawExternalMcpSource = {
  id: string
  sessionId: string
  toolName: string
  rawText: string
  createdAt: number
}

type SourceReadArgs = {
  sourceId: string
  offset: number
  maxChars: number
}

type RankedBlock = {
  index: number
  text: string
  tokens: string[]
  score: number
}

const rawSourceCache = new Map<string, RawExternalMcpSource>()
let sourceSequence = 0

const isExternalToolName = (toolName: string) =>
  toolName.startsWith('ext_') && toolName !== EXTERNAL_MCP_SOURCE_READ_TOOL_NAME

const nextSourceId = () => {
  sourceSequence = (sourceSequence + 1) % 1_000_000
  return `extsrc_${Date.now().toString(36)}_${sourceSequence.toString(36).padStart(3, '0')}`
}

const rememberRawSource = ({
  sessionId,
  toolName,
  rawText,
}: {
  sessionId: string
  toolName: string
  rawText: string
}) => {
  const id = nextSourceId()
  rawSourceCache.set(id, {
    id,
    sessionId,
    toolName,
    rawText,
    createdAt: Date.now(),
  })
  while (rawSourceCache.size > SOURCE_CACHE_MAX_ENTRIES) {
    const oldestId = rawSourceCache.keys().next().value as string | undefined
    if (!oldestId) break
    rawSourceCache.delete(oldestId)
  }
  return id
}

export const hasExternalMcpRawSources = (sessionId: string) =>
  Array.from(rawSourceCache.values()).some((source) => source.sessionId === sessionId)

const COMMON_QUERY_TERMS = new Set([
  '帮我', '看看', '一下', '这个', '那个', '内容', '网页', '链接', '资料', '搜索', '查找',
  '什么', '怎么', '为什么', '相关', '信息', '原文', '帖子', '文章', '结果', '返回',
])

const tokenize = (text: string) => {
  const normalized = text.toLowerCase()
  const tokens: string[] = []
  for (const token of normalized.match(/[a-z0-9][a-z0-9_.:/-]{1,}/giu) ?? []) {
    if (token.length >= 2 && !COMMON_QUERY_TERMS.has(token)) tokens.push(token)
  }
  for (const run of normalized.match(/[\p{Script=Han}]{2,}/gu) ?? []) {
    if (run.length <= 12 && !COMMON_QUERY_TERMS.has(run)) tokens.push(run)
    for (let index = 0; index < run.length - 1; index += 1) {
      const pair = run.slice(index, index + 2)
      if (!COMMON_QUERY_TERMS.has(pair)) tokens.push(pair)
    }
  }
  return tokens
}

const splitParagraph = (text: string) => {
  if (text.length <= BLOCK_TARGET_CHARS) return [text]
  const pieces: string[] = []
  let cursor = 0
  while (cursor < text.length) {
    let end = Math.min(text.length, cursor + BLOCK_TARGET_CHARS)
    if (end < text.length) {
      const breaks = [
        text.lastIndexOf('\n', end),
        text.lastIndexOf('。', end),
        text.lastIndexOf('！', end),
        text.lastIndexOf('？', end),
        text.lastIndexOf('. ', end),
      ].filter((value) => value > cursor + Math.floor(BLOCK_TARGET_CHARS * 0.5))
      if (breaks.length > 0) end = Math.max(...breaks) + 1
    }
    if (end <= cursor) end = Math.min(text.length, cursor + BLOCK_TARGET_CHARS)
    pieces.push(text.slice(cursor, end).trim())
    cursor = end
  }
  return pieces.filter(Boolean)
}

const buildBlocks = (text: string) =>
  text
    .split(/\n{2,}/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .flatMap(splitParagraph)
    .map((block, index) => ({
      index,
      text: block,
      tokens: tokenize(block),
      score: 0,
    } satisfies RankedBlock))

const scoreBm25 = (blocks: RankedBlock[], query: string) => {
  const queryTerms = [...new Set(tokenize(query))].slice(0, 64)
  if (queryTerms.length === 0 || blocks.length === 0) return blocks

  const averageLength = Math.max(
    1,
    blocks.reduce((sum, block) => sum + block.tokens.length, 0) / blocks.length,
  )
  const documentFrequency = new Map<string, number>()
  for (const term of queryTerms) {
    let count = 0
    for (const block of blocks) {
      if (block.tokens.includes(term)) count += 1
    }
    documentFrequency.set(term, count)
  }

  return blocks.map((block) => {
    const frequencies = new Map<string, number>()
    for (const token of block.tokens) {
      if (!documentFrequency.has(token)) continue
      frequencies.set(token, (frequencies.get(token) ?? 0) + 1)
    }
    let score = 0
    for (const term of queryTerms) {
      const tf = frequencies.get(term) ?? 0
      if (tf <= 0) continue
      const df = documentFrequency.get(term) ?? 0
      const idf = Math.log(1 + (blocks.length - df + 0.5) / (df + 0.5))
      const lengthNorm = BM25_K1 * (1 - BM25_B + BM25_B * (block.tokens.length / averageLength))
      score += idf * ((tf * (BM25_K1 + 1)) / (tf + lengthNorm))
    }
    return { ...block, score }
  })
}

const fallbackHeadTail = (text: string, budget: number) => {
  if (text.length <= budget) return text
  const marker = '\n\n…[中间原文已保留于 source ID]…\n\n'
  const remaining = Math.max(0, budget - marker.length)
  const headChars = Math.ceil(remaining * 0.68)
  const tailChars = remaining - headChars
  return `${text.slice(0, headChars)}${marker}${text.slice(Math.max(headChars, text.length - tailChars))}`
}

export const selectExternalMcpBm25Passages = ({
  sourceText,
  query,
  targetChars = RESULT_BODY_TARGET_CHARS,
}: {
  sourceText: string
  query: string
  targetChars?: number
}) => {
  if (sourceText.length <= targetChars) return sourceText

  const blocks = scoreBm25(buildBlocks(sourceText), query)
  const ranked = [...blocks]
    .filter((block) => block.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)

  if (ranked.length === 0) return fallbackHeadTail(sourceText, targetChars)

  const selectedIndexes = new Set<number>()
  let selectedChars = 0
  const add = (index: number) => {
    const block = blocks[index]
    if (!block || selectedIndexes.has(index)) return
    const separatorChars = selectedIndexes.size > 0 ? 5 : 0
    if (selectedIndexes.size > 0 && selectedChars + separatorChars + block.text.length > targetChars) return
    selectedIndexes.add(index)
    selectedChars += separatorChars + block.text.length
  }

  for (const block of ranked) {
    add(block.index)
    if (selectedChars >= targetChars * 0.78 || selectedIndexes.size >= 5) break
  }
  for (const block of ranked.slice(0, 2)) {
    add(block.index - 1)
    add(block.index + 1)
  }

  if (selectedIndexes.size === 0) return fallbackHeadTail(sourceText, targetChars)
  return [...selectedIndexes]
    .sort((left, right) => left - right)
    .map((index) => blocks[index]?.text ?? '')
    .filter(Boolean)
    .join('\n\n…\n\n')
    .slice(0, targetChars)
}

const withHardCap = (text: string) =>
  text.length <= EXTERNAL_MCP_RESULT_MAX_CHARS
    ? text
    : `${text.slice(0, EXTERNAL_MCP_RESULT_MAX_CHARS - 1)}…`

export const capExternalMcpModelText = (toolName: string, text: string) =>
  isExternalToolName(toolName) || toolName === EXTERNAL_MCP_SOURCE_READ_TOOL_NAME
    ? withHardCap(text)
    : text

export const dehydrateExternalMcpToolResult = ({
  sessionId,
  query,
  toolName,
  sourceText,
}: {
  sessionId: string
  query: string
  toolName: string
  sourceText: string
}): McpToolCallResult => {
  if (!isExternalToolName(toolName)) return { ok: true, text: sourceText }

  const sourceId = rememberRawSource({ sessionId, toolName, rawText: sourceText })
  const dehydrated = dehydrateScraplingText(sourceText)
  const marker = `[External MCP source_id=${sourceId}; raw_chars=${sourceText.length}; source-preserving local dehydration; use ${EXTERNAL_MCP_SOURCE_READ_TOOL_NAME} for more original text.]\n`
  const bodyBudget = Math.max(320, EXTERNAL_MCP_RESULT_MAX_CHARS - marker.length)
  const selected = selectExternalMcpBm25Passages({
    sourceText: dehydrated,
    query,
    targetChars: Math.min(RESULT_BODY_TARGET_CHARS, bodyBudget),
  })
  return {
    ok: true,
    text: withHardCap(marker + selected),
  }
}

export const createExternalMcpSourceReadTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: EXTERNAL_MCP_SOURCE_READ_TOOL_NAME,
    description: 'Read another bounded slice of an External MCP raw source preserved in this browser session. Returns original source text without model summarization.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        source_id: { type: 'string', minLength: 8, maxLength: 96 },
        offset: { type: 'integer', minimum: 0, default: 0 },
        max_chars: { type: 'integer', minimum: 200, maximum: SOURCE_READ_MAX_CHARS, default: SOURCE_READ_DEFAULT_CHARS },
      },
      required: ['source_id'],
    },
  },
})

const parseSourceReadArgs = (argumentsText: string): SourceReadArgs | null => {
  try {
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as Record<string, unknown>
      : {}
    const sourceId = typeof parsed.source_id === 'string' ? parsed.source_id.trim() : ''
    if (!sourceId) return null
    const offset = typeof parsed.offset === 'number' && Number.isFinite(parsed.offset)
      ? Math.max(0, Math.floor(parsed.offset))
      : 0
    const maxChars = typeof parsed.max_chars === 'number' && Number.isFinite(parsed.max_chars)
      ? Math.min(SOURCE_READ_MAX_CHARS, Math.max(200, Math.floor(parsed.max_chars)))
      : SOURCE_READ_DEFAULT_CHARS
    return { sourceId, offset, maxChars }
  } catch {
    return null
  }
}

export const callExternalMcpSourceReadTool = ({
  sessionId,
  argumentsText,
}: {
  sessionId: string
  argumentsText: string
}): McpToolCallResult => {
  const args = parseSourceReadArgs(argumentsText)
  if (!args) return { ok: false, text: 'external_mcp_source_read 需要有效的 source_id。' }

  const source = rawSourceCache.get(args.sourceId)
  if (!source || source.sessionId !== sessionId) {
    return { ok: false, text: '这个 External MCP source_id 已不在当前浏览器会话缓存中。' }
  }

  const start = Math.min(args.offset, source.rawText.length)
  const end = Math.min(source.rawText.length, start + args.maxChars)
  const marker = `[External MCP raw source_id=${source.id}; tool=${source.toolName}; chars=${start}-${end}/${source.rawText.length}]\n`
  const bodyBudget = Math.max(0, EXTERNAL_MCP_RESULT_MAX_CHARS - marker.length)
  const body = source.rawText.slice(start, Math.min(end, start + bodyBudget))
  return { ok: true, text: withHardCap(marker + body) }
}
