import {
  createConversationDispatchClient,
  type ConversationDispatchOptions,
  type ConversationDispatchRequest,
} from '../lib/conversation-dispatch-client'
import { supabase, supabasePublicConfig } from '../supabase/client'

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

export type ConversationRuntimePrompt = {
  systemPrompt: string
  profileKey: string
  promptLayers: ConversationRuntimePromptLayer[]
  skillPromptNames: string[]
}

export const resolveConversationRuntimePrompt = async (
  sessionId: string,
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
      body: JSON.stringify({ mode: 'runtime_prompt', session_id: sessionId }),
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
  }
  if (typeof payload.system_prompt !== 'string') {
    throw new Error('会话 Prompt 解析结果无效')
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

  return {
    systemPrompt: payload.system_prompt,
    profileKey: typeof payload.profile_key === 'string' ? payload.profile_key : '',
    promptLayers,
    skillPromptNames,
  }
}

export type {
  ConversationDispatchOptions,
  ConversationDispatchRequest,
  ConversationDispatchResponse,
} from '../lib/conversation-dispatch-client'
