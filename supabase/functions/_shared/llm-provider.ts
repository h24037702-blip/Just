import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  buildProviderEndpoints,
  buildResponsesInput,
  extractResponsesText,
  responsesToChatCompletion,
  shouldFallbackProtocol,
} from './provider-protocol.ts'
import { assertProviderCredentialBinding, assertSafeProviderBaseUrl, resolveProviderApiKey } from './provider-security.ts'

export type LlmMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
}

export type RuntimeLlmProvider = {
  id: string | null
  name: string
  displayName: string
  baseUrl: string
  secretName: string
  apiKey: string
  defaultModelId: string | null
  enabledModelIds: string[]
  source: 'database' | 'openrouter-fallback'
}

type ProviderRow = {
  id: string
  name: string | null
  display_name: string | null
  base_url: string | null
  secret_name: string | null
  api_key: string | null
}

type EnabledModelRow = {
  model_id: string | null
  is_default: boolean | null
  enabled_at: string | null
}

const VENDOR_PREFIXES_TO_STRIP = [
  'anthropic/',
  'openai/',
  'google/',
  'deepseek/',
  'qwen/',
  'meta-llama/',
  'mistralai/',
  'x-ai/',
  'cohere/',
  'perplexity/',
  'moonshotai/',
  'zhipuai/',
] as const

const PROVIDERS_KEEP_VENDOR_PREFIX = new Set(['openrouter'])

const normalizeProviderName = (value: string | null | undefined) => value?.trim().toLowerCase() ?? ''

export const normalizeModelIdForProvider = (modelId: string, providerName: string): string => {
  const normalizedProvider = normalizeProviderName(providerName)
  if (PROVIDERS_KEEP_VENDOR_PREFIX.has(normalizedProvider)) return modelId.trim()

  let normalized = modelId.trim()
  const lower = normalized.toLowerCase()
  for (const prefix of VENDOR_PREFIXES_TO_STRIP) {
    if (lower.startsWith(prefix)) {
      normalized = normalized.slice(prefix.length)
      break
    }
  }

  if (normalized.toLowerCase().startsWith('claude-')) {
    normalized = normalized.replace(/(\d+)\.(\d+)/g, '$1-$2')
  }

  return normalized
}

const fetchEnabledModels = async (
  supabase: SupabaseClient,
  userId: string,
  providerId: string,
): Promise<{ defaultModelId: string | null; enabledModelIds: string[] }> => {
  const { data, error } = await supabase
    .from('enabled_models')
    .select('model_id,is_default,enabled_at')
    .eq('user_id', userId)
    .eq('provider_id', providerId)
    .order('is_default', { ascending: false })
    .order('enabled_at', { ascending: true })

  if (error || !data) return { defaultModelId: null, enabledModelIds: [] }
  const rows = data as EnabledModelRow[]
  const enabledModelIds = rows
    .map((row) => row.model_id?.trim() ?? '')
    .filter(Boolean)
  const defaultModelId = rows.find((row) => row.is_default && row.model_id?.trim())?.model_id?.trim()
    || enabledModelIds[0]
    || null
  return { defaultModelId, enabledModelIds }
}

export const resolveLlmProviderById = async (
  supabase: SupabaseClient,
  userId: string,
  providerId: string,
): Promise<RuntimeLlmProvider | null> => {
  const { data, error } = await supabase
    .from('llm_providers')
    .select('id,name,display_name,base_url,secret_name,api_key')
    .eq('user_id', userId)
    .eq('id', providerId)
    .maybeSingle<ProviderRow>()

  if (error || !data) return null
  const rawBaseUrl = data.base_url?.trim() ?? ''
  const secretName = data.secret_name?.trim() ?? ''
  const visibleApiKey = data.api_key?.trim() ?? ''
  let baseUrl = ''
  try {
    baseUrl = visibleApiKey
      ? assertSafeProviderBaseUrl(rawBaseUrl)
      : assertProviderCredentialBinding(rawBaseUrl, secretName)
  } catch { return null }
  const apiKey = visibleApiKey || resolveProviderApiKey(secretName)
  if (!baseUrl || !apiKey) return null
  const models = await fetchEnabledModels(supabase, userId, data.id)
  return {
    id: data.id,
    name: data.name?.trim() || 'custom',
    displayName: data.display_name?.trim() || data.name?.trim() || 'Custom Provider',
    baseUrl,
    secretName,
    apiKey,
    defaultModelId: models.defaultModelId,
    enabledModelIds: models.enabledModelIds,
    source: 'database',
  }
}

export const resolveActiveLlmProvider = async (
  supabase: SupabaseClient,
  userId: string,
): Promise<RuntimeLlmProvider | null> => {
  const { data, error } = await supabase
    .from('llm_providers')
    .select('id,name,display_name,base_url,secret_name,api_key')
    .eq('user_id', userId)
    .eq('active', true)
    .order('priority', { ascending: true })
    .limit(1)
    .maybeSingle<ProviderRow>()

  if (error) return null
  if (data) {
    const rawBaseUrl = data.base_url?.trim() ?? ''
    const secretName = data.secret_name?.trim() ?? ''
    const visibleApiKey = data.api_key?.trim() ?? ''
    let baseUrl = ''
    try {
      baseUrl = visibleApiKey
        ? assertSafeProviderBaseUrl(rawBaseUrl)
        : assertProviderCredentialBinding(rawBaseUrl, secretName)
    } catch { return null }
    const apiKey = visibleApiKey || resolveProviderApiKey(secretName)
    if (!baseUrl || !apiKey) return null
    const models = await fetchEnabledModels(supabase, userId, data.id)
    return {
      id: data.id,
      name: data.name?.trim() || 'custom',
      displayName: data.display_name?.trim() || data.name?.trim() || 'Custom Provider',
      baseUrl,
      secretName,
      apiKey,
      defaultModelId: models.defaultModelId,
      enabledModelIds: models.enabledModelIds,
      source: 'database',
    }
  }

  const { count, error: countError } = await supabase
    .from('llm_providers')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
  if (countError || (count ?? 0) > 0) return null

  const fallbackKey = Deno.env.get('OPENROUTER_API_KEY')?.trim() ?? ''
  if (!fallbackKey) return null

  return {
    id: null,
    name: 'openrouter',
    displayName: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    secretName: 'OPENROUTER_API_KEY',
    apiKey: fallbackKey,
    defaultModelId: null,
    enabledModelIds: [],
    source: 'openrouter-fallback',
  }
}

export const chooseProviderModel = (
  provider: RuntimeLlmProvider,
  ...candidates: Array<string | null | undefined>
): string | null => {
  const normalizedCandidates = candidates
    .map((candidate) => candidate?.trim() ?? '')
    .filter(Boolean)

  if (provider.source === 'database') {
    // Canonical database Providers may only use models explicitly enabled for
    // that Provider. Legacy user_settings.default_model must never resurrect a
    // disabled/unconfigured model when enabled_models is empty.
    if (provider.enabledModelIds.length === 0) return null
    for (const candidate of normalizedCandidates) {
      if (provider.enabledModelIds.includes(candidate)) return candidate
    }
    return provider.defaultModelId?.trim() || provider.enabledModelIds[0] || null
  }

  return normalizedCandidates[0] || provider.defaultModelId?.trim() || null
}

const flattenTextParts = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value
    .map((part) => {
      if (typeof part === 'string') return part
      if (!part || typeof part !== 'object') return ''
      const row = part as Record<string, unknown>
      if (typeof row.text === 'string') return row.text
      if (typeof row.content === 'string') return row.content
      return ''
    })
    .filter(Boolean)
    .join('')
}

export const extractProviderText = (payload: Record<string, unknown>): string => {
  const choice = (payload.choices as unknown[] | undefined)?.[0] as Record<string, unknown> | undefined
  const message = (choice?.message as Record<string, unknown> | undefined) ?? choice ?? {}
  const candidates = [
    flattenTextParts(message.content),
    typeof choice?.text === 'string' ? choice.text : '',
    flattenTextParts(payload.output_text),
    flattenTextParts(payload.output),
  ]
  return (candidates.find((value) => value.trim()) ?? '').trim()
}

export const callProviderChat = async ({
  provider,
  modelId,
  messages,
  temperature,
  topP,
  maxTokens,
}: {
  provider: RuntimeLlmProvider
  modelId: string
  messages: LlmMessage[]
  temperature?: number
  topP?: number
  maxTokens?: number
}): Promise<{ content: string; status: number; error: string | null }> => {
  if (!provider.apiKey) {
    return {
      content: '',
      status: 500,
      error: `当前 Provider「${provider.displayName}」缺少 Secret：${provider.secretName}`,
    }
  }

  const providerName = normalizeProviderName(provider.name)
  const upstreamModelId = normalizeModelIdForProvider(modelId, provider.name)
  const isAiHubMix = providerName === 'aihubmix'
  const isGpt5Family = /^gpt-5(?:[.-]|$)/i.test(upstreamModelId)
  const isClaudeModel = upstreamModelId.toLowerCase().includes('claude')
  const endpoints = buildProviderEndpoints(provider.baseUrl, provider.name)

  for (let index = 0; index < endpoints.length; index += 1) {
    const endpoint = endpoints[index]
    const headers: Record<string, string> = {
      Authorization: `Bearer ${provider.apiKey}`,
      'Content-Type': 'application/json',
    }

    let payload: Record<string, unknown>
    if (endpoint.protocol === 'responses') {
      payload = {
        model: upstreamModelId,
        stream: false,
        input: buildResponsesInput(messages),
      }
      if (temperature !== undefined) payload.temperature = temperature
      if (topP !== undefined) payload.top_p = topP
      if (maxTokens !== undefined) payload.max_output_tokens = maxTokens
    } else {
      let outgoingMessages = messages
      let topLevelSystem: string | null = null
      if (isAiHubMix && isClaudeModel) {
        const systemParts = messages
          .filter((message) => message.role === 'system')
          .map((message) => message.content)
          .filter(Boolean)
        outgoingMessages = messages.filter((message) => message.role !== 'system')
        if (systemParts.length > 0) topLevelSystem = systemParts.join('\n')
      }

      payload = {
        model: upstreamModelId,
        stream: false,
        messages: outgoingMessages,
      }

      if (isAiHubMix && isGpt5Family) {
        if (maxTokens !== undefined) payload.max_completion_tokens = maxTokens
      } else if (isAiHubMix && isClaudeModel) {
        if (temperature !== undefined) payload.temperature = temperature
        if (maxTokens !== undefined) payload.max_tokens = maxTokens
      } else {
        if (temperature !== undefined) payload.temperature = temperature
        if (topP !== undefined) payload.top_p = topP
        if (maxTokens !== undefined) payload.max_tokens = maxTokens
      }
      if (topLevelSystem !== null) payload.system = topLevelSystem
      if (isAiHubMix && isGpt5Family) headers['X-Use-Responses-Enabled'] = 'true'
    }

    const upstream = await fetch(endpoint.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      // Provider endpoints are credential-bearing requests. Never forward an
      // Authorization header across an upstream redirect.
      redirect: 'error',
    })
    const raw = await upstream.text()

    if (!upstream.ok) {
      const hasFallback = index < endpoints.length - 1
      if (hasFallback && shouldFallbackProtocol(upstream.status, raw)) continue
      return { content: '', status: upstream.status, error: raw || '模型调用失败' }
    }

    let parsed: Record<string, unknown>
    try {
      parsed = raw ? JSON.parse(raw) as Record<string, unknown> : {}
    } catch {
      return { content: raw.trim(), status: upstream.status, error: null }
    }

    if (endpoint.protocol === 'responses') {
      const normalized = responsesToChatCompletion(parsed, upstreamModelId)
      const content = extractResponsesText(parsed)
        || extractProviderText(normalized)
      if (!content) return { content: '', status: 502, error: '模型返回为空' }
      return { content, status: upstream.status, error: null }
    }

    const content = extractProviderText(parsed)
    if (!content) return { content: '', status: 502, error: '模型返回为空' }
    return { content, status: upstream.status, error: null }
  }

  return { content: '', status: 502, error: '没有可用的 Provider API 协议' }
}
