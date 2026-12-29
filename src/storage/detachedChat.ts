import { supabase } from '../supabase/client'
import type { Json } from '../supabase/database.types'
import type { ToolHistoryRound } from '../../supabase/functions/_shared/tool-history-core'

export type DetachedChatRunnerSnapshot = {
  version: 1
  requestBody: Record<string, unknown>
  toolRoutes: Record<string, unknown>
  userText: string
  createdAt: string
  allowedSkills?: string[]
  requiredSkills?: string[]
  tail?: Array<Record<string, unknown>>
  round?: number
  assistantContent?: string
  seenMemoryIds?: string[]
  usedMemoryIds?: string[]
  toolCallCount?: number
  previousAffect?: Record<string, unknown> | null
  previousResponsePatternState?: Record<string, unknown> | null
  previousInputTokens?: number | null
  calmResolutionBlocked?: boolean
  toolHistoryOlder?: ToolHistoryRound[]
}

export const isDetachedChatWorkerAvailable = async (): Promise<boolean> => {
  if (!supabase) return false
  try {
    const { data, error } = await supabase.rpc('veyr_chat_worker_available')
    if (error) return false
    return data === true
  } catch {
    return false
  }
}

export const enqueueDetachedChatGeneration = async (
  generationId: string,
  snapshot: DetachedChatRunnerSnapshot,
): Promise<boolean> => {
  if (!supabase) return false
  try {
    const { data, error } = await supabase.rpc('veyr_enqueue_chat_generation', {
      p_generation_id: generationId,
      p_runner_snapshot: snapshot as Json,
    })
    if (error) return false
    return data === true
  } catch {
    return false
  }
}


export const requestStopChatGeneration = async (generationId: string): Promise<boolean> => {
  if (!supabase) return false
  try {
    const { data, error } = await supabase.rpc('veyr_request_stop_chat_generation', {
      p_generation_id: generationId,
    })
    if (error) return false
    return data === true
  } catch {
    return false
  }
}
