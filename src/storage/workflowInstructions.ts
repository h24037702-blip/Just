import { supabase } from '../supabase/client'
import {
  createDefaultWorkflowInstructionConfig,
  normalizeWorkflowInstructionConfig,
  type WorkflowInstructionConfig,
} from '../lib/workflowInstructions'

const STORAGE_PREFIX = 'veyr.workflow-instructions.v1.'
export const WORKFLOW_INSTRUCTIONS_UPDATED_EVENT = 'veyr:workflow-instructions-updated'

const memoryCache = new Map<string, WorkflowInstructionConfig>()
const hydratedUsers = new Set<string>()

const storageKey = (userId: string) => `${STORAGE_PREFIX}${userId}`

const db = () => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  return supabase
}

const writeLocal = (userId: string, config: WorkflowInstructionConfig) => {
  memoryCache.set(userId, config)
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(config))
  }
}

export const readCachedWorkflowInstructionConfig = (userId: string): WorkflowInstructionConfig => {
  const cached = memoryCache.get(userId)
  if (cached) return cached
  if (typeof window !== 'undefined') {
    const raw = window.localStorage.getItem(storageKey(userId))
    if (raw) {
      try {
        const config = normalizeWorkflowInstructionConfig(JSON.parse(raw))
        memoryCache.set(userId, config)
        return config
      } catch {
        window.localStorage.removeItem(storageKey(userId))
      }
    }
  }
  const fallback = createDefaultWorkflowInstructionConfig()
  memoryCache.set(userId, fallback)
  return fallback
}

export const loadWorkflowInstructionConfig = async (
  userId: string,
  options?: { force?: boolean },
): Promise<WorkflowInstructionConfig> => {
  if (!options?.force && hydratedUsers.has(userId)) {
    return readCachedWorkflowInstructionConfig(userId)
  }

  const local = readCachedWorkflowInstructionConfig(userId)
  const { data, error } = await db()
    .from('workflow_instruction_configs')
    .select('config')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.warn('读取工作流与规范配置失败，继续使用本地副本', error)
    hydratedUsers.add(userId)
    return local
  }

  const config = data?.config
    ? normalizeWorkflowInstructionConfig(data.config)
    : local
  writeLocal(userId, config)
  hydratedUsers.add(userId)
  return config
}

export const ensureWorkflowInstructionConfig = (userId: string) =>
  loadWorkflowInstructionConfig(userId)

export const saveWorkflowInstructionConfig = async (
  userId: string,
  input: WorkflowInstructionConfig,
): Promise<WorkflowInstructionConfig> => {
  const config = normalizeWorkflowInstructionConfig(input)
  writeLocal(userId, config)

  const { error } = await db()
    .from('workflow_instruction_configs')
    .upsert({
      user_id: userId,
      config,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' })

  if (error) {
    throw error
  }

  hydratedUsers.add(userId)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WORKFLOW_INSTRUCTIONS_UPDATED_EVENT, {
      detail: { userId, config },
    }))
  }
  return config
}

export const setSessionWorkflowPreset = async (
  userId: string,
  sessionId: string,
  presetId: string | null | undefined,
): Promise<WorkflowInstructionConfig> => {
  const current = await ensureWorkflowInstructionConfig(userId)
  const next = normalizeWorkflowInstructionConfig(current)
  const sessionPresetIds = { ...next.sessionPresetIds }
  const sessionDisabled = { ...next.sessionDisabled }
  delete sessionDisabled[sessionId]
  if (presetId === undefined) {
    delete sessionPresetIds[sessionId]
  } else {
    sessionPresetIds[sessionId] = presetId
  }
  return saveWorkflowInstructionConfig(userId, { ...next, sessionPresetIds, sessionDisabled })
}

export const setSurfaceWorkflowSelection = async (
  userId: string,
  surfaceKeys: string[],
  selection: 'inherit' | 'off' | { presetId: string },
): Promise<WorkflowInstructionConfig> => {
  const current = await ensureWorkflowInstructionConfig(userId)
  const next = normalizeWorkflowInstructionConfig(current)
  const sessionPresetIds = { ...next.sessionPresetIds }
  const sessionDisabled = { ...next.sessionDisabled }

  for (const key of surfaceKeys) {
    if (!key) continue
    if (selection === 'off') {
      sessionDisabled[key] = true
      continue
    }
    delete sessionDisabled[key]
    if (selection === 'inherit') {
      delete sessionPresetIds[key]
    } else {
      sessionPresetIds[key] = selection.presetId
    }
  }

  return saveWorkflowInstructionConfig(userId, { ...next, sessionPresetIds, sessionDisabled })
}
