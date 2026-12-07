import type { McpToolDefinition } from './mcpTools'

export const EXTERNAL_MCP_ROUTER_TOOL_NAME = 'external_mcp_router'

const EXTERNAL_MCP_ROUTER_HINTS: Record<string, string> = {
  brightdata: 'public web search/scraping and remote browser extraction; prefer for JS-heavy, anti-bot, or ordinary-fetch/Scrapling failures',
  scrapling: 'general-purpose page extraction and browser rendering',
  veyr_gateway: 'low-cost Veyr source gateway for public pages and structured sources',
  fantasygrounds: 'Fantasy Grounds Unity table state and actions; use for Veyr-owned player character only, respect FG permission dialogs for writes',
}

const externalToolSlug = (name: string) => {
  const match = /^ext_(.+?)__/u.exec(name)
  return match?.[1] ?? ''
}

export const createExternalMcpRouterTool = (
  tools: McpToolDefinition[],
): McpToolDefinition | null => {
  const serverEntries = new Map<string, string>()
  for (const tool of tools) {
    const slug = externalToolSlug(tool.function.name)
    if (!slug || slug === 'veyr_gateway' || serverEntries.has(slug)) continue
    const label = /^\[External MCP: ([^\]]+)\]/u.exec(tool.function.description ?? '')?.[1] ?? slug
    serverEntries.set(slug, label)
  }
  if (serverEntries.size === 0) return null
  return {
    type: 'function',
    function: {
      name: EXTERNAL_MCP_ROUTER_TOOL_NAME,
      description: `Open one enabled External MCP server for this turn. Available servers: ${[...serverEntries].map(([slug, label]) => {
        const hint = EXTERNAL_MCP_ROUTER_HINTS[slug]
        return `${slug} (${label})${hint ? `: ${hint}` : ''}`
      }).join(', ')}. Call only when that server is relevant; its real tools become available on the next internal tool round within the same user turn.`,
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          server_slug: { type: 'string', enum: [...serverEntries.keys()] },
          reason: { type: 'string', description: 'Brief reason this external server is needed.' },
        },
        required: ['server_slug'],
      },
    },
  }
}

export const parseExternalMcpRouterArguments = (argumentsText: string) => {
  try {
    const parsed = JSON.parse(argumentsText || '{}') as { server_slug?: unknown; reason?: unknown }
    return {
      serverSlug: typeof parsed.server_slug === 'string' ? parsed.server_slug.trim().toLowerCase() : '',
      reason: typeof parsed.reason === 'string' ? parsed.reason.trim() : '',
    }
  } catch {
    return { serverSlug: '', reason: '' }
  }
}

export const selectExternalMcpServerTools = (
  tools: McpToolDefinition[],
  serverSlug: string,
) => tools.filter((tool) => externalToolSlug(tool.function.name) === serverSlug)
