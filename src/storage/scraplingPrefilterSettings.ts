import { supabase } from '../supabase/client'

export type ScraplingPrefilterStrategy = 'round_robin' | 'failover'
export type ScraplingPrefilterFailureMode = 'bypass' | 'stop'

export type ScraplingPrefilterCandidate = {
  providerId: string
  modelId: string
}

export type ScraplingPrefilterSettings = {
  enabled: boolean
  strategy: ScraplingPrefilterStrategy
  failureMode: ScraplingPrefilterFailureMode
  minChars: number
  candidates: ScraplingPrefilterCandidate[]
}

export const DEFAULT_SCRAPLING_PREFILTER_SETTINGS: ScraplingPrefilterSettings = {
  enabled: false,
  strategy: 'round_robin',
  failureMode: 'bypass',
  minChars: 32_000,
  candidates: [],
}

// Additive release tables can briefly lead generated database.types.ts.
// Keep the compatibility cast isolated to this storage boundary until the
// remote release regenerates types from the actual schema.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

const normalizeCandidates = (value: unknown): ScraplingPrefilterCandidate[] => {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: ScraplingPrefilterCandidate[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const row = raw as Record<string, unknown>
    const providerId = typeof row.provider_id === 'string' ? row.provider_id.trim() : ''
    const modelId = typeof row.model_id === 'string' ? row.model_id.trim() : ''
    const key = providerId + ':' + modelId
    if (!providerId || !modelId || seen.has(key)) continue
    seen.add(key)
    result.push({ providerId, modelId })
  }
  return result
}

export const fetchScraplingPrefilterSettings = async (
  userId: string,
): Promise<ScraplingPrefilterSettings> => {
  if (!supabase) return DEFAULT_SCRAPLING_PREFILTER_SETTINGS
  const { data, error } = await db()
    .from('veyr_scrapling_prefilter_settings')
    .select('enabled,strategy,failure_mode,min_chars,candidates')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data) return DEFAULT_SCRAPLING_PREFILTER_SETTINGS

  return {
    enabled: data.enabled === true,
    strategy: data.strategy === 'failover' ? 'failover' : 'round_robin',
    failureMode: data.failure_mode === 'stop' ? 'stop' : 'bypass',
    minChars: Number.isFinite(Number(data.min_chars))
      ? Math.min(500_000, Math.max(8_000, Number(data.min_chars)))
      : DEFAULT_SCRAPLING_PREFILTER_SETTINGS.minChars,
    candidates: normalizeCandidates(data.candidates),
  }
}

export const saveScraplingPrefilterSettings = async (
  userId: string,
  settings: ScraplingPrefilterSettings,
): Promise<void> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const candidates = normalizeCandidates(
    settings.candidates.map((candidate) => ({
      provider_id: candidate.providerId,
      model_id: candidate.modelId,
    })),
  )
  if (settings.enabled && candidates.length < 2) {
    throw new Error('启用轮换预过滤时至少选择两个候选模型。')
  }

  const payload = {
    user_id: userId,
    enabled: settings.enabled,
    strategy: settings.strategy,
    failure_mode: settings.failureMode,
    min_chars: Math.min(500_000, Math.max(8_000, Math.floor(settings.minChars || 32_000))),
    candidates: candidates.map((candidate) => ({
      provider_id: candidate.providerId,
      model_id: candidate.modelId,
    })),
    updated_at: new Date().toISOString(),
  }

  const { error } = await db()
    .from('veyr_scrapling_prefilter_settings')
    .upsert(payload, { onConflict: 'user_id' })
  if (error) throw error
}
