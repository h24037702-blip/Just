import {
  createConversationDispatchClient,
  type ConversationDispatchOptions,
  type ConversationDispatchRequest,
} from '../lib/conversation-dispatch-client'
import { supabase, supabasePublicConfig } from '../supabase/client'
import { normalizeTurnSkillPolicy, type SkillRuntimeCatalogItem, type TurnSkillPolicy } from '../lib/autonomousSkills'

export const dispatchConversation = async (
  request: ConversationDispatchRequest,
  options?: ConversationDispatchOptions,
) => {
  if (!supabase || !supabasePublicConfig) {
    throw new Error('Supabase 客户端未配置')
  }
  const client = supabase

  const dispatchAuthenticatedConversation = createConversationDispatchClient({
    endpointUrl: `${supabasePublicConfig.url}/functions/v1/conversation-dispatch`,
    publishableKey: supabasePublicConfig.publishableKey,
    getAccessToken: async () => {
      const { data, error } = await client.auth.getSession()
      if (error) {
        throw error
      }
      return data.session?.access_token ?? null
    },
  })

  return dispatchAuthenticatedConversation(request, options)
}


export type ConversationRuntimePromptLayer = {
  slot: 'core' | 'behavior' | 'constraints' | 'user_background' | 'skill' | 'legacy'
  name: string
  version: number | null
  source: 'prompt_templates' | 'legacy_system_prompt'
}

export type ConversationRuntimeContextRecipe = {
  version: number
  historyScope: 'current_session'
  epoch: 'asia_shanghai_day' | 'session'
  selection: 'newest_within_token_budget'
  externalSources: string[]
  maxHistoryTokens: number | null
}

export type ConversationRuntimePrompt = {
  systemPrompt: string
  profileKey: string
  contextRecipe: ConversationRuntimeContextRecipe
  promptLayers: ConversationRuntimePromptLayer[]
  skillPromptNames: string[]
  optionalSkillPromptNames: string[]
  skillCatalog: SkillRuntimeCatalogItem[]
}

export const resolveConversationRuntimePrompt = async (
  sessionId: string,
  skillPolicy?: TurnSkillPolicy,
): Promise<ConversationRuntimePrompt> => {
  if (!supabase || !supabasePublicConfig) {
    throw new Error('Supabase 客户端未配置')
  }

  const { data, error } = await supabase.auth.getSession()
  if (error) {
    throw error
  }
  const accessToken = data.session?.access_token
  if (!accessToken) {
    throw new Error('登录状态异常，请重新登录')
  }

  const response = await fetch(
    `${supabasePublicConfig.url}/functions/v1/conversation-dispatch`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: supabasePublicConfig.publishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'runtime_prompt',
        session_id: sessionId,
        ...(skillPolicy
          ? {
              required_skill_names: skillPolicy.required,
              optional_skill_names: skillPolicy.optional,
            }
          : {}),
      }),
    },
  )
  const bodyText = await response.text()
  if (!response.ok) {
    let message = `会话 Prompt 解析失败（HTTP ${response.status}）`
    try {
      const payload = JSON.parse(bodyText) as { error?: unknown }
      if (typeof payload.error === 'string' && payload.error.trim()) {
        message = payload.error
      }
    } catch {
      // Keep the HTTP fallback message when the response is not JSON.
    }
    throw new Error(message)
  }

  const payload = JSON.parse(bodyText) as {
    system_prompt?: unknown
    profile_key?: unknown
    context_recipe?: unknown
    prompt_layers?: unknown
    skill_prompt_names?: unknown
    optional_skill_prompt_names?: unknown
    skill_catalog?: unknown
  }
  if (typeof payload.system_prompt !== 'string') {
    throw new Error('会话 Prompt 解析结果无效')
  }

  const rawRecipe = payload.context_recipe && typeof payload.context_recipe === 'object' && !Array.isArray(payload.context_recipe)
    ? payload.context_recipe as Record<string, unknown>
    : {}
  const rawExternalSources = Array.isArray(rawRecipe.external_sources)
    ? rawRecipe.external_sources.filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
    : []
  const maxHistoryTokens = typeof rawRecipe.max_history_tokens === 'number'
    && Number.isFinite(rawRecipe.max_history_tokens)
    && rawRecipe.max_history_tokens >= 512
    ? Math.floor(rawRecipe.max_history_tokens)
    : null
  const contextRecipe: ConversationRuntimeContextRecipe = {
    version: typeof rawRecipe.version === 'number' && Number.isInteger(rawRecipe.version)
      ? rawRecipe.version
      : 1,
    historyScope: 'current_session',
    epoch: rawRecipe.epoch === 'asia_shanghai_day' ? 'asia_shanghai_day' : 'session',
    selection: 'newest_within_token_budget',
    externalSources: rawExternalSources,
    maxHistoryTokens,
  }

  const promptLayers = Array.isArray(payload.prompt_layers)
    ? payload.prompt_layers.filter((item): item is ConversationRuntimePromptLayer => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false
        const row = item as Record<string, unknown>
        return typeof row.slot === 'string' && typeof row.name === 'string' && typeof row.source === 'string'
      })
    : []
  const skillPromptNames = Array.isArray(payload.skill_prompt_names)
    ? payload.skill_prompt_names.filter((item): item is string => typeof item === 'string')
    : []
  const optionalSkillPromptNames = Array.isArray(payload.optional_skill_prompt_names)
    ? payload.optional_skill_prompt_names.filter((item): item is string => typeof item === 'string')
    : []
  const policy = normalizeTurnSkillPolicy(skillPromptNames, optionalSkillPromptNames)
  const skillCatalog = Array.isArray(payload.skill_catalog)
    ? payload.skill_catalog.filter((item): item is SkillRuntimeCatalogItem => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false
        const row = item as Record<string, unknown>
        return typeof row.name === 'string'
          && typeof row.description === 'string'
          && typeof row.version === 'number'
          && typeof row.required === 'boolean'
      })
    : []

  return {
    systemPrompt: payload.system_prompt,
    profileKey: typeof payload.profile_key === 'string' ? payload.profile_key : '',
    contextRecipe,
    promptLayers,
    skillPromptNames: policy.required,
    optionalSkillPromptNames: policy.optional,
    skillCatalog,
  }
}

export type {
  ConversationDispatchOptions,
  ConversationDispatchRequest,
  ConversationDispatchResponse,
} from '../lib/conversation-dispatch-client'
