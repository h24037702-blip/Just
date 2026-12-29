import type { McpToolDefinition } from './mcpTools'

export const EXTERNAL_MCP_ROUTER_TOOL_NAME = 'external_mcp_router'

const EXTERNAL_MCP_ROUTER_HINTS: Record<string, string> = {
  brightdata: 'public web search/scraping and remote browser extraction; prefer for JS-heavy, anti-bot, or ordinary-fetch/Scrapling failures',
  scrapling: 'general-purpose page extraction and browser rendering',
  veyr_gateway: 'low-cost Veyr source gateway for public pages and structured sources',
  bilibili: 'read-only Bilibili comments/subtitles/danmaku/video info. Veyr applies the local hard-filter policy to comments and danmaku. On upstream failure or a small filtered result, keep the partial evidence and do not repeatedly retry the same tool in this user turn',
  fantasygrounds: 'Fantasy Grounds Unity table state and actions; use for Veyr-owned player character only, respect FG permission dialogs for writes',
}

const externalToolSlug = (name: string) => {
  const match = /^ext_(.+?)__/u.exec(name)
  return match?.[1] ?? ''
}

export type ExternalMcpRouterEntry = {
  slug: string
  label: string
  hint: string | null
}

export const listExternalMcpRouterEntries = (
  tools: McpToolDefinition[],
): ExternalMcpRouterEntry[] => {
  const serverEntries = new Map<string, string>()
  for (const tool of tools) {
    const slug = externalToolSlug(tool.function.name)
    if (!slug || slug === 'veyr_gateway' || slug === 'home' || serverEntries.has(slug)) continue
    const label = /^\[External MCP: ([^\]]+)\]/u.exec(tool.function.description ?? '')?.[1] ?? slug
    serverEntries.set(slug, label)
  }
  return [...serverEntries]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([slug, label]) => ({
      slug,
      label,
      hint: EXTERNAL_MCP_ROUTER_HINTS[slug] ?? null,
    }))
}

export const buildExternalMcpRouterCatalog = (
  tools: McpToolDefinition[],
): string | null => {
  const entries = listExternalMcpRouterEntries(tools)
  if (entries.length === 0) return null
  return [
    '[EXTERNAL MCP CATALOG]',
    'Enabled External MCP servers for this user turn:',
    ...entries.map((entry) =>
      `- ${entry.slug} (${entry.label})${entry.hint ? `: ${entry.hint}` : ''}`),
    'Use external_mcp_router with one server_slug from this catalog. The router only opens that server; a real server tool must run afterward.',
    '[/EXTERNAL MCP CATALOG]',
  ].join('\n')
}

// The router schema is deliberately invariant. Enabled server names live in a
// turn-local catalog so changing External MCP configuration does not rewrite the
// upstream tool schema and invalidate an otherwise reusable prompt prefix.
export const createExternalMcpRouterTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: EXTERNAL_MCP_ROUTER_TOOL_NAME,
    description: 'Open one enabled External MCP server for this user turn. Choose server_slug from the turn-local External MCP catalog; the selected server real tools become available on the next internal tool round.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        server_slug: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          pattern: '^[a-z0-9][a-z0-9_-]{0,63}$',
          description: 'Enabled External MCP server slug from the turn-local catalog.',
        },
        reason: { type: 'string', maxLength: 160, description: 'Brief reason this external server is needed.' },
      },
      required: ['server_slug'],
    },
  },
})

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
