import type { McpToolDefinition } from './mcpTools'

export const SPECIAL_SOURCE_ROUTER_TOOL_NAME = 'special_source_router'

export type SpecialSource = 'academic' | 'ao3'

export const SPECIAL_SOURCE_TOOL_NAMES: Record<SpecialSource, ReadonlySet<string>> = {
  academic: new Set(['academic_search']),
  ao3: new Set(['ao3_search', 'ao3_tag', 'ao3_read']),
}

export const createSpecialSourceRouterTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: SPECIAL_SOURCE_ROUTER_TOOL_NAME,
    description: '按需开启一个精选专业来源。academic=学术论文；ao3=Archive of Our Own 同人作品与标签。精选来源与普通 Web Search 独立，下一轮才开放该来源的真实工具。',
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
