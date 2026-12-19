import type { McpToolCallResult } from './mcpTools'

const SCRAPLING_TOOL_PREFIX = 'ext_scrapling__'
const EXTERNAL_MCP_TOOL_PREFIX = 'ext_'
const GITHUB_MCP_TOOL_PREFIX = 'ext_github__'
export const EXTERNAL_MCP_RESULT_MAX_CHARS = 2_400
export const GITHUB_MCP_RESULT_MAX_CHARS = 100_000
const EXTERNAL_SELECTION_TARGET_CHARS = 2_050
const LOCAL_SELECTION_FLOOR_CHARS = 12_000
const LOCAL_SELECTION_TARGET_CHARS = 6_000
const LOCAL_SELECTION_BLOCK_CHARS = 1_800
const LOCAL_SELECTION_MAX_BLOCKS = 8
const TRACKING_QUERY_PARAM_RE = /^(?:utm_.+|spm|fbclid|gclid|dclid|msclkid|igshid|mc_cid|mc_eid|share_(?:source|medium|token)|tracking(?:_id)?|track(?:ing)?_id)$/iu
const SCRAPLING_NOISE_LINE_RE = /^(?:打开\s*App\s*查看更多|打开应用查看更多|登录后查看更多|登录后查看全文|评论区加载中|加载更多评论|ICP备案号[:：]?\s*\S*|京ICP备\S*|沪ICP备\S*|粤ICP备\S*)$/iu

const stripTrackingParamsFromUrl = (rawUrl: string) => {
  try {
    const url = new URL(rawUrl)
    let changed = false
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_QUERY_PARAM_RE.test(key)) {
        url.searchParams.delete(key)
        changed = true
      }
    }
    return changed ? url.toString() : rawUrl
  } catch {
    return rawUrl
  }
}

export const dehydrateScraplingText = (sourceText: string) => {
  const withoutTracking = sourceText.replace(/https?:\/\/[^\s<>"'\])]+/giu, (url) =>
    stripTrackingParamsFromUrl(url)
  )
  const lines = withoutTracking
    .split(/\r?\n/u)
    .filter((line) => {
      const trimmed = line.trim()
      return !trimmed || trimmed.length > 100 || !SCRAPLING_NOISE_LINE_RE.test(trimmed)
    })

  return lines
    .join('\n')
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}


type LocalSourceBlock = {
  index: number
  text: string
}

const COMMON_QUERY_TERMS = new Set([
  '帮我', '看看', '一下', '这个', '那个', '内容', '网页', '链接', '资料', '搜索', '查找',
  '什么', '怎么', '为什么', '一下子', '相关', '信息', '原文', '帖子', '文章',
])

const queryTerms = (query: string) => {
  const normalized = query.toLowerCase()
  const terms = new Set<string>()

  for (const token of normalized.match(/[a-z0-9][a-z0-9_.:/-]{1,}/giu) ?? []) {
    if (token.length >= 2) terms.add(token)
  }

  for (const run of normalized.match(/[\p{Script=Han}]{2,}/gu) ?? []) {
    if (run.length <= 12 && !COMMON_QUERY_TERMS.has(run)) terms.add(run)
    for (let index = 0; index < run.length - 1; index += 1) {
      const pair = run.slice(index, index + 2)
      if (!COMMON_QUERY_TERMS.has(pair)) terms.add(pair)
    }
  }

  return [...terms]
    .filter((term) => term.length >= 2)
    .slice(0, 48)
}

const splitLongBlock = (text: string) => {
  if (text.length <= LOCAL_SELECTION_BLOCK_CHARS) return [text]
  const pieces: string[] = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(text.length, start + LOCAL_SELECTION_BLOCK_CHARS)
    if (end < text.length) {
      const candidateBreaks = [
        text.lastIndexOf('\n', end),
        text.lastIndexOf('。', end),
        text.lastIndexOf('！', end),
        text.lastIndexOf('？', end),
        text.lastIndexOf('. ', end),
      ].filter((value) => value > start + Math.floor(LOCAL_SELECTION_BLOCK_CHARS * 0.55))
      if (candidateBreaks.length > 0) end = Math.max(...candidateBreaks) + 1
    }
    if (end <= start) end = Math.min(text.length, start + LOCAL_SELECTION_BLOCK_CHARS)
    pieces.push(text.slice(start, end))
    start = end
  }
  return pieces
}

const buildLocalSourceBlocks = (text: string): LocalSourceBlock[] => {
  const paragraphs = text
    .split(/\n{2,}/u)
    .map((item) => item.trim())
    .filter(Boolean)

  const blocks: LocalSourceBlock[] = []
  for (const paragraph of paragraphs) {
    for (const piece of splitLongBlock(paragraph)) {
      blocks.push({ index: blocks.length, text: piece })
    }
  }
  return blocks
}

const countOccurrences = (text: string, term: string) => {
  let count = 0
  let offset = 0
  while (count < 4) {
    const found = text.indexOf(term, offset)
    if (found < 0) break
    count += 1
    offset = found + Math.max(1, term.length)
  }
  return count
}

export const selectRelevantScraplingOriginalText = ({
  sourceText,
  query,
}: {
  sourceText: string
  query: string
}) => {
  if (sourceText.length < LOCAL_SELECTION_FLOOR_CHARS) return sourceText

  const terms = queryTerms(query)
  if (terms.length === 0) return sourceText

  const blocks = buildLocalSourceBlocks(sourceText)
  if (blocks.length < 2) return sourceText

  const scored = blocks.map((block) => {
    const lower = block.text.toLowerCase()
    let score = 0
    for (const term of terms) {
      const hits = countOccurrences(lower, term)
      if (hits === 0) continue
      score += hits * Math.min(6, Math.max(2, [...term].length))
    }
    return { ...block, score }
  })

  const ranked = scored
    .filter((block) => block.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)

  if (ranked.length === 0) return sourceText

  const selectedIndexes = new Set<number>()
  let selectedChars = 0

  const addBlock = (index: number) => {
    const block = blocks[index]
    if (!block || selectedIndexes.has(index)) return
    if (
      selectedIndexes.size > 0
      && selectedChars + block.text.length > LOCAL_SELECTION_TARGET_CHARS
    ) return
    selectedIndexes.add(index)
    selectedChars += block.text.length
  }

  for (const block of ranked) {
    if (selectedIndexes.size >= LOCAL_SELECTION_MAX_BLOCKS) break
    addBlock(block.index)
    if (selectedChars >= LOCAL_SELECTION_TARGET_CHARS) break
  }

  for (const block of ranked.slice(0, 3)) {
    if (selectedIndexes.size >= LOCAL_SELECTION_MAX_BLOCKS) break
    addBlock(block.index - 1)
    addBlock(block.index + 1)
  }

  if (selectedIndexes.size === 0) return sourceText

  const selected = [...selectedIndexes]
    .sort((left, right) => left - right)
    .map((index) => blocks[index]?.text ?? '')
    .filter(Boolean)

  const selectedLength = selected.reduce((sum, text) => sum + text.length, 0)
  if (selectedLength <= 0 || selectedLength / sourceText.length > 0.85) return sourceText

  return [
    '[本地原文筛选：以下均为抓取原文片段，未总结、未改写、未翻译；中间未命中的段落没有发送给模型。]',
    ...selected,
  ].join('\n\n…\n\n')
}

const selectRelevantOriginalTextWithinBudget = ({
  sourceText,
  query,
  targetChars,
}: {
  sourceText: string
  query: string
  targetChars: number
}) => {
  const terms = queryTerms(query)
  const blocks = buildLocalSourceBlocks(sourceText)
  if (terms.length === 0 || blocks.length < 2) return ''

  const scored = blocks.map((block) => {
    const lower = block.text.toLowerCase()
    let score = 0
    for (const term of terms) {
      const hits = countOccurrences(lower, term)
      if (hits === 0) continue
      score += hits * Math.min(6, Math.max(2, [...term].length))
    }
    return { ...block, score }
  })

  const ranked = scored
    .filter((block) => block.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
  if (ranked.length === 0) return ''

  const selectedIndexes = new Set<number>()
  let selectedChars = 0
  const addBlock = (index: number) => {
    const block = blocks[index]
    if (!block || selectedIndexes.has(index)) return
    if (selectedIndexes.size > 0 && selectedChars + block.text.length > targetChars) return
    selectedIndexes.add(index)
    selectedChars += block.text.length
  }

  for (const block of ranked) {
    addBlock(block.index)
    if (selectedChars >= targetChars) break
  }
  for (const block of ranked.slice(0, 2)) {
    if (selectedChars >= targetChars) break
    addBlock(block.index - 1)
    addBlock(block.index + 1)
  }

  return [...selectedIndexes]
    .sort((left, right) => left - right)
    .map((index) => blocks[index]?.text ?? '')
    .filter(Boolean)
    .join('\n\n…\n\n')
}

const deterministicHeadTail = (sourceText: string, maxChars: number) => {
  if (sourceText.length <= maxChars) return sourceText
  const marker = '\n\n…[中间内容已本地截断]…\n\n'
  const available = Math.max(0, maxChars - marker.length)
  const headChars = Math.ceil(available * 0.72)
  const tailChars = available - headChars
  return `${sourceText.slice(0, headChars)}${marker}${sourceText.slice(-tailChars)}`
}

export const limitExternalMcpOriginalText = ({
  sourceText,
  query,
  maxChars = EXTERNAL_MCP_RESULT_MAX_CHARS,
}: {
  sourceText: string
  query: string
  maxChars?: number
}) => {
  const dehydrated = dehydrateScraplingText(sourceText)
  if (dehydrated.length <= maxChars) return dehydrated

  const header = '[本地原文脱水：保留原文，不总结、不改写；超长结果仅保留与本轮问题最相关的原文片段。]\n'
  const targetChars = Math.max(200, Math.min(EXTERNAL_SELECTION_TARGET_CHARS, maxChars - header.length))
  const selected = selectRelevantOriginalTextWithinBudget({
    sourceText: dehydrated,
    query,
    targetChars,
  })
  const candidate = selected
    ? `${header}${selected}`
    : deterministicHeadTail(dehydrated, maxChars)

  return candidate.length <= maxChars
    ? candidate
    : deterministicHeadTail(candidate, maxChars)
}

export const isExternalMcpTool = (name: string) =>
  name.startsWith(EXTERNAL_MCP_TOOL_PREFIX)

export const isScraplingExternalTool = (name: string) =>
  name.startsWith(SCRAPLING_TOOL_PREFIX)

export const isGithubExternalTool = (name: string) =>
  name.startsWith(GITHUB_MCP_TOOL_PREFIX)

export const limitGithubMcpOriginalText = (
  sourceText: string,
  maxChars = GITHUB_MCP_RESULT_MAX_CHARS,
) => {
  if (sourceText.length <= maxChars) return sourceText
  const marker = '\n\n…[GitHub 原始结果超过 100000 字符；仅在此极端情况下保留首尾，请改用更小文件范围继续读取]…\n\n'
  const available = Math.max(0, maxChars - marker.length)
  const headChars = Math.ceil(available * 0.78)
  const tailChars = available - headChars
  return `${sourceText.slice(0, headChars)}${marker}${sourceText.slice(-tailChars)}`
}

export const maybeLimitExternalMcpToolResult = ({
  query,
  toolName,
  result,
}: {
  query: string
  toolName: string
  result: McpToolCallResult
}): McpToolCallResult => {
  if (!isExternalMcpTool(toolName)) return result
  if (isGithubExternalTool(toolName)) {
    return {
      ...result,
      text: limitGithubMcpOriginalText(result.text),
    }
  }
  return {
    ...result,
    text: limitExternalMcpOriginalText({
      sourceText: result.text,
      query,
    }),
  }
}

export const maybePrefilterScraplingToolResult = async ({
  query,
  toolName,
  sourceText,
}: {
  accessToken: string
  anonKey: string
  query: string
  toolName: string
  sourceText: string
  signal?: AbortSignal
}): Promise<McpToolCallResult> => {
  if (!isScraplingExternalTool(toolName)) {
    return { ok: true, text: sourceText }
  }

  return maybeLimitExternalMcpToolResult({
    query,
    toolName,
    result: { ok: true, text: sourceText },
  })
}
