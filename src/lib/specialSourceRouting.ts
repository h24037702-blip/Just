import type { McpToolDefinition } from './mcpTools'

export const SPECIAL_SOURCE_ROUTER_TOOL_NAME = 'special_source_router'

export type SpecialSource = 'academic' | 'ao3'

export const SPECIAL_SOURCE_TOOL_NAMES: Record<SpecialSource, ReadonlySet<string>> = {
  academic: new Set(['academic_search']),
  ao3: new Set(['ao3_search', 'ao3_tag', 'ao3_read']),
}


const ACADEMIC_INTENT_RE =
  /(?:\bdoi\b|\barxiv\b|\bpubmed\b|\bopenalex\b|\bcrossref\b|论文|文献|学术|期刊|研究(?:显示|表明|发现|论文|资料)|引用(?:元数据|文献)|原始研究)/iu
const AO3_INTENT_RE =
  /(?:\bao3\b|archive\s+of\s+our\s+own|同人(?:文|作品|标签|tag)?|kudos|relationship\s+tag|canonical\s+tag|粮(?:食|文)?)/iu

export const inferSpecialSourceFromText = (text: string): SpecialSource | null => {
  const academic = ACADEMIC_INTENT_RE.test(text)
  const ao3 = AO3_INTENT_RE.test(text)
  if (academic === ao3) return null
  return academic ? 'academic' : 'ao3'
}

export const createSpecialSourceRouterTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: SPECIAL_SOURCE_ROUTER_TOOL_NAME,
    description: '按需开启一个精选专业来源。academic=学术论文；ao3=Archive of Our Own 同人作品与标签。精选来源与普通 Web Search 独立；选中来源后，在同一用户回合的下一次内部调用开放该来源的真实工具。',
    parameters: {
      type: 'object',
      properties: {
        source: {
          type: 'string',
          enum: ['academic', 'ao3'],
          description: 'academic=学术论文与引用元数据；ao3=AO3 同人作品、canonical 标签与正文读取',
        },
        reason: {
          type: 'string',
          maxLength: 160,
          description: '为什么普通 Web Search 不足、需要这个专门来源；简短说明即可',
        },
      },
      required: ['source'],
      additionalProperties: false,
    },
  },
})

export const parseSpecialSourceRouterArguments = (argumentsText: string): {
  source: SpecialSource | null
  reason: string
} => {
  try {
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as { source?: unknown; reason?: unknown }
      : {}
    return {
      source: parsed.source === 'academic' || parsed.source === 'ao3' ? parsed.source : null,
      reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 160) : '',
    }
  } catch {
    return { source: null, reason: '' }
  }
}

export const selectSpecialSourceTools = (
  tools: McpToolDefinition[],
  source: SpecialSource,
) => tools.filter((tool) => SPECIAL_SOURCE_TOOL_NAMES[source].has(tool.function.name))
