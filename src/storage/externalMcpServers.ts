import { buildEdgeAuthHeaders } from '../lib/edgeAuth'
import { clearExternalMcpCircuitHint, externalMcpEndpoint, invalidateMcpToolsCache } from '../lib/mcpTools'
import { supabase } from '../supabase/client'

export type ExternalMcpServer = {
  id: string
  name: string
  slug: string
  endpointUrl: string
  enabled: boolean
  createdAt: string
  updatedAt: string
}

export type ExternalMcpServerDraft = {
  id?: string | null
  name: string
  slug: string
  endpointUrl: string
  enabled: boolean
  credentialHeader?: 'Authorization' | 'X-API-Key' | 'X-Auth-Token'
  credentialValue?: string
  clearCredential?: boolean
}

const normalizeRow = (row: {
  id: string
  name: string
  slug: string
  endpoint_url: string
  enabled: boolean
  created_at: string
  updated_at: string
}): ExternalMcpServer => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  endpointUrl: row.endpoint_url,
  enabled: row.enabled,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

export const listExternalMcpServers = async (): Promise<ExternalMcpServer[]> => {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('veyr_external_mcp_servers')
    .select('id,name,slug,endpoint_url,enabled,created_at,updated_at')
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []).map(normalizeRow)
}

export const saveExternalMcpServer = async (
  draft: ExternalMcpServerDraft,
): Promise<ExternalMcpServer> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const slug = draft.slug.trim().toLowerCase()
  const endpointUrl = draft.endpointUrl.trim()
  if (slug === 'brightdata') {
    let endpoint: URL
    try {
      endpoint = new URL(endpointUrl)
    } catch {
      throw new Error('Bright Data MCP Endpoint 不是有效 URL')
    }
    if (endpoint.protocol !== 'https:' || endpoint.hostname.toLowerCase() !== 'mcp.brightdata.com' || endpoint.pathname !== '/mcp') {
      throw new Error('Bright Data MCP 只允许官方 https://mcp.brightdata.com/mcp endpoint')
    }
    if (endpoint.searchParams.has('token')) {
      throw new Error('Bright Data token 不能写进公开 Endpoint；请填在私密 API Token 输入框。')
    }
  }
  const nullableId = draft.id ?? null
  const { data, error } = await supabase.rpc('veyr_external_mcp_upsert', {
    // Postgres intentionally accepts NULL here to create a new server; generated RPC Args omit that nullability.
    p_id: nullableId as unknown as string,
    p_name: draft.name.trim(),
    p_slug: slug,
    p_endpoint_url: endpointUrl,
    p_enabled: draft.enabled,
    p_header_name: slug === 'brightdata' ? 'X-Auth-Token' : draft.credentialHeader,
    p_header_value: draft.credentialValue?.trim() || undefined,
    p_clear_credential: draft.clearCredential === true,
  })
  if (error) throw error
  invalidateMcpToolsCache()
  return normalizeRow(data)
}

export const deleteExternalMcpServer = async (id: string) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const { data, error } = await supabase.rpc('veyr_external_mcp_delete', { p_id: id })
  if (error) throw error
  invalidateMcpToolsCache()
  return data
}

const explainExternalMcpProbeError = (message: string | null | undefined): string | null => {
  if (!message) return null
  const normalized = message.toLowerCase()
  if (normalized.includes('bright data') && (normalized.includes('401') || normalized.includes('403') || normalized.includes('api token'))) {
    return 'Bright Data MCP 拒绝了凭据。请确认 Settings → External MCP Registry 中的 Bright Data API Token 有效；Token 只填私密凭据框，不要写进 Endpoint。'
  }
  if (
    normalized.includes('application not found')
    || (normalized.includes('initialize http 404') && normalized.includes('railway'))
  ) {
    return '远程地址没有指向正在运行的 Railway 服务。请在 Railway 当前 Gateway 服务 → Settings → Networking 重新生成或确认 Public Domain，再把这里的 Endpoint 改成“新域名/mcp”。Gateway 代码里的 /mcp 已存在，原 GATEWAY_TOKEN 可以继续使用。'
  }
  if (normalized.includes('initialize http 404')) {
    return '远程 MCP 地址返回 404。请确认 Endpoint 指向实际 MCP 路径；Veyr Source Gateway 应以 /mcp 结尾。'
  }
  if (normalized.includes('unauthorized') || normalized.includes('http 401')) {
    return '远程 MCP 拒绝了凭据。请检查 Authorization 是否为 Bearer + 空格 + GATEWAY_TOKEN。'
  }
  if (normalized.includes('http 502') || normalized.includes('failed to respond')) {
    return '远程服务域名存在，但应用没有正常响应。请检查部署状态、监听端口和健康检查。'
  }
  return message
}

export const probeExternalMcpServer = async (id: string) => {
  const authHeaders = await buildEdgeAuthHeaders()
  if (!authHeaders) throw new Error('External MCP 测试失败：登录状态或 Supabase API Key 不可用')
  const endpoint = externalMcpEndpoint()
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ action: 'probe', server_id: id }),
    signal: AbortSignal.timeout(30_000),
  })
  const data = await response.json().catch(() => null) as {
    servers?: Array<{
      status: 'ok' | 'error' | 'offline_degraded'
      tools: Array<{ name?: string }>
      error: string | null
      retry_at?: number | null
    }>
    error?: string
  } | null
  if (!response.ok) {
    throw new Error(`External MCP 测试失败 (HTTP ${response.status})：${data?.error ?? response.statusText ?? '未知错误'}`)
  }
  const server = Array.isArray(data?.servers) ? data.servers[0] : null
  if (!server) throw new Error('External MCP 测试没有返回 server 结果')
  if (server.status === 'ok') clearExternalMcpCircuitHint(id)
  return {
    ...server,
    error: explainExternalMcpProbeError(server.error),
  }
}
