import { supabase } from '../supabase/client'

export type WebSearchProvider = 'brave' | 'tavily'

export type WebSearchSettings = {
  enabled: boolean
  provider: WebSearchProvider
  maxResults: number
}

const DEFAULT_SETTINGS: WebSearchSettings = {
  enabled: false,
  provider: 'brave',
  maxResults: 5,
}

// The release schema is ahead of the generated Database type snapshot; keep this compatibility cast isolated here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

export const fetchWebSearchSettings = async (userId: string): Promise<WebSearchSettings> => {
  if (!supabase) return DEFAULT_SETTINGS
  const { data, error } = await db()
    .from('veyr_web_search_settings')
    .select('enabled,provider,max_results')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  if (!data) return DEFAULT_SETTINGS
  return {
    enabled: data.enabled === true,
    provider: data.provider === 'tavily' ? 'tavily' : 'brave',
    maxResults: Math.min(Math.max(Number(data.max_results ?? 5), 1), 10),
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
    updated_at: new Date().toISOString(),
  }
  const { data, error } = await db()
    .from('veyr_web_search_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select('enabled,provider,max_results')
    .single()
  if (error) throw error
  return {
    enabled: data.enabled === true,
    provider: data.provider === 'tavily' ? 'tavily' : 'brave',
    maxResults: Math.min(Math.max(Number(data.max_results ?? maxResults), 1), 10),
  }
}

export const webSearchSecretName = (provider: WebSearchProvider) =>
  provider === 'tavily' ? 'TAVILY_API_KEY' : 'BRAVE_SEARCH_API_KEY'
