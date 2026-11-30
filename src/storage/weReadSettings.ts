import { buildEdgeAuthHeaders } from '../lib/edgeAuth'
import { invalidateMcpToolsCache } from '../lib/mcpTools'

export type WeReadSettings = {
  enabled: boolean
  keyConfigured: boolean
  updatedAt: string | null
  skillVersion: string | null
}

const endpoint = () => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/veyr-weread-mcp`

const request = async (body: Record<string, unknown>) => {
  const authHeaders = await buildEdgeAuthHeaders()
  if (!authHeaders) throw new Error('微信读书设置失败：登录状态或 Supabase API Key 不可用')
  const response = await fetch(endpoint(), {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!response.ok) {
    throw new Error(typeof payload?.error === 'string' ? payload.error : `微信读书请求失败（HTTP ${response.status}）`)
  }
  return payload ?? {}
}

export const fetchWeReadSettings = async (): Promise<WeReadSettings> => {
  const payload = await request({ action: 'settings_get' })
  return {
    enabled: payload.enabled === true,
    keyConfigured: payload.keyConfigured === true,
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : null,
    skillVersion: typeof payload.skillVersion === 'string' ? payload.skillVersion : null,
  }
}

export const saveWeReadSettings = async (input: {
  enabled: boolean
  apiKey?: string
  clearKey?: boolean
}): Promise<WeReadSettings> => {
  const payload = await request({
    action: 'settings_save',
    enabled: input.enabled,
    ...(input.apiKey?.trim() ? { api_key: input.apiKey.trim() } : {}),
    clear_key: input.clearKey === true,
  })
  invalidateMcpToolsCache()
  return {
    enabled: payload.enabled === true,
    keyConfigured: payload.keyConfigured === true,
    updatedAt: null,
    skillVersion: null,
  }
}

export const testWeReadConnection = async () => {
  return await request({ action: 'settings_test' })
}
