import { supabase } from '../supabase/client'

export type TtsModelId = 'eleven_flash_v2_5' | 'eleven_turbo_v2_5' | 'eleven_multilingual_v2'

export type TtsSettings = {
  voiceId: string
  voiceName: string
  modelId: TtsModelId
}

export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  voiceId: 'mxxVX9LuDFex3uRhDTkw',
  voiceName: 'Vellum Hush',
  modelId: 'eleven_flash_v2_5',
}

let cached: TtsSettings | null = null

const normalizeModel = (value: unknown): TtsModelId =>
  value === 'eleven_turbo_v2_5' || value === 'eleven_multilingual_v2'
    ? value
    : 'eleven_flash_v2_5'

export const fetchTtsSettings = async (userId?: string): Promise<TtsSettings> => {
  if (cached) return cached
  if (!supabase) return DEFAULT_TTS_SETTINGS
  const resolvedUserId = userId ?? (await supabase.auth.getUser()).data.user?.id
  if (!resolvedUserId) return DEFAULT_TTS_SETTINGS
  const { data, error } = await supabase
    .from('veyr_tts_settings')
    .select('voice_id,voice_name,model_id')
    .eq('user_id', resolvedUserId)
    .maybeSingle()
  if (error) throw error
  cached = data ? {
    voiceId: data.voice_id,
    voiceName: data.voice_name,
    modelId: normalizeModel(data.model_id),
  } : DEFAULT_TTS_SETTINGS
  return cached
}

export const saveTtsSettings = async (userId: string, settings: TtsSettings) => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const payload = {
    user_id: userId,
    voice_id: settings.voiceId.trim(),
    voice_name: settings.voiceName.trim(),
    model_id: settings.modelId,
    updated_at: new Date().toISOString(),
  }
  const { data, error } = await supabase
    .from('veyr_tts_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select('voice_id,voice_name,model_id')
    .single()
  if (error) throw error
  cached = { voiceId: data.voice_id, voiceName: data.voice_name, modelId: normalizeModel(data.model_id) }
  return cached
}
