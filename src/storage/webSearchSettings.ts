import { supabase } from '../supabase/client'

export type WebSearchProvider = 'brave' | 'tavily' | 'exa' | 'duckduckgo'

export type WebSearchSettings = {
  enabled: boolean
  provider: WebSearchProvider
  maxResults: number
  apiKey: string
}

const DEFAULT_SETTINGS: WebSearchSettings = {
  enabled: false,
  provider: 'brave',
  maxResults: 5,
  apiKey: '',
}

const normalizeProvider = (value: unknown): WebSearchProvider =>
  value === 'tavily' || value === 'exa' || value === 'duckduckgo' ? value : 'brave'

// The release schema is ahead of the generated Database type snapshot; keep this compatibility cast isolated here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

export const fetchWebSearchSettings = async (userId: string): Promise<WebSearchSettings> => {
  if (!supabase) return DEFAULT_SETTINGS
  const { data, error } = await db()
    .from('veyr_web_search_settings')
    .select('enabled,provider,max_results,api_key')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  if (!data) return DEFAULT_SETTINGS
  return {
    enabled: data.enabled === true,
    provider: normalizeProvider(data.provider),
    maxResults: Math.min(Math.max(Number(data.max_results ?? 5), 1), 10),
    apiKey: typeof data.api_key === 'string' ? data.api_key : '',
  }
}

export const saveWebSearchSettings = async (
  userId: string,
  settings: WebSearchSettings,
): Promise<WebSearchSettings> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const maxResults = Math.min(Math.max(Math.trunc(settings.maxResults || 5), 1), 10)
  const payload = {
    user_id: userId,
    enabled: settings.enabled,
    provider: settings.provider,
    max_results: maxResults,
    api_key: settings.apiKey.trim(),
    updated_at: new Date().toISOString(),
  }
  const { data, error } = await db()
    .from('veyr_web_search_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select('enabled,provider,max_results,api_key')
    .single()
  if (error) throw error
  return {
    enabled: data.enabled === true,
    provider: normalizeProvider(data.provider),
    maxResults: Math.min(Math.max(Number(data.max_results ?? maxResults), 1), 10),
    apiKey: typeof data.api_key === 'string' ? data.api_key : settings.apiKey.trim(),
  }
}

export const webSearchSecretName = (provider: WebSearchProvider) => {
  if (provider === 'tavily') return 'TAVILY_API_KEY'
  if (provider === 'exa') return 'EXA_API_KEY'
  if (provider === 'duckduckgo') return null
  return 'BRAVE_SEARCH_API_KEY'
}
