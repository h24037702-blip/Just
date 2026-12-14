import type { McpToolDefinition } from './mcpTools'

export const MEMORY_SEARCH_TOOL_NAME = 'search_memory'

export const createMemorySearchTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: MEMORY_SEARCH_TOOL_NAME,
    description:
      '主动读取 Veyr 长期 Memory。当当前自动注入的记忆不够回答问题时使用。若已知相关记忆组的 group_id，优先传 group_id 继续查该组；只有问题明显跨线或不知道组时才做全库搜索。结果会优先提供当前工具上下文里尚未读过的相关记忆，但仍可能重复返回最关键证据。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: {
          type: 'string',
          description: '要在长期 Memory 中查找的具体信息。应包含当前要找的人物/事项与关键关系。',
        },
        group_id: {
          type: 'string',
          description: '可选。已知相关记忆组时传入该 group_id，只在该组内继续搜索。',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 8,
          description: '返回条数。通常 3～5 条足够。',
        },
      },
      required: ['query'],
    },
  },
})
