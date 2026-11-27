import { supabase } from '../supabase/client'

export type SessionCheckpoint = {
  id: string
  sessionId: string
  topic: string
  content: string
  updatedAt: string
}

type CheckpointRow = {
  id: string
  session_id: string
  topic: string
  content: string
  updated_at: string
}

const mapRow = (row: CheckpointRow): SessionCheckpoint => ({
  id: row.id,
  sessionId: row.session_id,
  topic: row.topic,
  content: row.content,
  updatedAt: row.updated_at,
})

export const fetchSessionCheckpoints = async (
  sessionId: string,
): Promise<SessionCheckpoint[]> => {
  if (!supabase || !sessionId) return []
  // Generated types intentionally lag the additive checkpoint migration until release sync.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('veyr_session_checkpoints')
    .select('id,session_id,topic,content,updated_at')
    .eq('session_id', sessionId)
    .order('updated_at', { ascending: false })
  if (error) {
    if (/veyr_session_checkpoints|schema cache|relation .* does not exist/i.test(String(error.message ?? ''))) {
      return []
    }
    throw error
  }
  return ((data ?? []) as CheckpointRow[]).map(mapRow)
}

export const fetchSessionCheckpointSummaries = async (
  sessionIds: string[],
): Promise<Record<string, SessionCheckpoint | undefined>> => {
  if (!supabase || sessionIds.length === 0) return {}
  const unique = [...new Set(sessionIds)].slice(0, 200)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('veyr_session_checkpoints')
    .select('id,session_id,topic,content,updated_at')
    .in('session_id', unique)
    .order('updated_at', { ascending: false })
  if (error) {
    if (/veyr_session_checkpoints|schema cache|relation .* does not exist/i.test(String(error.message ?? ''))) {
      return {}
    }
    throw error
  }
  const result: Record<string, SessionCheckpoint | undefined> = {}
  for (const raw of (data ?? []) as CheckpointRow[]) {
    if (!result[raw.session_id]) result[raw.session_id] = mapRow(raw)
  }
  return result
}
