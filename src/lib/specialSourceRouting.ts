import type { McpToolDefinition } from './mcpTools'

export const SPECIAL_SOURCE_ROUTER_TOOL_NAME = 'special_source_router'

export type SpecialSource = 'academic'

export const SPECIAL_SOURCE_TOOL_NAMES: Record<SpecialSource, ReadonlySet<string>> = {
  academic: new Set(['academic_search']),
}

export const createSpecialSourceRouterTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: SPECIAL_SOURCE_ROUTER_TOOL_NAME,
    description: '在普通 Web Search 不够合适时，按需开启一个精选专业来源。当前仅提供 academic 学术来源；下一轮才会开放真实来源工具。',
    parameters: {
      type: 'object',
      properties: {
        source: {
          type: 'string',
          enum: ['academic'],
          description: 'academic=学术论文与引用元数据',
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
      source: parsed.source === 'academic' ? 'academic' : null,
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
