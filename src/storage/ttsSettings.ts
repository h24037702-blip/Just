import { supabase } from '../supabase/client'

export type TtsModelId = 'eleven_flash_v2_5' | 'eleven_turbo_v2_5' | 'eleven_multilingual_v2'

export type TtsVoicePreset = {
  id: string
  name: string
}

export type TtsSettings = {
  voiceId: string
  voiceName: string
  modelId: TtsModelId
  savedVoices: TtsVoicePreset[]
}

export const DEFAULT_TTS_VOICE: TtsVoicePreset = {
  id: 'mxxVX9LuDFex3uRhDTkw',
  name: 'Vellum Hush',
}

export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  voiceId: DEFAULT_TTS_VOICE.id,
  voiceName: DEFAULT_TTS_VOICE.name,
  modelId: 'eleven_flash_v2_5',
  savedVoices: [DEFAULT_TTS_VOICE],
}

let cached: TtsSettings | null = null

const normalizeModel = (value: unknown): TtsModelId =>
  value === 'eleven_turbo_v2_5' || value === 'eleven_multilingual_v2'
    ? value
    : 'eleven_flash_v2_5'

const normalizeVoices = (
  value: unknown,
  current: TtsVoicePreset = DEFAULT_TTS_VOICE,
): TtsVoicePreset[] => {
  const byId = new Map<string, TtsVoicePreset>()
  const add = (candidate: unknown) => {
    if (!candidate || typeof candidate !== 'object') return
    const row = candidate as Record<string, unknown>
    const id = typeof row.id === 'string' ? row.id.trim() : ''
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    if (!/^[A-Za-z0-9_-]{10,80}$/.test(id) || !name || name.length > 80) return
    byId.set(id, { id, name })
  }
  if (Array.isArray(value)) value.forEach(add)
  add(DEFAULT_TTS_VOICE)
  add(current)
  return [...byId.values()].slice(0, 32)
}

export const fetchTtsSettings = async (userId?: string): Promise<TtsSettings> => {
  if (cached) return cached
  if (!supabase) return DEFAULT_TTS_SETTINGS
  const resolvedUserId = userId ?? (await supabase.auth.getUser()).data.user?.id
  if (!resolvedUserId) return DEFAULT_TTS_SETTINGS
  const { data, error } = await supabase
    .from('veyr_tts_settings')
    .select('voice_id,voice_name,model_id,saved_voices')
    .eq('user_id', resolvedUserId)
    .maybeSingle()
  if (error) throw error
  if (!data) {
    cached = DEFAULT_TTS_SETTINGS
    return cached
  }
  const current = { id: data.voice_id, name: data.voice_name }
  cached = {
    voiceId: data.voice_id,
    voiceName: data.voice_name,
    modelId: normalizeModel(data.model_id),
    savedVoices: normalizeVoices(data.saved_voices, current),
  }
  return cached
}

export const saveTtsSettings = async (userId: string, settings: TtsSettings) => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const current = { id: settings.voiceId.trim(), name: settings.voiceName.trim() }
  const savedVoices = normalizeVoices(settings.savedVoices, current)
  const payload = {
    user_id: userId,
    voice_id: current.id,
    voice_name: current.name,
    model_id: settings.modelId,
    saved_voices: savedVoices,
    updated_at: new Date().toISOString(),
  }
  const { data, error } = await supabase
    .from('veyr_tts_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select('voice_id,voice_name,model_id,saved_voices')
    .single()
  if (error) throw error
  cached = {
    voiceId: data.voice_id,
    voiceName: data.voice_name,
    modelId: normalizeModel(data.model_id),
    savedVoices: normalizeVoices(data.saved_voices, { id: data.voice_id, name: data.voice_name }),
  }
  return cached
}
