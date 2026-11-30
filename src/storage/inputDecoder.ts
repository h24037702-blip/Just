import { supabase } from '../supabase/client'
import {
  DEFAULT_INPUT_DECODER_CONFIG,
  addInputDecoderCandidate,
  confirmInputDecoderCandidate,
  disableInputDecoderPattern,
  normalizeInputDecoderConfig,
  type InputDecoderConfig,
} from '../lib/inputDecoder'

const CACHE_TTL_MS = 5 * 60 * 1000

let cache: { userId: string; value: InputDecoderConfig; expiresAt: number } | null = null

const db = () => {
  // input_decoder_config is additive and may arrive before regenerated database.types.ts.
  // Keep the compatibility boundary here instead of spreading casts across callers.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase as any
}

export const loadInputDecoderConfig = async (userId?: string | null): Promise<InputDecoderConfig> => {
  if (!supabase || !userId) return DEFAULT_INPUT_DECODER_CONFIG
  if (cache?.userId === userId && cache.expiresAt > Date.now()) return cache.value

  const { data, error } = await db()
    .from('user_settings')
    .select('input_decoder_config')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) {
    const text = [error.message, error.details, error.hint, error.code].filter(Boolean).join(' ')
    if (/input_decoder_config|column.*not found|schema cache/i.test(text)) {
      return DEFAULT_INPUT_DECODER_CONFIG
    }
    throw error
  }
  const value = normalizeInputDecoderConfig(data?.input_decoder_config)
  cache = { userId, value, expiresAt: Date.now() + CACHE_TTL_MS }
  return value
}

export const saveInputDecoderConfig = async (
  userId: string,
  value: InputDecoderConfig,
): Promise<InputDecoderConfig> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const normalized = normalizeInputDecoderConfig(value)
  const { error } = await db()
    .from('user_settings')
    .update({
      input_decoder_config: normalized,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
  if (error) throw error
  cache = { userId, value: normalized, expiresAt: Date.now() + CACHE_TTL_MS }
  return normalized
}

export const rememberInputDecoderCandidate = async (
  userId: string,
  input: { raw: string; meaning: string; cause?: string },
) => {
  const current = await loadInputDecoderConfig(userId)
  return saveInputDecoderConfig(userId, addInputDecoderCandidate(current, input))
}

export const keepInputDecoderCandidate = async (
  userId: string,
  raw: string,
  meaning: string,
) => {
  const current = await loadInputDecoderConfig(userId)
  return saveInputDecoderConfig(userId, confirmInputDecoderCandidate(current, raw, meaning))
}

export const rejectInputDecoderPattern = async (
  userId: string,
  raw: string,
) => {
  const current = await loadInputDecoderConfig(userId)
  return saveInputDecoderConfig(userId, disableInputDecoderPattern(current, raw))
}

export const invalidateInputDecoderCache = () => {
  cache = null
}
