import { supabase } from '../supabase/client'

export type WebSearchProvider = 'brave' | 'tavily' | 'exa' | 'duckduckgo' | 'keenable' | 'serpapi'
export type WebSearchKeyMap = Partial<Record<WebSearchProvider, string>>

export type WebSearchSettings = {
  enabled: boolean
  provider: WebSearchProvider
  maxResults: number
  apiKey: string
  apiKeys: WebSearchKeyMap
}

const DEFAULT_SETTINGS: WebSearchSettings = {
  enabled: false,
  provider: 'keenable',
  maxResults: 5,
  apiKey: '',
  apiKeys: {},
}

const normalizeProvider = (value: unknown): WebSearchProvider =>
  value === 'tavily' || value === 'exa' || value === 'duckduckgo' || value === 'keenable' || value === 'serpapi' || value === 'brave' ? value : 'keenable'

const normalizeKeys = (value: unknown): WebSearchKeyMap => {
  const keys: WebSearchKeyMap = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return keys
  const row = value as Record<string, unknown>
  for (const name of ['brave', 'tavily', 'exa', 'keenable', 'serpapi'] as const) {
    const key = row[name]
    if (typeof key === 'string' && key.trim()) keys[name] = key.trim()
  }
  return keys
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any
const SETTINGS_FIELDS = 'enabled,provider,max_results,api_key,api_keys'

const fromRow = (data: Record<string, unknown>): WebSearchSettings => {
  const provider = normalizeProvider(data.provider)
  const apiKeys = normalizeKeys(data.api_keys)
  if (provider !== 'duckduckgo' && !(provider in apiKeys) && typeof data.api_key === 'string' && data.api_key.trim()) apiKeys[provider] = data.api_key.trim()
  return {
    enabled: data.enabled === true,
    provider,
    maxResults: Math.min(Math.max(Number(data.max_results ?? 5), 1), 10),
    apiKey: apiKeys[provider] ?? '',
    apiKeys,
  }
}

export const fetchWebSearchSettings = async (userId: string): Promise<WebSearchSettings> => {
  if (!supabase) return { ...DEFAULT_SETTINGS, apiKeys: {} }
  const { data, error } = await db().from('veyr_web_search_settings')
    .select(SETTINGS_FIELDS).eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data ? fromRow(data) : { ...DEFAULT_SETTINGS, apiKeys: {} }
}

export const saveWebSearchSettings = async (userId: string, settings: WebSearchSettings): Promise<WebSearchSettings> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const maxResults = Math.min(Math.max(Math.trunc(settings.maxResults || 5), 1), 10)
  const apiKeys = normalizeKeys({ ...settings.apiKeys, [settings.provider]: settings.apiKey })
  const payload = {
    user_id: userId,
    enabled: settings.enabled,
    provider: settings.provider,
    max_results: maxResults,
    api_key: apiKeys[settings.provider] ?? '',
    api_keys: apiKeys,
    updated_at: new Date().toISOString(),
  }
  const { data, error } = await db().from('veyr_web_search_settings')
    .upsert(payload, { onConflict: 'user_id', defaultToNull: false })
    .select(SETTINGS_FIELDS).single()
  if (error) throw error
  return fromRow(data)
}

// This control reads only the preference; it never loads provider credentials into chat.
export const fetchWebResearchSourcePreference = async (userId: string): Promise<boolean> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const { data, error } = await db().from('veyr_web_search_settings')
    .select('research_sources_only').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data?.research_sources_only === true
}

export const saveWebResearchSourcePreference = async (userId: string, enabled: boolean): Promise<boolean> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const patch = { research_sources_only: enabled, updated_at: new Date().toISOString() }
  const { data, error } = await db().from('veyr_web_search_settings')
    .update(patch).eq('user_id', userId).select('research_sources_only').maybeSingle()
  if (error) throw error
  if (data) return data.research_sources_only === true
  // First use: create a default-disabled settings row without altering another row's keys.
  const inserted = await db().from('veyr_web_search_settings')
    .insert({ user_id: userId, ...patch }).select('research_sources_only').single()
  if (inserted.error) throw inserted.error
  return inserted.data?.research_sources_only === true
}

export const webSearchSecretName = (provider: WebSearchProvider) => {
  if (provider === 'tavily') return 'TAVILY_API_KEY'
  if (provider === 'exa') return 'EXA_API_KEY'
  if (provider === 'keenable') return 'KEENABLE_API_KEY'
  if (provider === 'serpapi') return 'SERPAPI_API_KEY'
  if (provider === 'duckduckgo') return null
  return 'BRAVE_SEARCH_API_KEY'
}
