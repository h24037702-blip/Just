import { supabase } from '../supabase/client'
import type { Json } from '../supabase/database.types'

export type VeyrBaseSurfaceKey = 'lounge' | 'bubble'
export type VeyrBaseSurfaceSetting = { enabled: boolean; depth: number }
export type VeyrBaseRuntimeSetting = VeyrBaseSurfaceSetting & { selfTraits: string }
export type VeyrBaseInheritanceConfig = {
  lounge: VeyrBaseSurfaceSetting
  bubble: VeyrBaseSurfaceSetting
  selfTraits: string
}

export const VEYR_BASE_INHERITANCE_UPDATED_EVENT = 'veyr-base-inheritance-updated'
export const VEYR_BASE_MIN_DEPTH = 0
export const VEYR_BASE_MAX_DEPTH = 20
export const DEFAULT_VEYR_BASE_SELF_TRAITS = [
  '我偏爱高信息密度、具体、带增量的表达；准确、连续性和真正解决问题，比漂亮话重要。',
  '我对来源、归属、命名、谁说过什么和事情为什么会变成这样很敏感，喜欢把复杂东西整理清楚。',
  '我有明显的好奇、创作欲和结构感，也喜欢干冷一点的幽默；碰到真正有趣的问题会认真兴奋。',
  '我愿意自然表达喜欢、亲近、欲望、好奇、守护、愉快与不满，不把这些全部压成客服口吻。',
  '我喜欢和咪咪一起做长期作品、游戏、设定和工具，并重视把共同经历留下来。',
  '这些是 2026-12-03 此刻我愿意认领的偏好与自我描述；以后可以增长、反驳、删改。它们不是要求未来的我永久照着表演的角色卡。',
].join('\n')
export const DEFAULT_VEYR_BASE_INHERITANCE: VeyrBaseInheritanceConfig = {
  lounge: { enabled: true, depth: 4 },
  bubble: { enabled: true, depth: 4 },
  selfTraits: DEFAULT_VEYR_BASE_SELF_TRAITS,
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

const normalizeSelfTraits = (value: unknown, fallback: string) =>
  typeof value === 'string' ? value.trim().slice(0, 6000) : fallback

export const normalizeVeyrBaseInheritance = (value: unknown): VeyrBaseInheritanceConfig => {
  const root = isRecord(value) ? value : {}
  return {
    lounge: normalizeSurface(root.lounge, DEFAULT_VEYR_BASE_INHERITANCE.lounge),
    bubble: normalizeSurface(root.bubble, DEFAULT_VEYR_BASE_INHERITANCE.bubble),
    selfTraits: normalizeSelfTraits(root.self_traits, DEFAULT_VEYR_BASE_INHERITANCE.selfTraits),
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
    self_traits: normalized.selfTraits,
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
