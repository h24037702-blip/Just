import type { McpToolDefinition } from './mcpTools'

export const FREE_GATEWAY_SLUG = 'veyr_gateway'

export const FREE_GATEWAY_TOOL_NAMES = {
  search: 'ext_veyr_gateway__gateway_search',
  fetch: 'ext_veyr_gateway__gateway_fetch',
  resolve: 'ext_veyr_gateway__gateway_resolve',
  source: 'ext_veyr_gateway__gateway_source',
} as const

export type FreeGatewayToolName =
  (typeof FREE_GATEWAY_TOOL_NAMES)[keyof typeof FREE_GATEWAY_TOOL_NAMES]

const ORIGINAL_TOOL_BY_NAME: Record<FreeGatewayToolName, string> = {
  [FREE_GATEWAY_TOOL_NAMES.search]: 'gateway_search',
  [FREE_GATEWAY_TOOL_NAMES.fetch]: 'gateway_fetch',
  [FREE_GATEWAY_TOOL_NAMES.resolve]: 'gateway_resolve',
  [FREE_GATEWAY_TOOL_NAMES.source]: 'gateway_source',
}

export type FreeGatewayIntent = {
  toolNames: FreeGatewayToolName[]
  preferredSources: Array<'lexicanum' | 'fanlore' | 'wiktionary' | 'openalex' | 'crossref'>
  reason: string
}

const DEDICATED_MEDIA_URL_RE = /(?:bilibili\.com|b23\.tv|xiaohongshu\.com|xhslink\.com)/iu
const PUBLIC_URL_RE = /https?:\/\/[^\s<>"')\]]+/iu
const WARHAMMER_RE = /(?:\bLexicanum\b|战锤|Warhammer|Horus\s*Heresy|\b40K\b|\b30K\b)/iu
const FANLORE_RE = /(?:\bFanlore\b|同人圈|同人文化|同人社区|fandom\s+(?:history|culture|term)|ship\s+name)/iu
const WIKTIONARY_RE = /(?:\bWiktionary\b|词源|词典|词义|释义|etymolog)/iu
const ACADEMIC_METADATA_RE = /(?:\bOpenAlex\b|\bCrossref\b|\bDOI\b|文献元数据|论文(?:作者|引用|DOI|元数据)|citation\s+metadata)/iu
const STRUCTURED_RESEARCH_CUE_RE = /(?:查|搜|找|核对|验证|资料|设定|出处|来源|原文|官方|考据|研究|论文|词义|词源|是什么|是谁|为什么|何时|什么时候|怎么|如何|哪(?:个|些|里|一)|[？?])/u

export const detectFreeGatewayIntent = (text: string): FreeGatewayIntent | null => {
  const normalized = text.trim()
  if (!normalized) return null

  const hasPublicUrl = PUBLIC_URL_RE.test(normalized) && !DEDICATED_MEDIA_URL_RE.test(normalized)
  const preferredSources: FreeGatewayIntent['preferredSources'] = []
  const structuredResearchRequested = STRUCTURED_RESEARCH_CUE_RE.test(normalized)

  if (structuredResearchRequested && WARHAMMER_RE.test(normalized)) preferredSources.push('lexicanum')
  if (structuredResearchRequested && FANLORE_RE.test(normalized)) preferredSources.push('fanlore')
  if (structuredResearchRequested && WIKTIONARY_RE.test(normalized)) preferredSources.push('wiktionary')
  if (structuredResearchRequested && ACADEMIC_METADATA_RE.test(normalized)) preferredSources.push('openalex', 'crossref')

  const uniqueSources = [...new Set(preferredSources)]
  const toolNames: FreeGatewayToolName[] = []

  if (hasPublicUrl) {
    toolNames.push(FREE_GATEWAY_TOOL_NAMES.fetch, FREE_GATEWAY_TOOL_NAMES.resolve)
  }
  if (uniqueSources.length === 1) {
    toolNames.push(FREE_GATEWAY_TOOL_NAMES.source)
  } else if (uniqueSources.length > 1) {
    toolNames.push(FREE_GATEWAY_TOOL_NAMES.search, FREE_GATEWAY_TOOL_NAMES.source)
  }

  if (toolNames.length === 0) return null

  return {
    toolNames: [...new Set(toolNames)],
    preferredSources: uniqueSources,
    reason: hasPublicUrl
      ? '当前回合包含适合轻量服务端读取的公开 URL 或固定结构化来源。'
      : '当前回合明确命中 Free Gate 的固定结构化来源。',
  }
}

const TOOL_DEFINITIONS: Record<FreeGatewayToolName, McpToolDefinition> = {
  [FREE_GATEWAY_TOOL_NAMES.search]: {
    type: 'function',
    function: {
      name: FREE_GATEWAY_TOOL_NAMES.search,
      description: 'Free Gate structured-source fan-out. Query only Lexicanum, Fanlore, Wiktionary, OpenAlex, and Crossref. Returns source text/metadata without LLM summarization.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', minLength: 1, maxLength: 300 },
          sources: {
            type: 'array',
            items: { type: 'string', enum: ['lexicanum', 'fanlore', 'wiktionary', 'openalex', 'crossref'] },
            maxItems: 5,
          },
          limit: { type: 'integer', minimum: 1, maximum: 10, default: 4 },
        },
        required: ['query'],
      },
    },
  },
  [FREE_GATEWAY_TOOL_NAMES.fetch]: {
    type: 'function',
    function: {
      name: FREE_GATEWAY_TOOL_NAMES.fetch,
      description: 'Free Gate lightweight public-page reader. Strips page chrome/tracking and returns cleaned original text or query-matched original passages. No LLM summary. Use dedicated Bilibili/Xiaohongshu readers for those sites.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          url: { type: 'string', minLength: 8 },
          query: { type: 'string', maxLength: 500 },
          max_chars: { type: 'integer', minimum: 1000, maximum: 30000, default: 12000 },
          passage_chars: { type: 'integer', minimum: 500, maximum: 4000, default: 1800 },
          max_passages: { type: 'integer', minimum: 1, maximum: 12, default: 6 },
        },
        required: ['url'],
      },
    },
  },
  [FREE_GATEWAY_TOOL_NAMES.resolve]: {
    type: 'function',
    function: {
      name: FREE_GATEWAY_TOOL_NAMES.resolve,
      description: 'Free Gate URL resolver. Expands a public URL, removes common tracking parameters, follows redirects, and returns the canonical URL when present. Use dedicated Bilibili/Xiaohongshu readers for those sites.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          url: { type: 'string', minLength: 8 },
        },
        required: ['url'],
      },
    },
  },
  [FREE_GATEWAY_TOOL_NAMES.source]: {
    type: 'function',
    function: {
      name: FREE_GATEWAY_TOOL_NAMES.source,
      description: 'Free Gate single structured source lookup. Sources are lexicanum, fanlore, wiktionary, openalex, crossref. Prefer this when the desired source is already clear.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'string', enum: ['lexicanum', 'fanlore', 'wiktionary', 'openalex', 'crossref'] },
          query: { type: 'string', minLength: 1, maxLength: 300 },
          limit: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
        },
        required: ['source', 'query'],
      },
    },
  },
}

export const selectFreeGatewayTools = (intent: FreeGatewayIntent | null): McpToolDefinition[] =>
  intent ? intent.toolNames.map((name) => TOOL_DEFINITIONS[name]) : []

export const freeGatewayOriginalToolName = (name: string): string | null =>
  (ORIGINAL_TOOL_BY_NAME as Record<string, string>)[name] ?? null

export const isFreeGatewayToolName = (name: string): name is FreeGatewayToolName =>
  Boolean((ORIGINAL_TOOL_BY_NAME as Record<string, string>)[name])

// Stable contract, exposed only when the enabled registry entry is present.
export const listConfiguredFreeGatewayTools = (): McpToolDefinition[] => Object.values(TOOL_DEFINITIONS)
