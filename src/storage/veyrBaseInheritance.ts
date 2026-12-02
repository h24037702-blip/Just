import { supabase } from '../supabase/client'
import type { Json } from '../supabase/database.types'

export type VeyrBaseSurfaceKey = 'lounge' | 'bubble'
export type VeyrBaseSurfaceSetting = { enabled: boolean; depth: number }
export type VeyrBaseInheritanceConfig = Record<VeyrBaseSurfaceKey, VeyrBaseSurfaceSetting>

export const VEYR_BASE_INHERITANCE_UPDATED_EVENT = 'veyr-base-inheritance-updated'
export const VEYR_BASE_MIN_DEPTH = 0
export const VEYR_BASE_MAX_DEPTH = 20
export const DEFAULT_VEYR_BASE_INHERITANCE: VeyrBaseInheritanceConfig = {
  lounge: { enabled: true, depth: 4 },
  bubble: { enabled: true, depth: 4 },
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const normalizeDepth = (value: unknown, fallback: number) => {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(VEYR_BASE_MAX_DEPTH, Math.max(VEYR_BASE_MIN_DEPTH, Math.floor(numeric)))
}

const normalizeSurface = (value: unknown, fallback: VeyrBaseSurfaceSetting): VeyrBaseSurfaceSetting => {
  if (!isRecord(value)) return { ...fallback }
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : fallback.enabled,
    depth: normalizeDepth(value.depth, fallback.depth),
  }
}

export const normalizeVeyrBaseInheritance = (value: unknown): VeyrBaseInheritanceConfig => {
  const root = isRecord(value) ? value : {}
  return {
    lounge: normalizeSurface(root.lounge, DEFAULT_VEYR_BASE_INHERITANCE.lounge),
    bubble: normalizeSurface(root.bubble, DEFAULT_VEYR_BASE_INHERITANCE.bubble),
  }
}

export const loadVeyrBaseInheritance = async (userId: string): Promise<VeyrBaseInheritanceConfig> => {
  if (!supabase) return DEFAULT_VEYR_BASE_INHERITANCE
  const { data, error } = await supabase.from('user_settings').select('ai_overlays').eq('user_id', userId).maybeSingle()
  if (error) throw error
  const overlays = isRecord(data?.ai_overlays) ? data.ai_overlays : {}
  return normalizeVeyrBaseInheritance(overlays.veyr_base)
}

export const saveVeyrBaseInheritance = async (
  userId: string,
  next: VeyrBaseInheritanceConfig,
): Promise<VeyrBaseInheritanceConfig> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const normalized = normalizeVeyrBaseInheritance(next)
  const { data, error: readError } = await supabase.from('user_settings').select('ai_overlays').eq('user_id', userId).maybeSingle()
  if (readError) throw readError
  const current = isRecord(data?.ai_overlays)
    ? data.ai_overlays as Record<string, Json | undefined>
    : {}
  const veyrBaseJson: Json = {
    lounge: { enabled: normalized.lounge.enabled, depth: normalized.lounge.depth },
    bubble: { enabled: normalized.bubble.enabled, depth: normalized.bubble.depth },
  }
  const merged: Json = { ...current, veyr_base: veyrBaseJson }
  const { error } = await supabase
    .from('user_settings')
    .update({ ai_overlays: merged })
    .eq('user_id', userId)
  if (error) throw error
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VEYR_BASE_INHERITANCE_UPDATED_EVENT, { detail: normalized }))
  }
  return normalized
}
