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
  characters: number
  estimatedTokens: number
}

export type ConversationRuntimeContextRecipe = {
  maxHistoryTokens: number | null
  externalSources: string[]
}

export type ConversationRuntimePrompt = {
  systemPrompt: string
  profileKey: string
  promptLayers: ConversationRuntimePromptLayer[]
  skillPromptNames: string[]
  optionalSkillPromptNames: string[]
  skillCatalog: SkillRuntimeCatalogItem[]
  contextRecipe: ConversationRuntimeContextRecipe
  compositionFingerprint: string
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
    prompt_layers?: unknown
    skill_prompt_names?: unknown
    optional_skill_prompt_names?: unknown
    skill_catalog?: unknown
    context_recipe?: unknown
    composition_fingerprint?: unknown
  }
  if (typeof payload.system_prompt !== 'string') {
    throw new Error('会话 Prompt 解析结果无效')
  }

  const promptLayers = Array.isArray(payload.prompt_layers)
    ? payload.prompt_layers.filter((item): item is ConversationRuntimePromptLayer => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false
        const row = item as Record<string, unknown>
        return typeof row.slot === 'string' && typeof row.name === 'string' && typeof row.source === 'string'
      }).map((item) => ({
        ...item,
        characters: typeof (item as unknown as Record<string, unknown>).characters === 'number'
          ? Number((item as unknown as Record<string, unknown>).characters)
          : 0,
        estimatedTokens: typeof (item as unknown as Record<string, unknown>).estimated_tokens === 'number'
          ? Number((item as unknown as Record<string, unknown>).estimated_tokens)
          : 0,
      }))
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

  const contextRecipeRow = payload.context_recipe && typeof payload.context_recipe === 'object' && !Array.isArray(payload.context_recipe)
    ? payload.context_recipe as Record<string, unknown>
    : {}
  const rawHistoryLimit = contextRecipeRow.max_history_tokens
  const contextRecipe: ConversationRuntimeContextRecipe = {
    maxHistoryTokens: typeof rawHistoryLimit === 'number' && Number.isFinite(rawHistoryLimit)
      ? Math.max(512, Math.floor(rawHistoryLimit))
      : null,
    externalSources: Array.isArray(contextRecipeRow.external_sources)
      ? contextRecipeRow.external_sources.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [],
  }

  return {
    systemPrompt: payload.system_prompt,
    profileKey: typeof payload.profile_key === 'string' ? payload.profile_key : '',
    promptLayers,
    skillPromptNames: policy.required,
    optionalSkillPromptNames: policy.optional,
    skillCatalog,
    contextRecipe,
    compositionFingerprint: typeof payload.composition_fingerprint === 'string'
      ? payload.composition_fingerprint
      : '',
  }
}

export type {
  ConversationDispatchOptions,
  ConversationDispatchRequest,
  ConversationDispatchResponse,
} from '../lib/conversation-dispatch-client'
