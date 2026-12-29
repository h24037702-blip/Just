import type { McpToolDefinition } from './mcpTools'

export const SEARCH_ROUTER_TOOL_NAME = 'search_router'
export const AUTOMATIC_SEARCH_COOLDOWN_MS = 5 * 60 * 1000

export const isLibrarySourcePhrase = (text: string) =>
  /(?:库读(?=$|\s|[《“"'‘])|库读自建章(?=$|\s|[《“"'‘]))/u.test(text)

export type SearchSource = 'web' | 'wiki' | 'library' | 'chat_archive' | 'academic' | 'ao3' | 'free_gate'
export type SearchActivationMode = 'manual' | 'automatic' | 'off'

export type AutomaticSearchIntent = {
  reason: string
  suggestedSource: SearchSource
  fingerprint: string
}

export type WebSearchFreshness = 'day' | 'week' | 'month' | 'year'

export const isCurrentRecommendationIntent = (text: string) => {
  const normalized = text.trim()
  if (!normalized) return false
  const recommendation = /(?:推荐|有哪些|哪个好|哪几个|比较|对比|替代(?:品|方案)?|类似(?:的)?|可选|选择|清单|列表|recommend|alternatives?|best\s+|which\s+)/iu.test(normalized)
  const liveProduct = /(?:服务|平台|订阅|会员|软件|应用|app|产品|工具|网站|provider|service|platform|subscription|software|app|product|tool|website)/iu.test(normalized)
  return recommendation && liveProduct
}

export const inferWebSearchFreshness = (text: string): WebSearchFreshness | null => {
  const normalized = text.trim()
  if (!normalized) return null
  if (/(?:今天|今日|当天|today|tonight)/iu.test(normalized)) return 'day'
  if (/(?:本周|这周|最近几天|近几天|刚发布|刚更新|this\s+week|past\s+few\s+days)/iu.test(normalized)) return 'week'
  if (/(?:最新|近期|最近(?:消息|新闻|更新|发布)|latest|recent(?:ly)?|this\s+month)/iu.test(normalized)) return 'month'
  if (
    isCurrentRecommendationIntent(normalized)
    || /(?:当前|现在|现价|价格|仍在(?:售|卖|提供)|还在(?:售|卖|提供)|可购买|可订阅|订阅|现行|当前版本|current|currently|still\s+(?:sold|available)|price|pricing|subscription|available\s+now)/iu.test(normalized)
  ) return 'year'
  return null
}

export const isExpandedWebResearchIntent = (text: string) =>
  /(?:深入(?:搜索|检索|查证|研究)|全面(?:搜索|检索|查证|研究)|交叉(?:搜索|检索|查证|验证)|多轮(?:搜索|检索)|多来源(?:搜索|检索|查证)|deep\s+research|comprehensive\s+(?:search|research)|cross[-\s]?check)/iu.test(text)

export const enrichWebSearchArguments = (
  argumentsText: string,
  userText: string,
) => {
  try {
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as Record<string, unknown>
      : {}
    const inferredFreshness = inferWebSearchFreshness(userText)
    const currentRecommendation = isCurrentRecommendationIntent(userText)
    if (
      inferredFreshness
      && !['day', 'week', 'month', 'year'].includes(String(parsed.freshness ?? ''))
    ) {
      parsed.freshness = inferredFreshness
    }
    if (currentRecommendation) {
      parsed.count = 10
      const query = typeof parsed.query === 'string' ? parsed.query.trim() : ''
      const currentYear = new Date().getUTCFullYear()
      if (query && !new RegExp(`\\b${currentYear}\\b`, 'u').test(query)) {
        parsed.query = `${query} ${currentYear}`
      }
    }
    return JSON.stringify(parsed)
  } catch {
    return argumentsText
  }
}

export const webSearchResultHasEvidence = (text: string) => {
  try {
    const parsed = JSON.parse(text) as { results?: unknown }
    return Array.isArray(parsed.results) && parsed.results.length > 0
  } catch {
    return false
  }
}

export const SEARCH_SOURCE_TOOL_NAMES: Record<SearchSource, ReadonlySet<string>> = {
  web: new Set(['web_search']),
  wiki: new Set(['search_wiki', 'read_wiki']),
  library: new Set(['library_list', 'library_tags', 'library_search', 'library_read', 'library_neighbors', 'library_find_in_file', 'library_toc']),
  academic: new Set(['academic_search']),
  ao3: new Set(['ao3_search', 'ao3_tag', 'ao3_read']),
  free_gate: new Set(['ext_veyr_gateway__gateway_search', 'ext_veyr_gateway__gateway_source']),
  chat_archive: new Set(['search_chat_archive', 'read_chat_context', 'list_chat_sessions']),
}

const compactFingerprint = (text: string) => text
  .toLowerCase()
  .replace(/[\s\p{P}\p{S}]+/gu, '')
  .slice(0, 180)

export const detectAutomaticSearchIntent = (text: string): AutomaticSearchIntent | null => {
  const normalized = text.trim()
  if (!normalized) return null

  const librarySourcePhrase = isLibrarySourcePhrase(normalized)
  const explicitSearch = librarySourcePhrase || /(搜索|搜一下|查一下|查查|查证|核实|联网(?:查|搜|找)|找(?:一下)?资料|找(?:一下)?出处|翻(?:一下)?.{0,10}(?:资料|文档|档案|聊天|线程|原话|记录)|给我来源|给出来源)/u.test(normalized)
  const currentInformation = /(最新|最近(?:发生|更新|发布)|今天(?:的)?(?:新闻|天气|赛程|比分|价格|汇率|政策|规定|版本|发布|更新)|刚发布|当前版本|现行(?:法律|规则|标准)|现在(?:的)?(?:价格|汇率|天气|赛程|比分|政策|规定|版本))/u.test(normalized)
  const wikiSearch = /(?:搜索|查|找).{0,8}(?:Wiki|wiki|维基|人物卡|关系卡)/u.test(normalized)
  const librarySearch = /(?:(?:搜索|查|找|翻|读|看|打开).{0,8}(?:资料库|文档|小说|档案|原文|文件)|(?:资料库|文档|小说|档案|原文|文件).{0,8}(?:搜索|查|找|翻|读|看|打开))/u.test(normalized)
  const archiveSearch = /(?:搜索|查|找|翻).{0,10}(?:以前|之前|旧聊天|旧线程|聊天记录|对话原话)/u.test(normalized)

  if (!explicitSearch && !currentInformation) return null

  const suggestedSource: SearchSource = archiveSearch
    ? 'chat_archive'
    : librarySourcePhrase || librarySearch
      ? 'library'
      : wikiSearch
        ? 'wiki'
        : 'web'
  return {
    reason: currentInformation
      ? '当前问题包含明显的时效性信息，需要检索后再回答。'
      : '用户明确要求搜索、查证或提供来源。',
    suggestedSource,
    fingerprint: compactFingerprint(normalized),
  }
}

const inferSearchSource = (text: string): SearchSource => {
  if (/(?:Wiki|wiki|维基|人物卡|关系卡)/u.test(text)) return 'wiki'
  if (/(?:资料库|文档|小说|档案|原文|文件)/u.test(text)) return 'library'
  if (/(?:以前|之前|旧聊天|旧线程|聊天记录|对话原话)/u.test(text)) return 'chat_archive'
  return 'web'
}

const UNRESOLVED_ASSISTANT_RE = /(?:无法(?:确认|确定|核实|找到)|没(?:有)?找到|找不到|信息不足|资料不足|需要(?:联网|搜索|检索|核实)|目前无法判断|我不确定)/u

export const detectRepeatedUnresolvedSearchIntent = ({
  text,
  previousUserText,
  previousAssistantText,
}: {
  text: string
  previousUserText?: string | null
  previousAssistantText?: string | null
}): AutomaticSearchIntent | null => {
  if (!previousUserText || !previousAssistantText || !UNRESOLVED_ASSISTANT_RE.test(previousAssistantText)) return null
  const current = compactFingerprint(text)
  const previous = compactFingerprint(previousUserText)
  if (current.length < 8 || previous.length < 8) return null
  const repeated = current === previous || current.includes(previous) || previous.includes(current)
  if (!repeated) return null
  return {
    reason: '上一轮明确未能确认同一问题，本轮自动开启检索继续解决。',
    suggestedSource: inferSearchSource(text),
    fingerprint: `retry:${current}`,
  }
}

export const createSearchRouterTool = (sources: SearchSource[] = ['web', 'wiki', 'library', 'chat_archive']): McpToolDefinition => ({
  type: 'function',
  function: {
    name: SEARCH_ROUTER_TOOL_NAME,
    description: sources.some(source => source === 'web' || source === 'wiki')
      ? '按需开启1～2个互补检索来源；一个来源足够时只选一个，第二来源须补充不同证据。同一用户回合的下一次内部调用开放真实工具。'
      : '深度搜索：按需开启1～2个额外来源，已开放的 Web、Wiki、资料库核心工具直接用。第二来源须补充不同证据；同一用户回合的下一次内部调用开放真实工具。',
    parameters: {
      type: 'object',
      properties: {
        sources: {
          type: 'array',
          minItems: 1,
          maxItems: 2,
          uniqueItems: true,
          items: {
            type: 'string',
            enum: sources,
          },
          description: '按优先级：library=目录/章节/文件辅助；chat_archive=旧聊天原话；academic=学术论文；ao3=同人作品/标签/正文；free_gate=固定结构化来源；web=实时网页；wiki=人物/术语/关系卡',
        },
        reason: {
          type: 'string',
          maxLength: 160,
          description: '为什么这些来源最适合当前问题；简短说明即可',
        },
      },
      required: ['sources'],
      additionalProperties: false,
    },
  },
})

export const parseSearchRouterArguments = (argumentsText: string): {
  sources: SearchSource[]
  source: SearchSource | null
  reason: string
} => {
  try {
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as { sources?: unknown; source?: unknown; reason?: unknown }
      : {}
    const rawSources = Array.isArray(parsed.sources)
      ? parsed.sources
      : typeof parsed.source === 'string'
        ? [parsed.source]
        : []
    const sources = [...new Set(rawSources)]
      .filter((value): value is SearchSource =>
        typeof value === 'string' && Object.hasOwn(SEARCH_SOURCE_TOOL_NAMES, value)
      )
      .slice(0, 2)
    return {
      sources,
      source: sources[0] ?? null,
      reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 160) : '',
    }
  } catch {
    return { sources: [], source: null, reason: '' }
  }
}

export const selectSearchSourceTools = (
  tools: McpToolDefinition[],
  source: SearchSource,
) => tools.filter((tool) => SEARCH_SOURCE_TOOL_NAMES[source].has(tool.function.name))

export const selectSearchSourcesTools = (
  tools: McpToolDefinition[],
  sources: SearchSource[],
) => {
  const allowed = new Set(sources.flatMap((source) => [...SEARCH_SOURCE_TOOL_NAMES[source]]))
  return tools.filter((tool) => allowed.has(tool.function.name))
}

export const shouldSuppressAutomaticSearch = ({
  intent,
  previous,
  now,
}: {
  intent: AutomaticSearchIntent
  previous?: { fingerprint: string; at: number } | null
  now: number
}) => Boolean(
  previous
  && previous.fingerprint === intent.fingerprint
  && now - previous.at < AUTOMATIC_SEARCH_COOLDOWN_MS,
)
