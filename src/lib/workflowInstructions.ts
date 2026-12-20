export type WorkflowInstructionMount = 'prefix' | 'examples' | 'tail' | 'prefill'
export type WorkflowInstructionRole = 'system' | 'developer'

export type WorkflowExamplePair = {
  id: string
  user: string
  assistant: string
}

export type WorkflowInstructionItem = {
  id: string
  title: string
  content: string
  enabled: boolean
  mount: WorkflowInstructionMount
  role: WorkflowInstructionRole
  examples: WorkflowExamplePair[]
}

export type WorkflowInstructionPreset = {
  id: string
  name: string
  instructionIds: string[]
}

export type WorkflowInstructionConfig = {
  schemaVersion: 1
  items: WorkflowInstructionItem[]
  presets: WorkflowInstructionPreset[]
  defaultPresetId: string | null
  sessionPresetIds: Record<string, string | null>
  sessionDisabled: Record<string, boolean>
}

export type WorkflowRequestMessage = {
  role: 'system' | 'developer' | 'user' | 'assistant'
  content: string
}

export type WorkflowInstructionLayers = {
  prefixMessages: Array<{ role: WorkflowInstructionRole; content: string }>
  exampleMessages: Array<{ role: 'user' | 'assistant'; content: string }>
  tailReminder: string
  assistantPrefill: string | null
  assistantPrefillSourceId: string | null
  assistantPrefillShadowedIds: string[]
  activePresetId: string | null
  activeInstructionIds: string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const stringValue = (value: unknown, fallback = '') =>
  typeof value === 'string' ? value : fallback

const booleanValue = (value: unknown, fallback = false) =>
  typeof value === 'boolean' ? value : fallback

const uniqueStrings = (values: unknown): string[] => {
  if (!Array.isArray(values)) return []
  return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.length > 0))]
}

export const createDefaultWorkflowInstructionConfig = (): WorkflowInstructionConfig => ({
  schemaVersion: 1,
  items: [],
  presets: [],
  defaultPresetId: null,
  sessionPresetIds: {},
  sessionDisabled: {},
})

const normalizeExample = (value: unknown, index: number): WorkflowExamplePair => {
  const row = isRecord(value) ? value : {}
  return {
    id: stringValue(row.id, `example-${index + 1}`),
    user: stringValue(row.user),
    assistant: stringValue(row.assistant),
  }
}

const normalizeItem = (value: unknown, index: number): WorkflowInstructionItem => {
  const row = isRecord(value) ? value : {}
  const mount: WorkflowInstructionMount =
    row.mount === 'examples' || row.mount === 'tail' || row.mount === 'prefill'
      ? row.mount
      : 'prefix'
  const role: WorkflowInstructionRole = row.role === 'developer' ? 'developer' : 'system'
  return {
    id: stringValue(row.id, `instruction-${index + 1}`),
    title: stringValue(row.title, `规范 ${index + 1}`).trim() || `规范 ${index + 1}`,
    content: stringValue(row.content),
    enabled: booleanValue(row.enabled, true),
    mount,
    role,
    examples: Array.isArray(row.examples)
      ? row.examples.map((entry, exampleIndex) => normalizeExample(entry, exampleIndex))
      : [],
  }
}

const normalizePreset = (value: unknown, index: number): WorkflowInstructionPreset => {
  const row = isRecord(value) ? value : {}
  return {
    id: stringValue(row.id, `preset-${index + 1}`),
    name: stringValue(row.name, `方案 ${index + 1}`).trim() || `方案 ${index + 1}`,
    instructionIds: uniqueStrings(row.instructionIds),
  }
}

export const normalizeWorkflowInstructionConfig = (value: unknown): WorkflowInstructionConfig => {
  if (!isRecord(value)) return createDefaultWorkflowInstructionConfig()

  const items = Array.isArray(value.items) ? value.items.map(normalizeItem) : []
  const itemIds = new Set(items.map((item) => item.id))
  const presets = Array.isArray(value.presets)
    ? value.presets.map(normalizePreset).map((preset) => ({
        ...preset,
        instructionIds: preset.instructionIds.filter((id) => itemIds.has(id)),
      }))
    : []
  const presetIds = new Set(presets.map((preset) => preset.id))

  const rawDefaultPresetId = typeof value.defaultPresetId === 'string' ? value.defaultPresetId : null
  const defaultPresetId = rawDefaultPresetId && presetIds.has(rawDefaultPresetId)
    ? rawDefaultPresetId
    : null

  const sessionPresetIds: Record<string, string | null> = {}
  if (isRecord(value.sessionPresetIds)) {
    for (const [sessionId, presetId] of Object.entries(value.sessionPresetIds)) {
      if (!sessionId) continue
      if (presetId === null) {
        sessionPresetIds[sessionId] = null
      } else if (typeof presetId === 'string' && presetIds.has(presetId)) {
        sessionPresetIds[sessionId] = presetId
      }
    }
  }

  const sessionDisabled: Record<string, boolean> = {}
  if (isRecord(value.sessionDisabled)) {
    for (const [sessionId, disabled] of Object.entries(value.sessionDisabled)) {
      if (sessionId && disabled === true) sessionDisabled[sessionId] = true
    }
  }

  return {
    schemaVersion: 1,
    items,
    presets,
    defaultPresetId,
    sessionPresetIds,
    sessionDisabled,
  }
}

export const resolveWorkflowPresetId = (
  config: WorkflowInstructionConfig,
  sessionId: string,
): string | null => {
  if (Object.prototype.hasOwnProperty.call(config.sessionPresetIds, sessionId)) {
    return config.sessionPresetIds[sessionId] ?? null
  }
  return config.defaultPresetId
}

export const resolveWorkflowInstructionLayers = (
  configInput: WorkflowInstructionConfig,
  sessionId: string,
): WorkflowInstructionLayers => {
  const config = normalizeWorkflowInstructionConfig(configInput)
  const explicitlyDisabled = config.sessionDisabled[sessionId] === true
  const activePresetId = resolveWorkflowPresetId(config, sessionId)
  const activePreset = activePresetId
    ? config.presets.find((preset) => preset.id === activePresetId) ?? null
    : null
  const enabledIds = explicitlyDisabled
    ? new Set<string>()
    : activePreset
      ? new Set(activePreset.instructionIds)
      : new Set(config.items.filter((item) => item.enabled).map((item) => item.id))
  const activeItems = config.items.filter((item) => enabledIds.has(item.id))

  const prefixMessages = activeItems
    .filter((item) => item.mount === 'prefix' && item.content.trim().length > 0)
    .map((item) => ({ role: item.role, content: item.content }))

  const exampleMessages = activeItems
    .filter((item) => item.mount === 'examples')
    .flatMap((item) => item.examples.flatMap((pair) => {
      const messages: Array<{ role: 'user' | 'assistant'; content: string }> = []
      if (pair.user.trim()) messages.push({ role: 'user', content: pair.user })
      if (pair.assistant.trim()) messages.push({ role: 'assistant', content: pair.assistant })
      return messages
    }))

  const tailReminder = activeItems
    .filter((item) => item.mount === 'tail' && item.content.trim().length > 0)
    .map((item) => item.content)
    .join('\n\n')

  // Prefill is a single wire-level slot. Multiple active blocks never concatenate:
  // the later workflow item wins deterministically and the earlier ids are exposed
  // for UI diagnostics. This keeps independent prompt blocks composable without
  // producing two competing assistant prefixes.
  const prefillItems = activeItems
    .filter((item) => item.mount === 'prefill' && item.content.trim().length > 0)
  const effectivePrefill = prefillItems.at(-1) ?? null

  return {
    prefixMessages,
    exampleMessages,
    tailReminder,
    assistantPrefill: effectivePrefill?.content ?? null,
    assistantPrefillSourceId: effectivePrefill?.id ?? null,
    assistantPrefillShadowedIds: effectivePrefill
      ? prefillItems.slice(0, -1).map((item) => item.id)
      : [],
    activePresetId: activePreset?.id ?? null,
    activeInstructionIds: activeItems.map((item) => item.id),
  }
}

export const appendWorkflowTailReminder = (
  messages: WorkflowRequestMessage[],
  tailReminder: string,
): WorkflowRequestMessage[] => {
  if (!tailReminder.trim()) return messages.map((message) => ({ ...message }))
  const next = messages.map((message) => ({ ...message }))
  for (let index = next.length - 1; index >= 0; index -= 1) {
    const message = next[index]
    if (message?.role !== 'user') continue
    next[index] = {
      ...message,
      content: message.content.length > 0 ? `${message.content}\n\n${tailReminder}` : tailReminder,
    }
    break
  }
  return next
}
