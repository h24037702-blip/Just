import { readAllPages } from '../lib/pagedRows'
import { supabase } from '../supabase/client'
import type { Database, Json } from '../supabase/database.types'

export type RelayShieldMode = 'off' | 'lite'

export type LlmProvider = {
  id: string
  userId: string
  name: string
  displayName: string
  baseUrl: string
  secretName: string
  apiKey: string
  active: boolean
  priority: number
  relayShieldMode: RelayShieldMode
}

export type ModelCapabilities = Record<string, boolean>

export type ProviderDependencyReport = {
  activeChat: boolean
  enabledModels: number
  modelRoles: string[]
  imageGeneration: boolean
  embeddingProfiles: number
  historicalChatAssets: number
}

export type ProviderTrashEntry = {
  id: string
  userId: string
  originalProviderId: string
  providerName: string
  displayName: string
  trashedAt: string
}


const BUILTIN_PROVIDER_SECRET_NAMES = new Set([
  'OPENROUTER_API_KEY',
  'AIHUBMIX_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'DEEPSEEK_API_KEY',
  'GROQ_API_KEY',
  'MISTRAL_API_KEY',
  'TOGETHER_API_KEY',
  'XAI_API_KEY',
  'COHERE_API_KEY',
  'PERPLEXITY_API_KEY',
  'MOONSHOT_API_KEY',
  'QWEN_API_KEY',
])

export const isValidProviderSecretName = (value: string): boolean => {
  const name = value.trim()
  return BUILTIN_PROVIDER_SECRET_NAMES.has(name) || /^VEYR_PROVIDER_[A-Z0-9_]+_API_KEY$/.test(name)
}

export const isValidProviderBaseUrl = (value: string): boolean => {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || url.username || url.password) return false
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return false
    if (/^(?:0|10|127)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return false
    const private172 = host.match(/^172\.(\d{1,3})\./)
    if (private172 && Number(private172[1]) >= 16 && Number(private172[1]) <= 31) return false
    if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || /^fe[89ab]/.test(host)) return false
    return true
  } catch {
    return false
  }
}

const BUILTIN_PROVIDER_SECRET_HOSTS: Record<string, string[]> = {
  OPENROUTER_API_KEY: ['openrouter.ai'],
  AIHUBMIX_API_KEY: ['aihubmix.com'],
  OPENAI_API_KEY: ['api.openai.com'],
  ANTHROPIC_API_KEY: ['api.anthropic.com'],
  GEMINI_API_KEY: ['googleapis.com'],
  GOOGLE_API_KEY: ['googleapis.com'],
  DEEPSEEK_API_KEY: ['api.deepseek.com'],
  GROQ_API_KEY: ['api.groq.com'],
  MISTRAL_API_KEY: ['api.mistral.ai'],
  TOGETHER_API_KEY: ['api.together.xyz'],
  XAI_API_KEY: ['api.x.ai'],
  COHERE_API_KEY: ['api.cohere.ai'],
  PERPLEXITY_API_KEY: ['api.perplexity.ai'],
  MOONSHOT_API_KEY: ['api.moonshot.cn', 'api.moonshot.ai'],
  QWEN_API_KEY: ['dashscope.aliyuncs.com'],
}

export const isValidProviderCredentialBinding = (baseUrl: string, secretName: string): boolean => {
  if (!isValidProviderBaseUrl(baseUrl) || !isValidProviderSecretName(secretName)) return false
  const allowedHosts = BUILTIN_PROVIDER_SECRET_HOSTS[secretName.trim()]
  if (!allowedHosts) return true
  try {
    const host = new URL(baseUrl.trim()).hostname.toLowerCase().replace(/\.$/, '')
    return allowedHosts.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
  } catch {
    return false
  }
}

export type ModelContextMode = 'auto' | 'max' | 'custom'

export type EnabledModelRecord = {
  id: string
  userId: string
  providerId: string
  modelId: string
  displayName: string
  isDefault: boolean
  providerDisplayName: string
  capabilities: ModelCapabilities
  contextLength: number | null
  reportedContextLength: number | null
  contextMode: ModelContextMode
  customContextLength: number | null
  knownMaxContextLength: number | null
  metadata: Json
}

const normalizeModelMetadata = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}

const positiveInteger = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : null

const resolveContextFields = (contextLength: unknown, metadataValue: unknown) => {
  const metadata = normalizeModelMetadata(metadataValue)
  const contextMode: ModelContextMode =
    metadata.context_mode === 'max' || metadata.context_mode === 'custom'
      ? metadata.context_mode
      : 'auto'
  const storedContext = positiveInteger(contextLength)
  const reportedContextLength = Object.prototype.hasOwnProperty.call(metadata, 'reported_context_length')
    ? positiveInteger(metadata.reported_context_length)
    : contextMode === 'auto' ? storedContext : null
  const customContextLength = positiveInteger(metadata.custom_context_length)
  const knownMaxContextLength = positiveInteger(metadata.known_max_context_length)
  return { contextMode, reportedContextLength, customContextLength, knownMaxContextLength }
}

const normalizeCapabilities = (value: unknown): ModelCapabilities => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { text: true }
  const result: ModelCapabilities = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === 'boolean') result[key] = raw
  }
  if (!('text' in result)) result.text = true
  return result
}

const mapProvider = (row: Record<string, unknown>): LlmProvider => ({
  id: String(row.id ?? ''),
  userId: String(row.user_id ?? ''),
  name: String(row.name ?? ''),
  displayName: String(row.display_name ?? row.name ?? ''),
  baseUrl: String(row.base_url ?? ''),
  secretName: String(row.secret_name ?? ''),
  apiKey: String(row.api_key ?? ''),
  active: Boolean(row.active),
  priority: Number(row.priority ?? 1000),
  relayShieldMode: row.relay_shield_mode === 'lite' ? 'lite' : 'off',
})

export const fetchLlmProviders = async (userId: string): Promise<LlmProvider[]> => {
  if (!supabase) return []
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => client
    .from('llm_providers')
    .select('id,user_id,name,display_name,base_url,secret_name,api_key,active,priority,relay_shield_mode', includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .order('priority', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true }).range(from, to), { key: row => row.id })
  return (data ?? []).map((row) => mapProvider(row as Record<string, unknown>))
}

export const createLlmProvider = async (
  userId: string,
  payload: { name: string; displayName: string; baseUrl: string; apiKey: string },
): Promise<LlmProvider> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  if (!isValidProviderBaseUrl(payload.baseUrl)) {
    throw new Error('Provider API 地址必须是公开可访问的 HTTPS 地址。')
  }
  if (!payload.apiKey.trim()) {
    throw new Error('请填写 API Key。')
  }
  // V4 stores the owner-visible key in llm_providers.api_key. The legacy
  // secret_name remains as a compatibility fallback for older deployments.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any
  const { data: providerId, error } = await client.rpc('veyr_create_provider_v2', {
    p_name: payload.name.trim(),
    p_display_name: payload.displayName.trim(),
    p_base_url: payload.baseUrl.trim(),
    p_api_key: payload.apiKey.trim(),
  })
  if (error) throw error
  const providers = await fetchLlmProviders(userId)
  const created = providers.find((provider) => provider.id === providerId)
  if (!created) throw new Error('Provider create state did not persist')
  notifyEnabledModelsChanged()
  return created
}

export const updateLlmProvider = async (
  userId: string,
  providerId: string,
  payload: { displayName: string; baseUrl: string; apiKey: string },
): Promise<LlmProvider> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  if (!isValidProviderBaseUrl(payload.baseUrl)) throw new Error('Provider API 地址必须使用公开 HTTPS。')
  if (!payload.apiKey.trim()) throw new Error('API Key 不能为空。')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any
  const { error } = await client
    .from('llm_providers')
    .update({
      display_name: payload.displayName.trim(),
      base_url: payload.baseUrl.trim(),
      api_key: payload.apiKey.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('id', providerId)
  if (error) throw error
  const providers = await fetchLlmProviders(userId)
  const updated = providers.find((provider) => provider.id === providerId)
  if (!updated) throw new Error('Provider update state did not persist')
  notifyEnabledModelsChanged()
  return updated
}

// Notify mounted chat/model selectors only after a committed mutation.
export const notifyEnabledModelsChanged = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('veyr-enabled-models-changed'))
}

export const setActiveProvider = async (userId: string, providerId: string) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const { error } = await supabase.rpc('veyr_set_active_provider', { p_provider_id: providerId })
  if (error) throw error
  const active = await fetchLlmProviders(userId)
  if (!active.some((provider) => provider.id === providerId && provider.active)) {
    throw new Error('Provider active state did not persist')
  }
  notifyEnabledModelsChanged()
}

export const setProviderRelayShieldMode = async (
  userId: string,
  providerId: string,
  mode: RelayShieldMode,
): Promise<LlmProvider> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const { error } = await supabase
    .from('llm_providers')
    .update({
      relay_shield_mode: mode,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('id', providerId)
  if (error) throw error
  const providers = await fetchLlmProviders(userId)
  const updated = providers.find((provider) => provider.id === providerId)
  if (!updated) throw new Error('Provider Relay Shield state did not persist')
  notifyEnabledModelsChanged()
  return updated
}

const mapProviderDependencyReport = (value: unknown): ProviderDependencyReport => {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  return {
    activeChat: row.active_chat === true,
    enabledModels: Number(row.enabled_models ?? 0) || 0,
    modelRoles: Array.isArray(row.model_roles)
      ? row.model_roles.filter((item): item is string => typeof item === 'string')
      : [],
    imageGeneration: row.image_generation === true,
    embeddingProfiles: Number(row.embedding_profiles ?? 0) || 0,
    historicalChatAssets: Number(row.historical_chat_assets ?? 0) || 0,
  }
}

export const fetchProviderDependencyReport = async (
  providerId: string,
): Promise<ProviderDependencyReport> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  // RPC types can lag additive migrations; keep the cast at the SDK boundary only.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any
  const { data, error } = await client.rpc('veyr_provider_dependency_report', {
    p_provider_id: providerId,
  })
  if (error) throw error
  return mapProviderDependencyReport(data)
}

export const stopUsingProvider = async (
  providerId: string,
): Promise<ProviderDependencyReport> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any
  const { data, error } = await client.rpc('veyr_detach_provider_usage', {
    p_provider_id: providerId,
  })
  if (error) throw error
  notifyEnabledModelsChanged()
  return mapProviderDependencyReport(data)
}

export const deleteProviderAndModels = async (userId: string, providerId: string): Promise<string> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  // Safe default: "delete" means move to the recoverable Provider trash.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any
  const { data, error } = await client.rpc('veyr_trash_provider', { p_provider_id: providerId })
  if (error) throw error
  const remaining = await fetchLlmProviders(userId)
  if (remaining.some((provider) => provider.id === providerId)) {
    throw new Error('Provider trash state did not persist')
  }
  notifyEnabledModelsChanged()
  return String(data ?? '')
}

export const fetchProviderTrash = async (userId: string): Promise<ProviderTrashEntry[]> => {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('veyr_provider_trash')
    .select('id,user_id,original_provider_id,provider_name,display_name,trashed_at')
    .eq('user_id', userId)
    .order('trashed_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: String(row.id ?? ''),
    userId: String(row.user_id ?? ''),
    originalProviderId: String(row.original_provider_id ?? ''),
    providerName: String(row.provider_name ?? ''),
    displayName: String(row.display_name ?? row.provider_name ?? ''),
    trashedAt: String(row.trashed_at ?? ''),
  }))
}

export const restoreProviderFromTrash = async (
  userId: string,
  trashId: string,
): Promise<LlmProvider> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any
  const { data, error } = await client.rpc('veyr_restore_provider', { p_trash_id: trashId })
  if (error) throw error
  const restoredId = String(data ?? '')
  const providers = await fetchLlmProviders(userId)
  const restored = providers.find((provider) => provider.id === restoredId)
  if (!restored) throw new Error('Provider restore state did not persist')
  notifyEnabledModelsChanged()
  return restored
}

export const purgeProviderTrash = async (trashId: string) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any
  const { error } = await client.rpc('veyr_purge_provider_trash', { p_trash_id: trashId })
  if (error) throw error
}

export const fetchEnabledModelsWithProviders = async (userId: string): Promise<EnabledModelRecord[]> => {
  if (!supabase) return []
  const client = supabase
  const providersData = await readAllPages((from, to, includeCount) => client
    .from('llm_providers')
    .select('id,display_name', includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId).order('id', { ascending: true }).range(from, to), { key: row => row.id })
  const providerMap = new Map((providersData ?? []).map((item) => [String(item.id), String(item.display_name ?? '')]))

  const data = await readAllPages((from, to, includeCount) => client
    .from('enabled_models')
    .select('id,user_id,provider_id,model_id,display_name,is_default,capabilities,context_length,metadata', includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .order('enabled_at', { ascending: true })
    .order('id', { ascending: true }).range(from, to), { key: row => row.id })

  return (data ?? []).map((row) => {
    const context = resolveContextFields(row.context_length, row.metadata)
    return {
      id: String(row.id ?? ''),
      userId: String(row.user_id ?? ''),
      providerId: String(row.provider_id ?? ''),
      modelId: String(row.model_id ?? ''),
      displayName: String(row.display_name ?? row.model_id ?? ''),
      isDefault: Boolean(row.is_default),
      providerDisplayName: providerMap.get(String(row.provider_id ?? '')) ?? 'Unknown Provider',
      capabilities: normalizeCapabilities(row.capabilities),
      contextLength: typeof row.context_length === 'number' ? row.context_length : null,
      ...context,
      metadata: (row.metadata ?? {}) as Json,
    }
  })
}

export const fetchEnabledModelsForProvider = async (
  userId: string,
  providerId: string,
): Promise<EnabledModelRecord[]> => {
  const all = await fetchEnabledModelsWithProviders(userId)
  return all.filter((item) => item.providerId === providerId)
}

export const fetchActiveProviderModelConfig = async (userId: string): Promise<{
  providerId: string | null
  enabledModelIds: string[]
  defaultModelId: string | null
}> => {
  const providers = await fetchLlmProviders(userId)
  const activeProvider = providers.find((item) => item.active) ?? null
  if (!activeProvider) {
    return { providerId: null, enabledModelIds: [], defaultModelId: null }
  }
  const scoped = await fetchEnabledModelsForProvider(userId, activeProvider.id)
  return {
    providerId: activeProvider.id,
    enabledModelIds: scoped.map((item) => item.modelId),
    defaultModelId: scoped.find((item) => item.isDefault)?.modelId ?? scoped[0]?.modelId ?? null,
  }
}

export const enableModelForProvider = async (
  userId: string,
  providerId: string,
  modelId: string,
  displayName: string,
  metadata: { capabilities?: ModelCapabilities; contextLength?: number | null } = {},
) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  // Prefer the owner-checked RPC so stale RLS policies cannot make manual model
  // enablement fail silently. Older deployments fall back to direct upsert.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any
  const rpcResult = await client.rpc('veyr_enable_model_v2', {
    p_provider_id: providerId,
    p_model_id: modelId,
    p_display_name: displayName,
    p_capabilities: metadata.capabilities ?? { text: true },
    p_context_length: metadata.contextLength ?? null,
  })
  if (!rpcResult.error) {
    notifyEnabledModelsChanged()
    return
  }
  const rpcMessage = String(rpcResult.error?.message ?? '')
  const rpcCode = String(rpcResult.error?.code ?? '')
  const functionMissing = rpcCode === 'PGRST202' || /veyr_enable_model_v2|function.*not found|schema cache/i.test(rpcMessage)
  if (!functionMissing) throw rpcResult.error

  const { error } = await supabase
    .from('enabled_models')
    .upsert({
      user_id: userId,
      provider_id: providerId,
      model_id: modelId,
      display_name: displayName,
      is_default: false,
      capabilities: metadata.capabilities ?? { text: true },
      context_length: metadata.contextLength ?? null,
    }, { onConflict: 'user_id,provider_id,model_id' })
  if (error) throw error
  notifyEnabledModelsChanged()
}

export const updateModelMetadataForProvider = async (
  userId: string,
  providerId: string,
  modelId: string,
  payload: { capabilities?: ModelCapabilities; contextLength?: number | null; metadata?: Json },
) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const update: Database['public']['Tables']['enabled_models']['Update'] = {}
  if (payload.capabilities) update.capabilities = payload.capabilities
  if ('contextLength' in payload) update.context_length = payload.contextLength ?? null
  if ('metadata' in payload) update.metadata = payload.metadata ?? {}
  if (Object.keys(update).length === 0) return

  const { error } = await supabase
    .from('enabled_models')
    .update(update)
    .eq('user_id', userId)
    .eq('provider_id', providerId)
    .eq('model_id', modelId)
  if (error) throw error
  notifyEnabledModelsChanged()
}

export const updateModelContextStrategy = async (
  userId: string,
  providerId: string,
  modelId: string,
  input: {
    mode: ModelContextMode
    value?: number | null
    reportedContextLength?: number | null
  },
) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const rows = await fetchEnabledModelsForProvider(userId, providerId)
  const current = rows.find((row) => row.modelId === modelId)
  if (!current) throw new Error('模型未启用')

  const reported = input.reportedContextLength === undefined
    ? current.reportedContextLength
    : positiveInteger(input.reportedContextLength)
  const requested = positiveInteger(input.value)
  let effective = reported
  if (input.mode === 'max') effective = requested ?? current.knownMaxContextLength ?? reported
  if (input.mode === 'custom') effective = requested ?? current.customContextLength ?? reported
  if (input.mode !== 'auto' && !effective) throw new Error('请填写有效的上下文上限')

  const previous = normalizeModelMetadata(current.metadata)
  const metadata = {
    ...previous,
    reported_context_length: reported,
    context_mode: input.mode,
    custom_context_length: input.mode === 'custom' ? effective : (current.customContextLength ?? null),
    known_max_context_length: input.mode === 'max' ? effective : (current.knownMaxContextLength ?? null),
  } as NonNullable<Json>

  // Require an actual updated row and verify the database's stored strategy.
  // A successful HTTP response with zero matching rows is not a successful save.
  const { data: saved, error } = await supabase
    .from('enabled_models')
    .update({ context_length: effective, metadata })
    .eq('user_id', userId)
    .eq('provider_id', providerId)
    .eq('model_id', modelId)
    .select('id,context_length,metadata')
    .single()
  if (error) throw error
  if (!saved || String(saved.id) !== current.id) throw new Error('模型上下文设置未写入')
  const savedFields = resolveContextFields(saved.context_length, saved.metadata)
  if (saved.context_length !== effective || savedFields.contextMode !== input.mode
    || (input.mode === 'max' && savedFields.knownMaxContextLength !== effective)
    || (input.mode === 'custom' && savedFields.customContextLength !== effective)) {
    throw new Error('上下文设置保存结果与请求不一致')
  }
  notifyEnabledModelsChanged()
  return { ...current, ...savedFields, contextLength: saved.context_length, metadata: saved.metadata ?? {} }
}

export const disableModelForProvider = async (userId: string, providerId: string, modelId: string) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const { error } = await supabase
    .from('enabled_models')
    .delete()
    .eq('user_id', userId)
    .eq('provider_id', providerId)
    .eq('model_id', modelId)
  if (error) throw error
  const remaining = await fetchEnabledModelsForProvider(userId, providerId)
  if (remaining.some((row) => row.modelId === modelId)) {
    throw new Error('停用模型未生效：数据库仍保留该模型。')
  }
  notifyEnabledModelsChanged()
}

export const setDefaultModelForProvider = async (userId: string, providerId: string, modelId: string) => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const { error } = await supabase.rpc('veyr_set_default_model', {
    p_provider_id: providerId,
    p_model_id: modelId,
  })
  if (error) throw error
  const rows = await fetchEnabledModelsForProvider(userId, providerId)
  if (!rows.some((row) => row.modelId === modelId && row.isDefault)) {
    throw new Error('Default model state did not persist')
  }
  notifyEnabledModelsChanged()
}
