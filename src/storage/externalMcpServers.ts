import { invalidateMcpToolsCache } from '../lib/mcpTools'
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
  const { data, error } = await supabase.rpc('veyr_external_mcp_upsert', {
    p_id: draft.id ?? null,
    p_name: draft.name.trim(),
    p_slug: draft.slug.trim().toLowerCase(),
    p_endpoint_url: draft.endpointUrl.trim(),
    p_enabled: draft.enabled,
    p_header_name: draft.credentialHeader ?? null,
    p_header_value: draft.credentialValue?.trim() || null,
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

export const probeExternalMcpServer = async (id: string) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const { data, error } = await supabase.functions.invoke('veyr-external-mcp-proxy', {
    body: { action: 'probe', server_id: id },
  })
  if (error) throw error
  const server = Array.isArray(data?.servers) ? data.servers[0] : null
  if (!server) throw new Error('External MCP 测试没有返回 server 结果')
  return server as { status: 'ok' | 'error'; tools: Array<{ name?: string }>; error: string | null }
}
