import type { VeyrAffectDiagnostic, VeyrAffectSnapshot } from '../lib/affectEngine'
import type { VeyrResponsePatternState } from '../lib/responsePatternState'
import { supabase, supabasePublicConfig } from '../supabase/client'

export type ContextInspectorMessage = {
  index: number
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool'
  content: string
  imagePlaceholderCount: number
}

export type ContextInspectorResult = {
  mode: 'context_inspector'
  exact: boolean
  provider: {
    name: string
    source: 'database' | 'openrouter-fallback' | string
  }
  model: {
    id: string
    contextLength: number
    capabilities: Record<string, boolean>
  }
  vision: {
    requestedAssetCount: number
    supportedByModel: boolean
    note: string | null
  }
  reasoning: {
    enabled: boolean
    requestedEffort: 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | null
    resolvedEffort: string | null
    note: string | null
  }
  veyrState?: {
    affect: VeyrAffectSnapshot | null
    affectDiagnostic: VeyrAffectDiagnostic | null
    responsePattern: VeyrResponsePatternState | null
  }
  relayShield?: {
    mode: 'off' | 'lite' | string
    applied: boolean
    scope: 'ordinary-chat' | string
    overheadCharacters: number
    estimatedTokens: number
  }
  veyrBase?: {
    enabled: boolean
    applied: boolean
    surface: string | null
    requestedDepth: number | null
    resolvedDepth: number | null
    preferredRole: 'system' | 'user' | null
    resolvedRole: 'system' | 'user' | null
    promptName: string | null
    promptVersion: number | null
    note: string | null
  }
  runtime?: {
    surface: 'chat' | string
    profileKey: string
    compositionFingerprint?: string
    promptLayers: Array<{
      slot: 'core' | 'behavior' | 'constraints' | 'user_background' | 'skill' | 'legacy'
      name: string
      version: number | null
      source: 'prompt_templates' | 'legacy_system_prompt'
      characters?: number
      estimatedTokens?: number
    }>
    skillNames: string[]
    skillPolicy?: {
      requiredNames: string[]
      optionalNames: string[]
      catalog: Array<{
        name: string
        description: string
        version: number
        required: boolean
      }>
    }
    toolNames: string[]
    toolsNote: string | null
    toolSelection?: {
      dailyEnabled: boolean
      archiveEnabled: boolean
      searchEnabled: boolean
      specialSourceEnabled: boolean
      externalMcpEnabled: boolean
      searchMode: 'manual' | 'automatic' | 'off'
      searchReason: string | null
      searchRouterSources: string[]
      dailyToolNames: string[]
      archiveToolNames: string[]
      searchToolNames: string[]
      specialSourceToolNames: string[]
      intentGatedToolNames: string[]
      archiveRecallToolNames: string[]
      alwaysOnToolNames: string[]
      finalToolNames: string[]
    }
  }
  tokenEstimate: number
  cacheBreakdown?: {
    scope: 'messages-only'
    stablePrefixTokens: number
    canonicalHistoryTokens: number
    turnContextTokens: number
    reusablePrefixTokens: number
    reusablePrefixRatio: number
    stablePrefixMessageCount: number
    commonPrefixMessageCount: number
    firstChangedLayer: 'stable-prefix' | 'turn-context' | 'tail-context' | 'none'
    toolSchemaTokens: number | null
    toolSchemaExact: boolean
    toolSchemaNote: string | null
  }
  historyMessageCount: number
  branchTipMessageId: string | null
  compression: {
    module: 'chat' | 'rp' | null
    enabled: boolean
    source: 'none' | 'full-history' | 'cached-summary' | 'would-resummarize'
    wouldResummarize: boolean
    cachedSummaryUsed: boolean
    keepRecentMessages: number | null
    contextLimit: number | null
    triggerLimit: number | null
    compressedUpToMessageId: string | null
    hardInputLimit?: number
    importantTriggerLimit?: number
    protectedMessageCount?: number
    protectedCompressionCount?: number
    projectedTokens?: number
    activeTokens?: number
  }
  messages: ContextInspectorMessage[]
}

export type InspectChatContextRequest = {
  messages: Array<{ role: 'system' | 'developer' | 'user' | 'assistant' | 'tool'; content: string }>
  modelId: string
  conversationId: string
  branchTipMessageId?: string | null
  clientHistoryComplete?: boolean
  module?: string
  visionAssetIds?: string[]
  pinnedPrefixMessageCount?: number
  turnContextMessages?: Array<{ role: 'system' | 'developer' | 'user'; content: string }>
  workflowTailReminder?: string
  workflowAssistantPrefill?: string
  reasoning?: boolean | { effort?: 'auto' | 'low' | 'medium' | 'high' | 'xhigh' }
  veyrBase?: {
    surface?: 'lounge' | 'bubble' | string
    enabled?: boolean
    depth?: number
    preferredRole?: 'system' | 'user'
  }
}

export const inspectChatContext = async (
  request: InspectChatContextRequest,
): Promise<ContextInspectorResult> => {
  if (!supabase || !supabasePublicConfig) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  const accessToken = data.session?.access_token
  if (!accessToken) throw new Error('登录状态异常，请重新登录')

  const response = await fetch(`${supabasePublicConfig.url}/functions/v1/openrouter-chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: supabasePublicConfig.publishableKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...request,
      mode: 'context_inspector',
      stream: false,
    }),
  })
  const bodyText = await response.text()
  if (!response.ok) {
    let message = `上下文检查失败（HTTP ${response.status}）`
    try {
      const payload = JSON.parse(bodyText) as { error?: unknown }
      if (typeof payload.error === 'string' && payload.error.trim()) message = payload.error
    } catch {
      // Preserve the HTTP fallback for non-JSON responses.
    }
    throw new Error(message)
  }
  return JSON.parse(bodyText) as ContextInspectorResult
}
