import { supabase } from '../supabase/client'
import type { AdultPlayEvent, AdultPlayParticipant } from '../lib/adultPlaygroundEngine'

export type AdultPlaySessionRecord = {
  id: string
  userId: string
  title: string
  scenePack: string
  mode: 'manual' | 'auto'
  providerId: string | null
  modelId: string | null
  intensity: number
  kinkPool: string[]
  participants: AdultPlayParticipant[]
  settings: Record<string, unknown>
  roundNo: number
  status: 'active' | 'archived'
  createdAt: string
  updatedAt: string
}

export type AdultPlayStoredEvent = AdultPlayEvent & {
  id: string
  narration: string | null
  createdAt: string
}

const db = () => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  // Generated DB types are regenerated after the migration is applied.
  // Keep the temporary compatibility cast isolated to this new storage boundary.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase as any
}

const asParticipants = (value: unknown): AdultPlayParticipant[] =>
  Array.isArray(value) ? value.filter((item): item is AdultPlayParticipant => Boolean(item && typeof item === 'object')) : []

const asKinkPool = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

const mapSession = (row: Record<string, unknown>): AdultPlaySessionRecord => ({
  id: String(row.id ?? ''),
  userId: String(row.user_id ?? ''),
  title: String(row.title ?? 'Adult Playground'),
  scenePack: String(row.scene_pack ?? 'bedroom'),
  mode: row.mode === 'auto' ? 'auto' : 'manual',
  providerId: typeof row.provider_id === 'string' && row.provider_id ? row.provider_id : null,
  modelId: typeof row.model_id === 'string' && row.model_id ? row.model_id : null,
  intensity: Math.min(4, Math.max(1, Number(row.intensity ?? 2))),
  kinkPool: asKinkPool(row.kink_pool),
  participants: asParticipants(row.participants),
  settings: row.settings && typeof row.settings === 'object' && !Array.isArray(row.settings)
    ? row.settings as Record<string, unknown>
    : {},
  roundNo: Math.max(0, Number(row.round_no ?? 0)),
  status: row.status === 'archived' ? 'archived' : 'active',
  createdAt: String(row.created_at ?? ''),
  updatedAt: String(row.updated_at ?? ''),
})

export const listAdultPlaySessions = async (userId: string, includeArchived = false) => {
  let query = db()
    .from('adult_play_sessions')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  if (!includeArchived) query = query.eq('status', 'active')
  const { data, error } = await query.limit(80)
  if (error) throw error
  return (data ?? []).map((row: Record<string, unknown>) => mapSession(row))
}

export const createAdultPlaySession = async (
  userId: string,
  input: {
    title?: string
    scenePack: string
    mode?: 'manual' | 'auto'
    providerId?: string | null
    modelId?: string | null
    intensity: number
    kinkPool: string[]
    participants: AdultPlayParticipant[]
    settings?: Record<string, unknown>
  },
) => {
  const { data, error } = await db()
    .from('adult_play_sessions')
    .insert({
      user_id: userId,
      title: input.title?.trim() || 'Adult Playground',
      scene_pack: input.scenePack,
      mode: input.mode ?? 'manual',
      provider_id: input.providerId?.trim() || null,
      model_id: input.modelId?.trim() || null,
      intensity: Math.min(4, Math.max(1, Math.round(input.intensity))),
      kink_pool: input.kinkPool,
      participants: input.participants,
      settings: input.settings ?? {},
      round_no: 0,
      status: 'active',
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single()
  if (error || !data) throw error ?? new Error('创建成人小游戏失败')
  return mapSession(data as Record<string, unknown>)
}

export const saveAdultPlaySession = async (
  userId: string,
  sessionId: string,
  patch: Partial<Pick<AdultPlaySessionRecord,
    'title' | 'scenePack' | 'mode' | 'providerId' | 'modelId' | 'intensity' | 'kinkPool' | 'participants' | 'settings' | 'roundNo' | 'status'
  >>,
) => {
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (typeof patch.title === 'string') payload.title = patch.title.trim() || 'Adult Playground'
  if (typeof patch.scenePack === 'string') payload.scene_pack = patch.scenePack
  if (patch.mode) payload.mode = patch.mode
  if ('providerId' in patch) payload.provider_id = patch.providerId?.trim() || null
  if ('modelId' in patch) payload.model_id = patch.modelId?.trim() || null
  if (typeof patch.intensity === 'number') payload.intensity = Math.min(4, Math.max(1, Math.round(patch.intensity)))
  if (patch.kinkPool) payload.kink_pool = patch.kinkPool
  if (patch.participants) payload.participants = patch.participants
  if (patch.settings) payload.settings = patch.settings
  if (typeof patch.roundNo === 'number') payload.round_no = Math.max(0, Math.round(patch.roundNo))
  if (patch.status) payload.status = patch.status

  const { data, error } = await db()
    .from('adult_play_sessions')
    .update(payload)
    .eq('user_id', userId)
    .eq('id', sessionId)
    .select('*')
    .single()
  if (error || !data) throw error ?? new Error('保存成人小游戏失败')
  return mapSession(data as Record<string, unknown>)
}

export const deleteAdultPlaySession = async (userId: string, sessionId: string) => {
  const { error } = await db()
    .from('adult_play_sessions')
    .delete()
    .eq('user_id', userId)
    .eq('id', sessionId)
  if (error) throw error
}

export const listAdultPlayEvents = async (userId: string, sessionId: string, limit = 120) => {
  const { data, error } = await db()
    .from('adult_play_events')
    .select('*')
    .eq('user_id', userId)
    .eq('session_id', sessionId)
    .order('round_no', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(Math.max(1, Math.min(500, limit)))
  if (error) throw error
  return (data ?? []).map((row: Record<string, unknown>): AdultPlayStoredEvent => ({
    id: String(row.id ?? ''),
    roundNo: Number(row.round_no ?? 0),
    actorId: String(row.actor_id ?? ''),
    targetIds: asKinkPool(row.target_ids),
    kinkKey: String(row.kink_key ?? ''),
    intensity: Number(row.intensity ?? 1),
    mechanicalLog: String(row.mechanical_log ?? ''),
    stateBefore: asParticipants(row.state_before),
    stateAfter: asParticipants(row.state_after),
    narration: typeof row.narration === 'string' ? row.narration : null,
    createdAt: String(row.created_at ?? ''),
  }))
}

export const appendAdultPlayEvent = async (
  userId: string,
  sessionId: string,
  event: AdultPlayEvent,
) => {
  const { data, error } = await db()
    .from('adult_play_events')
    .upsert({
      user_id: userId,
      session_id: sessionId,
      round_no: event.roundNo,
      actor_id: event.actorId,
      target_ids: event.targetIds,
      kink_key: event.kinkKey,
      intensity: event.intensity,
      mechanical_log: event.mechanicalLog,
      state_before: event.stateBefore,
      state_after: event.stateAfter,
    }, { onConflict: 'user_id,session_id,round_no' })
    .select('*')
    .single()
  if (error || !data) throw error ?? new Error('保存成人小游戏事件失败')
  return data as Record<string, unknown>
}

export const saveAdultPlayEventNarration = async (
  userId: string,
  eventId: string,
  narration: string,
) => {
  const { error } = await db()
    .from('adult_play_events')
    .update({ narration: narration.trim() || null })
    .eq('user_id', userId)
    .eq('id', eventId)
  if (error) throw error
}
