import { supabase } from '../supabase/client'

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
  toolCallCount?: number
  previousAffect?: Record<string, unknown> | null
  previousResponsePatternState?: Record<string, unknown> | null
  calmResolutionBlocked?: boolean
}

export const isDetachedChatWorkerAvailable = async (): Promise<boolean> => {
  if (!supabase) return false
  try {
    // Additive RPC may be deployed before generated database types are refreshed.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc('veyr_chat_worker_available')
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc('veyr_enqueue_chat_generation', {
      p_generation_id: generationId,
      p_runner_snapshot: snapshot,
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc('veyr_request_stop_chat_generation', {
      p_generation_id: generationId,
    })
    if (error) return false
    return data === true
  } catch {
    return false
  }
}
