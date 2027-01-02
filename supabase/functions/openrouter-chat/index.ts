import { getSupabaseAdminKey, isApprovedSupabaseSecretKey } from '../_shared/supabase_secret.ts'
import { getOwnerUserId } from '../_shared/owner.ts'
import { isAllowedBrowserOrigin } from '../_shared/cors.ts'
import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { consumeQuota } from '../_shared/quota.ts'
import {
  resolveCompressionModule,
  shouldInjectChitchatMemory,
} from './context-contract.ts'
import { applyAnthropicPromptCaching } from './prompt-cache.ts'
import { applyOrSolPolicy, isOrSolRoute, type OrSolPolicy } from '../_shared/or-sol-policy.ts'
import { stripEmbeddedThinkTags } from '../_shared/assistant-content.ts'
import { summaryWriteRange, knownContextMaximum } from '../_shared/chat-capacity.ts'
import {
  buildProviderEndpoints,
  isZenMuxOpenAiRoute,
  isOpenRouterApiUrl,
  buildResponsesInput,
  stableHistoryPrefixCount,
  leadingStableInstructionCount,
  keepClaudeTurnInstructionsInPlace,
  chatMessageContentText,
  convertToolChoiceForResponses,
  convertToolsForResponses,
  normalizeModelIdForProvider,
  responsesToChatCompletion,
  shouldFallbackProtocol,
  transformResponsesSseToChat,
  type ChatMessageContent,
  type ChatImageUrlPart,
  type ProviderProtocol,
} from '../_shared/provider-protocol.ts'
import { assertProviderCredentialBinding, assertSafeProviderBaseUrl, resolveProviderApiKey } from '../_shared/provider-security.ts'
import { probeImageProvider } from '../_shared/image-provider.ts'
import { resolveLlmProviderById } from '../_shared/llm-provider.ts'
import { callProviderEmbeddings } from '../_shared/embedding-provider.ts'
import {
  estimateTextTokens as estimateMessageTokens,
  estimateToolSchemaTokens,
  sha256Hex,
  stableSerialize,
} from '../_shared/veyr_context_runtime.ts'
import {
  CROSS_THREAD_FIXED_VEYR_BACKGROUND,
  buildDeterministicHandoffRawTail,
  composeStoredChatHandoff,
  parseSummaryRefreshOutput,
  shouldRefreshHandoff,
  type SummaryRefreshOutput,
} from '../_shared/veyr_handoff.ts'
import {
  applyPluginHookEffects,
  applyPluginMessageMiddleware,
  applyPluginRequestPatches,
  collectPluginAssistantPrefills,
  invokePluginHooks,
  loadPluginRuntimeContext,
  type PluginAssistantPrefillCandidate,
  type PluginHookEffect,
  type PluginRuntimeContext,
} from '../_shared/plugin-host-runtime.ts'
import {
  applyRelayShieldLiteMessages,
  normalizeRelayShieldMode,
  RELAY_SHIELD_LITE_HEADER,
  type RelayShieldMode,
} from '../_shared/relay-shield.ts'

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined

const DAILY_QUOTA = 1000

type OpenAiMessage = {
  role: 'user' | 'assistant' | 'system' | 'developer' | 'tool'
  content: ChatMessageContent
  tool_calls?: unknown
  reasoning_details?: unknown
  tool_call_id?: string
}

import {
  acceptProtectedSummaries,
  heldPrefix,
  planOrdinarySummary,
  readProtectionMark,
  readProtectedSnapshots,
  resolveSummaryThresholds,
  selectProtectedForCompression,
  shouldRefreshChatSummary,
  type ProtectionMark,
  type ProtectedSelection,
  type ProtectedSnapshots,
} from '../_shared/chat_summary_protection.ts'

type OpenRouterPayload = {
  messages: OpenAiMessage[]
  mode?: 'context_inspector' | 'vision_diagnostic' | 'image_diagnostic' | 'rp_summary' | 'chat_summary'
  model?: string
  modelId?: string
  providerId?: string
  providerExtraBody?: Record<string, unknown>
  orSolPolicy?: OrSolPolicy
  providerHeaders?: Record<string, string>
  conversationId?: string
  branchTipMessageId?: string
  clientHistoryComplete?: boolean
  temperature?: number
  top_p?: number
  frequency_penalty?: number
  max_tokens?: number
  reasoning?: boolean | Record<string, unknown>
  tools?: unknown[]
  tool_choice?: unknown
  stream?: boolean
  module?: 'snack-feed' | 'syzygy-feed' | 'bubble-chat' | 'rp-room' | string
  rpKeepRecentMessages?: number
  debug?: boolean
  extra?: Record<string, unknown>
  visionAssetIds?: string[]
  visionDigestAssetIds?: string[]
  pinnedPrefixMessageCount?: number
  turnContextMessages?: OpenAiMessage[]
  replyQuoteIds?: string[]
  workflowTailReminder?: string
  workflowAssistantPrefill?: string
  generationId?: string
  generationAttempt?: number
  generationRound?: number
  generationTail?: OpenAiMessage[]
  pluginSafeMode?: boolean
  veyrBase?: {
    surface?: 'lounge' | 'bubble' | string
    enabled?: boolean
    depth?: number
    preferredRole?: 'system' | 'user'
  }
}

type StoredMessageRow = {
  id: string
  role: string // RP history also stores character names.
  content: string
  protection?: ProtectionMark
}

type CompressionCacheRow = {
  module: 'chat' | 'rp'
  conversation_id: string
  compressed_up_to_message_id: string | null
  summary_text: string
  updated_at?: string
  branch_tip_message_id?: string | null
  summary_paused?: boolean
  previous_summary_text?: string | null
  previous_compressed_up_to_message_id?: string | null
  previous_saved_at?: string | null
  summary_refresh_count?: number
  protected_messages?: unknown
  previous_protected_messages?: unknown
}

type UserCompressionSettings = {
  default_model: string | null
  compression_enabled: boolean | null
  compression_trigger_ratio: number | null
  compression_keep_recent_messages: number | null
  compression_refresh_messages: number | null
  chat_summary_max_tokens: number | null
  rp_summary_max_tokens: number | null
  summarizer_model: string | null
}

type RpSessionCompressionSettingsRow = {
  rp_context_token_limit: number | null
  rp_keep_recent_messages: number | null
  settings: Record<string, unknown> | null
}

type RpSummaryPreviousSnapshot = {
  summary_text: string
  compressed_up_to_message_id: string
  branch_tip_message_id?: string | null
  saved_at: string
}

type AuthUserResponse = {
  id: string
}

type GenerationRoundClaim =
  | { action: 'none' | 'execute' }
  | { action: 'pending' | 'failed'; message: string }
  | { action: 'replay'; status: number; contentType: string; body: string; headers: Record<string, string> }

type RuntimeCompressionResult = {
  messages: OpenAiMessage[]
  cacheWriteFailed: boolean
  cacheWriteSucceeded: boolean
  cacheWriteErrorMessage: string | null
  blockedReason?: string
  contextBreakdown?: ChatContextBreakdown
}

type ChatContextBreakdown = {
  summaryUsed: boolean
  summaryTokens: number
  protectedTokens: number
  rawHistoryTokens: number
  pinnedTokens: number
  rawBranchTokens: number
}

type RuntimeContextInspection = {
  exact: boolean
  messages: OpenAiMessage[]
  tokenEstimate: number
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
}

const isAllowedOrigin = (origin: string | null) => {
  if (!origin) {
    return true
  }
  return isAllowedBrowserOrigin(origin)
}

const buildCorsHeaders = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin ?? '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-veyr-worker-generation-id, x-veyr-worker-claim-token',
  'Access-Control-Expose-Headers': 'x-rp-compression-cache-write,x-rp-compression-cache-error,x-veyr-provider,x-veyr-provider-protocol,x-veyr-model,x-veyr-memory-ids,x-veyr-context-estimate,x-veyr-reasoning-sent',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
})

const MEMORY_CONTINUITY_ANCHOR =
  '【维尔连续记忆】这些内容是维尔为了继续和咪咪自然地生活、聊天、创作与做事而保留下来的连续记忆。把它们直接当作自己已经拥有的上下文来吸收。原有名字、主体身份、关系称呼、归属和谁说过/做过什么保持原样；若条目以“我”书写，“我”指 Veyr。来源明确建立的信息直接沿用，来源空缺的部分保持未知。记忆提供事实与连续性；当前回复自行按最新 Style / Voice 重新组织句法、修辞和段落结构。'

const PENDING_MEMORY_NOTE =
  '【待审记忆】Pending 条目提供连续性线索；尚未确认的细节保持待定，已经出现的语气、关系和上下文信息可以用于理解当前对话。'

const buildMemoryMessage = (confirmedMemories: string[], pendingMemories: string[]): OpenAiMessage => ({
  role: 'system',
  content: [
    MEMORY_CONTINUITY_ANCHOR,
    PENDING_MEMORY_NOTE,
    '【已确认记忆】',
    ...(confirmedMemories.length > 0
      ? confirmedMemories.map((content) => `- ${sanitizeModelFacingContinuityText(content)}`)
      : ['- （无）']),
    '【待审记忆，仅作线索】',
    ...(pendingMemories.length > 0
      ? pendingMemories.map((content) => `- ${sanitizeModelFacingContinuityText(content)}`)
      : ['- （无）']),
  ].join('\n'),
})

const resolvePinnedPrefixMessageCount = (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
) => {
  const raw = payload.pinnedPrefixMessageCount
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0
  return Math.min(messages.length, Math.max(0, Math.trunc(raw)))
}

const resolvePinnedContextMessages = (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
) => {
  const pinnedCount = resolvePinnedPrefixMessageCount(payload, messages)
  const pinned = messages.slice(0, pinnedCount)
  // New Chat requests carry turn-local instructions separately. Only the stable
  // prefix participates in history reconstruction / upstream prompt caching.
  if (Array.isArray(payload.turnContextMessages)) return pinned
  // Legacy callers may still place request-only system/developer messages in
  // messages; retain the previous behavior until every surface adopts the contract.
  const laterInstructionMessages = messages
    .slice(pinnedCount)
    .filter((message) => message.role === 'system' || message.role === 'developer')
  return [...pinned, ...laterInstructionMessages]
}

const normalizeTurnContextMessages = (value: unknown): OpenAiMessage[] => {
  if (!Array.isArray(value)) return []
  return value
    .filter((message): message is OpenAiMessage =>
      Boolean(message && typeof message === 'object' && !Array.isArray(message)
        && ['system', 'developer', 'user'].includes((message as OpenAiMessage).role)))
    .map((message) => ({
      role: message.role,
      content: chatMessageContentText(message.content).trim(),
    }))
    .filter((message) => Boolean(message.content))
    .slice(-32)
}

const insertTurnContextMessages = (
  messages: OpenAiMessage[],
  turnContextMessages: unknown,
): OpenAiMessage[] => {
  const turnContext = normalizeTurnContextMessages(turnContextMessages)
  if (turnContext.length === 0) return messages
  const lastUserIndex = [...messages].map((message) => message.role).lastIndexOf('user')
  if (lastUserIndex < 0) return [...messages, ...turnContext]
  return [
    ...messages.slice(0, lastUserIndex),
    ...turnContext,
    ...messages.slice(lastUserIndex),
  ]
}

const appendWorkflowTailReminder = (
  messages: OpenAiMessage[],
  reminder: string | null | undefined,
): OpenAiMessage[] => {
  const trimmed = reminder?.trim()
  if (!trimmed) return messages
  const next = [...messages]
  for (let index = next.length - 1; index >= 0; index -= 1) {
    const message = next[index]
    if (message?.role !== 'user') continue
    const current = chatMessageContentText(message.content)
    if (current.endsWith(trimmed)) return next
    next[index] = {
      ...message,
      content: current ? `${current}\n\n${trimmed}` : trimmed,
    }
    return next
  }
  return next
}

const injectMemoryBlock = (messages: OpenAiMessage[], memoryMessage: OpenAiMessage) => {
  if (messages.length === 0) {
    return [memoryMessage]
  }
  const firstUserIndex = messages.findIndex((message) => message.role === 'user')
  if (firstUserIndex <= 0) {
    return [memoryMessage, ...messages]
  }
  const lastSystemIndexBeforeUser = messages
    .slice(0, firstUserIndex)
    .reduce((lastIndex, message, index) => (message.role === 'system' ? index : lastIndex), -1)

  if (lastSystemIndexBeforeUser >= 0) {
    const insertIndex = lastSystemIndexBeforeUser + 1
    return [...messages.slice(0, insertIndex), memoryMessage, ...messages.slice(insertIndex)]
  }
  return [...messages.slice(0, firstUserIndex), memoryMessage, ...messages.slice(firstUserIndex)]
}

const shouldInjectSnackFeedMemory = (payload: OpenRouterPayload) => payload.module === 'snack-feed'
const shouldInjectLanguagePracticeMemory = (payload: OpenRouterPayload) => payload.module === 'language-practice'

type ReasoningEffortIntent = 'auto' | 'low' | 'medium' | 'high' | 'xhigh'
type ProviderReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

const resolveReasoningEffort = (reasoning: OpenRouterPayload['reasoning']): ReasoningEffortIntent => {
  if (reasoning === true) return 'medium'
  if (reasoning && typeof reasoning === 'object' && !Array.isArray(reasoning)) {
    const effort = reasoning.effort
    if (effort === 'auto' || effort === 'low' || effort === 'medium' || effort === 'high' || effort === 'xhigh') {
      return effort
    }
  }
  return 'auto'
}

const reasoningRequested = (reasoning: OpenRouterPayload['reasoning']) =>
  reasoning === true || Boolean(reasoning && typeof reasoning === 'object' && !Array.isArray(reasoning))

type RuntimeProviderConfig = {
  provider: string
  baseUrl: string
  apiKey: string
  defaultModelId: string | null
  enabledModelIds: string[]
  contextLengthByModel: Record<string, number>
  knownMaxContextLengthByModel?: Record<string, number>
  capabilitiesByModel: Record<string, Record<string, boolean>>
  relayShieldMode: RelayShieldMode
  source: 'database' | 'openrouter-fallback'
}

type ActiveProviderRow = {
  id: string
  name: string | null
  base_url: string | null
  secret_name: string | null
  api_key: string | null
  relay_shield_mode: string | null
}

type ActiveEnabledModelRow = {
  model_id: string | null
  is_default: boolean | null
  enabled_at: string | null
  context_length: number | null
  metadata?: unknown
  capabilities: Record<string, boolean> | null
}

class ProviderConfigurationError extends Error {
  status: number
  constructor(message: string, status = 409) {
    super(message)
    this.name = 'ProviderConfigurationError'
    this.status = status
  }
}

type BuildProviderRequestOptions = {
  resolvedModelId: string
  messages: OpenAiMessage[]
  temperature: number | undefined
  top_p: number | undefined
  frequency_penalty?: number
  max_tokens: number | undefined
  reasoning: OpenRouterPayload['reasoning']
  tools?: unknown[]
  tool_choice?: unknown
  stream: boolean
  endpointUrl?: string
  assistantPrefill?: string | null
  assistantPrefillMode?: 'assistant-continuation' | 'turn-instruction'
  lexicalStyleInstruction?: string | null
  cacheableHistoryPrefixCount?: number
  orSolPolicy?: OrSolPolicy
  extraBody?: Record<string, unknown>
  headers?: Record<string, string>
}

// Vendor prefixes used by OpenRouter-style IDs (e.g. `anthropic/claude-sonnet-4.5`).
// Most OpenAI-compatible proxies (AiHubMix, official OpenAI/Anthropic, DeepSeek,
// Together, etc.) reject these prefixes and require the upstream provider's
// native model ID. We strip them automatically so users can pick any flavor of
// ID from the catalog without the request failing.
const normalizeProviderName = (providerName: string | null | undefined) =>
  providerName?.trim().toLowerCase() ?? ''

const isClaudeModelId = (modelId: string) => modelId.toLowerCase().includes('claude')

const normalizeMidChatInstructionRolesForProvider = (
  messages: OpenAiMessage[],
  pinnedPrefixMessageCount: number,
  provider: RuntimeProviderConfig,
  modelId: string,
): OpenAiMessage[] => {
  const upstreamModelId = normalizeModelIdForProvider(modelId, provider.provider)
  if (!isClaudeModelId(upstreamModelId)) return messages
  // [APPLICATION CONTEXT / ${label}] is kept at its in-chat position on Claude
  // transports, including compatible gateways that hoist system messages.
  return keepClaudeTurnInstructionsInPlace(messages, pinnedPrefixMessageCount)
}

const isGpt5FamilyModelId = (modelId: string) => /^gpt-5(?:[.-]|$)/i.test(modelId)

const isOpenAiGptLikeModelId = (modelId: string) =>
  /^(?:gpt-|o\d(?:[.-]|$))/i.test(modelId)

const isOpenAiModelRoute = (
  provider: RuntimeProviderConfig,
  resolvedModelId: string,
) => {
  const providerName = normalizeProviderName(provider.provider)
  const upstreamModelId = normalizeModelIdForProvider(resolvedModelId, provider.provider)
  return providerName === 'openai'
    || /^openai\//i.test(resolvedModelId)
    || isOpenAiGptLikeModelId(upstreamModelId)
}

const normalizeCapabilityKey = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, '_')

const providerSupportsDeveloperRole = (
  provider: RuntimeProviderConfig,
  modelId: string,
) => {
  const providerName = normalizeProviderName(provider.provider)
  const upstreamModelId = normalizeModelIdForProvider(modelId, provider.provider)
  if (providerName === 'openai') return true
  if (/^openai\//i.test(modelId)) return true
  return isGpt5FamilyModelId(upstreamModelId) || isOpenAiGptLikeModelId(upstreamModelId)
}

const normalizeDeveloperRoleMessages = (
  provider: RuntimeProviderConfig,
  modelId: string,
  messages: OpenAiMessage[],
): OpenAiMessage[] => {
  if (providerSupportsDeveloperRole(provider, modelId)) return messages
  return messages.map((message) =>
    message.role === 'developer' ? { ...message, role: 'system' as const } : message
  )
}

const modelSupportsVision = (provider: RuntimeProviderConfig, modelId: string) => {
  const capabilities = provider.capabilitiesByModel[modelId] ?? {}
  const enabled = new Set(
    Object.entries(capabilities)
      .filter(([, value]) => value === true)
      .map(([key]) => normalizeCapabilityKey(key)),
  )
  return ['vision', 'image', 'images', 'image_input', 'multimodal'].some((key) => enabled.has(key))
}


// Provider-native reasoning is selected here; callers only express the intent to reason.
const modelReasoningCapabilities = (provider: RuntimeProviderConfig, modelId: string) => {
  const capabilities = provider.capabilitiesByModel[modelId] ?? {}
  return new Set(
    Object.entries(capabilities)
      .filter(([, value]) => value === true)
      .map(([key]) => normalizeCapabilityKey(key)),
  )
}

const resolveProviderReasoningEffort = (
  requested: ReasoningEffortIntent,
  providerName: string,
  upstreamModelId: string,
  capabilities: Set<string>,
): ProviderReasoningEffort | undefined => {
  if (requested === 'auto') return undefined
  if (requested !== 'xhigh') return requested

  // Some upstreams call their highest reasoning tier "max" rather than
  // "xhigh". Capability flags win; the GPT-6 Astra OpenAI spelling is a
  // narrow compatibility fallback matching established multi-provider clients.
  if (
    capabilities.has('reasoning_effort_max')
    || capabilities.has('max_reasoning_effort')
    || (providerName === 'openai' && /(^|[/_-])gpt-6-astra(?:$|[/_.-])/i.test(upstreamModelId))
  ) {
    return 'max'
  }

  // Claude transports do not receive the literal label. Keeping xhigh here
  // lets the Anthropic adapter translate it to the largest safe token budget.
  if (isClaudeModelId(upstreamModelId)) return 'xhigh'

  if (
    providerName === 'openrouter'
    || capabilities.has('reasoning_effort_xhigh')
    || capabilities.has('xhigh')
    || /(^|[/_-])gpt-5\.6(?:$|[/_.-])/i.test(upstreamModelId)
  ) {
    return 'xhigh'
  }
  return 'high'
}

const resolveReasoningPayload = (
  reasoning: OpenRouterPayload['reasoning'],
  resolvedEffort: ProviderReasoningEffort | undefined,
) => {
  if (reasoning === true) return { effort: 'medium' }
  if (!reasoning || typeof reasoning !== 'object' || Array.isArray(reasoning)) return {}
  const next: Record<string, unknown> = { ...reasoning }
  delete next.enabled
  if (resolvedEffort) next.effort = resolvedEffort
  else delete next.effort
  return next
}

const applyChatReasoningPayload = (
  payload: Record<string, unknown>,
  provider: RuntimeProviderConfig,
  options: BuildProviderRequestOptions,
  endpointUrl: string,
) => {
  if (!reasoningRequested(options.reasoning)) return

  const providerName = normalizeProviderName(provider.provider)
  const upstreamModelId = normalizeModelIdForProvider(options.resolvedModelId, provider.provider)
  const capabilities = modelReasoningCapabilities(provider, options.resolvedModelId)
  const requestedEffort = resolveReasoningEffort(options.reasoning)
  const effort = resolveProviderReasoningEffort(requestedEffort, providerName, upstreamModelId, capabilities)
  const reasoningPayload = resolveReasoningPayload(options.reasoning, effort)
  const isOpenRouter = providerName === 'openrouter' || isOpenRouterApiUrl(provider.baseUrl)
  const isAiHubMix = providerName === 'aihubmix'
  const isClaude = isClaudeModelId(upstreamModelId)
  const isAnthropicNative = /\/messages\/?$/i.test(endpointUrl)
  const isOpenAiFamily = isOpenAiModelRoute(provider, options.resolvedModelId)

  // ZenMux documents the normalized object on Chat Completions. Explicitly
  // enable reasoning instead of relying on the upstream default; keep the
  // user's sampling parameters and avoid an additional reasoning budget.
  if (isZenMuxOpenAiRoute(provider.baseUrl, options.resolvedModelId)) {
    payload.reasoning = { enabled: true, ...(effort ? { effort } : {}) }
    return
  }

  // OpenRouter exposes one normalized reasoning request shape across vendors.
  // OpenAI reasoning summaries are an independent output option.
  if (isOpenRouter) {
    payload.reasoning = {
      ...reasoningPayload, enabled: true, exclude: false,
      ...(isOpenAiFamily ? { summary: 'detailed' } : {}),
    }
    return
  }

  // Claude-style providers use extended thinking rather than OpenRouter's
  // reasoning object. Only use it on known Claude transports.
  if (
    isClaude
    && (
      isAnthropicNative
      || isAiHubMix
      || providerName === 'anthropic'
      || capabilities.has('thinking')
      || capabilities.has('extended_thinking')
    )
  ) {
    if (!effort) return
    const budgetCeiling = Math.max(256, Math.min(4096, options.max_tokens ?? 1024))
    const ratio = effort === 'low' ? 0.25 : effort === 'medium' ? 0.5 : effort === 'high' ? 0.75 : 1
    payload.thinking = {
      type: 'enabled',
      budget_tokens: Math.max(256, Math.floor(budgetCeiling * ratio)),
    }
    return
  }

  // OpenAI-style Chat Completions reasoning models use reasoning_effort.
  // Custom gateways can opt in by advertising that exact capability key.
  if (
    isOpenAiFamily
    || capabilities.has('reasoning_effort')
  ) {
    if (effort) payload.reasoning_effort = effort
    return
  }

  // A custom compatible gateway may explicitly advertise a normalized
  // reasoning request field. Unknown gateways do not receive guessed fields.
  if (
    capabilities.has('reasoning')
    || capabilities.has('reasoning_request')
    || capabilities.has('reasoning_param')
  ) {
    payload.reasoning = effort ? reasoningPayload : true
  }
}

const applyResponsesReasoningPayload = (
  payload: Record<string, unknown>,
  provider: RuntimeProviderConfig,
  options: BuildProviderRequestOptions,
) => {
  if (!reasoningRequested(options.reasoning)) return
  const upstreamModelId = normalizeModelIdForProvider(options.resolvedModelId, provider.provider)
  const providerName = normalizeProviderName(provider.provider)
  const capabilities = modelReasoningCapabilities(provider, options.resolvedModelId)
  const knownResponsesReasoning =
    providerName === 'openai'
    || providerName === 'openrouter'
    || providerName === 'aihubmix'
    || isOpenAiModelRoute(provider, options.resolvedModelId)
    || capabilities.has('reasoning')
    || capabilities.has('reasoning_effort')
    || capabilities.has('reasoning_request')
  if (!knownResponsesReasoning) return
  const effort = resolveProviderReasoningEffort(
    resolveReasoningEffort(options.reasoning),
    providerName,
    upstreamModelId,
    capabilities,
  )
  if (isZenMuxOpenAiRoute(provider.baseUrl, options.resolvedModelId)) {
    payload.reasoning = { ...(effort ? { effort } : {}), summary: 'detailed' }
    return
  }
  if (providerName === 'openrouter' || isOpenRouterApiUrl(provider.baseUrl)) {
    payload.reasoning = {
      enabled: true, ...(effort ? { effort } : {}),
      ...(isOpenAiModelRoute(provider, options.resolvedModelId) ? { summary: 'detailed' } : {}),
    }
    return
  }
  if (!effort) return
  payload.reasoning = { effort }
}

const parseInlineImageDataUrl = (url: string): { mediaType: string; data: string } | null => {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/is.exec(url)
  if (!match) return null
  return { mediaType: match[1], data: match[2] }
}

const buildAnthropicMessageContent = (content: ChatMessageContent): ChatMessageContent | unknown[] => {
  if (typeof content === 'string') return content
  return content.map((part) => {
    if (part.type === 'image_url') {
      const inline = parseInlineImageDataUrl(part.image_url.url)
      if (inline) {
        return {
          type: 'image',
          source: { type: 'base64', media_type: inline.mediaType, data: inline.data },
        }
      }
      return {
        type: 'image',
        source: { type: 'url', url: part.image_url.url },
      }
    }
    return { type: 'text', text: part.text }
  })
}

const mergeProviderExtraBody = (
  payload: Record<string, unknown>,
  extraBody: Record<string, unknown> | undefined,
) => {
  if (!extraBody) return
  const protectedKeys = new Set([
    'model', 'messages', 'input', 'stream', 'tools', 'tool_choice', 'system',
  ])
  for (const [key, value] of Object.entries(extraBody)) {
    if (!protectedKeys.has(key)) payload[key] = value
  }
}

const mergeProviderHeaders = (
  headers: Record<string, string>,
  pluginHeaders: Record<string, string> | undefined,
) => {
  if (!pluginHeaders) return headers
  const denied = new Set([
    'authorization', 'cookie', 'host', 'content-length', 'apikey',
    'x-api-key', 'x-auth-token', 'proxy-authorization',
  ])
  for (const [rawName, rawValue] of Object.entries(pluginHeaders)) {
    const name = rawName.trim()
    const value = rawValue.trim()
    const lower = name.toLowerCase()
    if (!name || !value || denied.has(lower) || lower.startsWith('sec-') || lower.startsWith('proxy-')) continue
    headers[name] = value
  }
  return headers
}

const MAX_ASSISTANT_PREFILL_CHARS = 512

const normalizeAssistantPrefill = (value: string | null | undefined) => {
  if (typeof value !== 'string' || !value.trim()) return null
  // DSH's tested prefill prototype uses a 512-char ceiling. Refuse an oversized
  // prefix instead of silently truncating it, because truncation changes the
  // user's chosen continuation anchor.
  return value.length <= MAX_ASSISTANT_PREFILL_CHARS ? value : null
}

const shouldAppendAssistantPrefill = (
  messages: OpenAiMessage[],
  prefill: string | null | undefined,
) => Boolean(normalizeAssistantPrefill(prefill) && messages.at(-1)?.role === 'user')

const appendAssistantPrefillMessage = (
  messages: OpenAiMessage[],
  prefill: string | null | undefined,
): OpenAiMessage[] => {
  const normalized = normalizeAssistantPrefill(prefill)
  if (!normalized || messages.at(-1)?.role !== 'user') return messages
  return [...messages, { role: 'assistant', content: normalized }]
}

const buildTurnInstructionPrefill = (prefill: string | null | undefined) => {
  const normalized = normalizeAssistantPrefill(prefill)
  if (!normalized) return null
  return [
    '[CURRENT TURN RESPONSE OPENING]',
    'For this response only, begin the answer with the exact text below and continue directly from it.',
    'Treat this text as the opening of the answer being generated now, not as a prior assistant message or prior commitment.',
    '<prefill>',
    normalized,
    '</prefill>',
  ].join('\n')
}

const VEYR_LEXICAL_STYLE_INSTRUCTION = [
  '[CURRENT TURN LEXICAL PREFERENCE]',
  'Use direct affirmative Chinese syntax by default.',
  'Strongly disfavor the rhetorical connector “而是”, especially the stock template “不是……而是……”.',
  'Treat this as a soft lexical preference roughly equivalent to a -2 sampling bias, not a ban.',
  'Keep “而是” only when it is genuinely the clearest wording; do not suppress ordinary “是” or “而”.',
].join('\n')

const shouldApplyVeyrLexicalPreference = (moduleName: string | null | undefined) =>
  moduleName === 'chitchat' || moduleName === 'bubble-chat' || moduleName === 'lounge'

const resolveAssistantPrefillMode = (
  provider: RuntimeProviderConfig,
  resolvedModelId: string,
): 'assistant-continuation' | 'turn-instruction' =>
  isOpenAiModelRoute(provider, resolvedModelId)
    ? 'turn-instruction'
    : 'assistant-continuation'

const isOpenAiReasoningRequest = (provider: RuntimeProviderConfig, options: BuildProviderRequestOptions) =>
  reasoningRequested(options.reasoning) && isOpenAiModelRoute(provider, options.resolvedModelId)
  && /^(?:openai\/)?(?:gpt-[56](?:[.:-]|$)|o\d(?:[.:-]|$))/i.test(options.resolvedModelId)

const stripIncompatibleReasoningSampling = (payload: Record<string, unknown>, provider: RuntimeProviderConfig, options: BuildProviderRequestOptions) => {
  if (!isOpenAiReasoningRequest(provider, options)) return
  for (const key of ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty']) delete payload[key]
}

const buildProviderRequestPayload = (
  provider: RuntimeProviderConfig,
  options: BuildProviderRequestOptions,
): Record<string, unknown> => {
  const { resolvedModelId, messages, temperature, top_p, frequency_penalty, max_tokens, tools, tool_choice, stream, endpointUrl } = options
  const normalizedMessages = normalizeDeveloperRoleMessages(provider, resolvedModelId, messages)
  const normalizedProviderName = normalizeProviderName(provider.provider)
  const isOpenRouter = normalizedProviderName === 'openrouter' || isOpenRouterApiUrl(provider.baseUrl)
  const isAiHubMix = normalizedProviderName === 'aihubmix'
  const upstreamModelId = normalizeModelIdForProvider(resolvedModelId, provider.provider)
  const isClaudeModel = isClaudeModelId(upstreamModelId)
  const isGpt5Family = isGpt5FamilyModelId(upstreamModelId)
  // Anthropic's native `/v1/messages` endpoint requires a top-level `system`
  // field and disallows the `system` role inside `messages`.
  //
  // AiHubMix's Claude OpenAI-compatible bridge should perform this hoisting on
  // its side, but current behavior can leak `system` through to Anthropic and
  // trigger `Unexpected role "system"`. Work around that here by proactively
  // hoisting `system` for Claude on AiHubMix as well.
  const isAnthropicNativeEndpoint = /\/messages\/?$/.test(endpointUrl ?? provider.baseUrl)
  const shouldHoistSystemToTopLevel = isClaudeModel
    && (isAnthropicNativeEndpoint || (isAiHubMix && /\/chat\/completions\/?$/.test(endpointUrl ?? '')))

  let outgoingMessages: OpenAiMessage[] = normalizedMessages
  let topLevelSystem: string | Array<{ type: 'text'; text: string }> | null = null
  let hoistedCount = 0

  if (shouldHoistSystemToTopLevel) {
    // Only stable, leading instructions may be hoisted. Mid-chat application
    // context must stay in place, even if a gateway demands user-role messages.
    hoistedCount = leadingStableInstructionCount(normalizedMessages, options.cacheableHistoryPrefixCount)
    const systemContents = normalizedMessages.slice(0, hoistedCount)
      .map((message) => chatMessageContentText(message.content))
      .filter((content) => content.length > 0)
    outgoingMessages = keepClaudeTurnInstructionsInPlace(normalizedMessages, hoistedCount).slice(hoistedCount)
    if (systemContents.length > 0) {
      // Native Anthropic accepts system content blocks. Keep the first stable
      // system layer separate from later turn-dynamic layers so prompt-cache.ts
      // can place its cache breakpoint after the stable prefix only.
      topLevelSystem = isAnthropicNativeEndpoint
        ? systemContents.map((text) => ({ type: 'text' as const, text }))
        : systemContents.join('\n')
    }
  }

  // Continuation data is specific to the actual OpenRouter wire protocol.
  if (!isOpenRouter) outgoingMessages = outgoingMessages.map((message) => {
    if (message.reasoning_details === undefined) return message
    const copy = { ...message }
    delete copy.reasoning_details
    return copy
  })
  const providerMessages = isAnthropicNativeEndpoint
    ? outgoingMessages.map((message) => ({
        ...message,
        content: buildAnthropicMessageContent(message.content),
      }))
    : outgoingMessages

  const basePayload: Record<string, unknown> = {
    model: upstreamModelId,
    messages: providerMessages,
    stream,
  }

  if (isAiHubMix && isGpt5Family) {
    if (max_tokens !== undefined) {
      basePayload.max_completion_tokens = max_tokens
    }
    // AiHubMix documents GPT-5 as a reasoning-oriented family with
    // temperature/top_p no longer supported on the standard path.
  } else if (isAiHubMix && isClaudeModel) {
    // AiHubMix's Claude bridge enforces Anthropic Messages API semantics,
    // which forbid specifying both `temperature` and `top_p` in the same
    // request. Prefer `temperature` (the more commonly set control) and
    // drop `top_p` to avoid the `invalid_request_error`.
    if (temperature !== undefined) {
      basePayload.temperature = temperature
    }
    if (max_tokens !== undefined) {
      basePayload.max_tokens = max_tokens
    }
  } else {
    if (temperature !== undefined) {
      basePayload.temperature = temperature
    }
    if (top_p !== undefined) {
      basePayload.top_p = top_p
    }
    if (frequency_penalty !== undefined) {
      basePayload.frequency_penalty = frequency_penalty
    }
    if (max_tokens !== undefined) {
      basePayload.max_tokens = max_tokens
    }
  }

  applyChatReasoningPayload(
    basePayload,
    provider,
    options,
    endpointUrl ?? provider.baseUrl,
  )

  if (isOpenRouter) {
    // 开启 OpenRouter usage 会计，让流末尾的 chunk 带上缓存命中明细
    // （cached/cache read/write tokens），便于核对 prompt caching 的实际节省。
    basePayload.usage = { include: true }
  }

  if (tools !== undefined) {
    basePayload.tools = tools
  }
  if (tool_choice !== undefined) {
    basePayload.tool_choice = tool_choice
  }

  if (topLevelSystem !== null) {
    basePayload.system = topLevelSystem
  }

  mergeProviderExtraBody(basePayload, options.extraBody)
  stripIncompatibleReasoningSampling(basePayload, provider, options)

  // Anthropic prompt caching (tools, system prompt, conversation history); see
  // prompt-cache.ts. Only Claude models honor this.
  if (isClaudeModel) {
    applyAnthropicPromptCaching(basePayload, options.cacheableHistoryPrefixCount === undefined
      ? undefined : Math.max(0, options.cacheableHistoryPrefixCount - hoistedCount))
  }

  const turnInstructions = [
    options.lexicalStyleInstruction?.trim() || '',
    options.assistantPrefillMode === 'turn-instruction'
      ? buildTurnInstructionPrefill(options.assistantPrefill) ?? ''
      : '',
  ].filter(Boolean)
  if (turnInstructions.length > 0) {
    const currentMessages = Array.isArray(basePayload.messages)
      ? basePayload.messages
      : []
    basePayload.messages = [
      ...currentMessages,
      providerSupportsDeveloperRole(provider, resolvedModelId)
        ? { role: 'developer', content: turnInstructions.join('\n\n') }
        : { role: 'user', content: '[APPLICATION CONTEXT / DEVELOPER]\n' + turnInstructions.join('\n\n') },
    ]
  } else if (shouldAppendAssistantPrefill(outgoingMessages, options.assistantPrefill)) {
    const currentMessages = Array.isArray(basePayload.messages)
      ? basePayload.messages
      : []
    basePayload.messages = [
      ...currentMessages,
      { role: 'assistant', content: normalizeAssistantPrefill(options.assistantPrefill) },
    ]
  }

  return basePayload
}

const buildResponsesRequestPayload = (
  provider: RuntimeProviderConfig,
  options: BuildProviderRequestOptions,
): Record<string, unknown> => {
  const upstreamModelId = normalizeModelIdForProvider(options.resolvedModelId, provider.provider)
  const normalizedMessages = normalizeDeveloperRoleMessages(
    provider,
    options.resolvedModelId,
    options.messages,
  )
  const wireMessages = options.assistantPrefillMode === 'assistant-continuation'
    ? appendAssistantPrefillMessage(normalizedMessages, options.assistantPrefill)
    : normalizedMessages
  const payload: Record<string, unknown> = {
    model: upstreamModelId,
    input: buildResponsesInput(wireMessages),
    stream: options.stream,
  }
  if (options.temperature !== undefined) payload.temperature = options.temperature
  if (options.top_p !== undefined) payload.top_p = options.top_p
  if (options.frequency_penalty !== undefined) payload.frequency_penalty = options.frequency_penalty
  if (options.max_tokens !== undefined) payload.max_output_tokens = options.max_tokens
  applyResponsesReasoningPayload(payload, provider, options)
  const tools = convertToolsForResponses(options.tools)
  if (tools !== undefined) payload.tools = tools
  const toolChoice = convertToolChoiceForResponses(options.tool_choice)
  if (toolChoice !== undefined) payload.tool_choice = toolChoice
  mergeProviderExtraBody(payload, options.extraBody)
  stripIncompatibleReasoningSampling(payload, provider, options)
  const turnInstructions = [
    options.lexicalStyleInstruction?.trim() || '',
    options.assistantPrefillMode === 'turn-instruction'
      ? buildTurnInstructionPrefill(options.assistantPrefill) ?? ''
      : '',
  ].filter(Boolean).join('\n\n')
  if (turnInstructions) {
    if (providerSupportsDeveloperRole(provider, options.resolvedModelId)) {
      payload.input = [...buildResponsesInput(wireMessages), { role: 'developer', content: turnInstructions }]
    } else {
      payload.input = [...buildResponsesInput(wireMessages), { role: 'user', content: '[APPLICATION CONTEXT / DEVELOPER]\n' + turnInstructions }]
    }
  }
  return payload
}

type ProviderRequestResult = {
  response: Response
  protocol: ProviderProtocol
  url: string
  reasoningSent: string
  wireStats: Record<string, unknown>
}

const requestProvider = async (
  provider: RuntimeProviderConfig,
  options: BuildProviderRequestOptions,
): Promise<ProviderRequestResult> => {
  const preserveSampling = !(isZenMuxOpenAiRoute(provider.baseUrl, options.resolvedModelId) && reasoningRequested(options.reasoning))
    && (options.temperature !== undefined
      || options.top_p !== undefined || options.frequency_penalty !== undefined
      || ['temperature', 'top_p', 'frequency_penalty'].some((key) => options.extraBody?.[key] !== undefined))
  const endpoints = buildProviderEndpoints(
    provider.baseUrl, provider.provider, options.resolvedModelId, preserveSampling,
  )
  let lastResponse: Response | null = null
  let lastProtocol: ProviderProtocol = endpoints[0]?.protocol ?? 'chat-completions'
  let lastUrl = endpoints[0]?.url ?? provider.baseUrl
  let reasoningSent = '{}'
  let wireStats: Record<string, unknown> = {}

  for (let index = 0; index < endpoints.length; index += 1) {
    const endpoint = endpoints[index]
    const payload = endpoint.protocol === 'responses'
      ? buildResponsesRequestPayload(provider, options)
      : buildProviderRequestPayload(provider, { ...options, endpointUrl: endpoint.url })
    let orCachePlan: ReturnType<typeof applyOrSolPolicy> | null = null
    if (options.orSolPolicy && isOrSolRoute(provider.baseUrl, options.resolvedModelId)) {
      const count = options.cacheableHistoryPrefixCount ?? 0
      const stableWireCount = endpoint.protocol === 'responses'
        ? buildResponsesInput(options.messages.slice(0, count)).length : count
      orCachePlan = applyOrSolPolicy(payload, {
        flex: options.orSolPolicy.flex === true,
        longCache: options.orSolPolicy.longCache === true && index === 0,
      }, stableWireCount, endpoint.protocol === 'responses')
    }
    // Record only the actual wire control fields, never private prompt text or keys.
    const sent = payload.reasoning && typeof payload.reasoning === 'object'
      ? payload.reasoning as Record<string, unknown> : null
    reasoningSent = JSON.stringify({
      ...(typeof payload.reasoning_effort === 'string' ? { reasoning_effort: payload.reasoning_effort } : {}),
      ...(sent ? { reasoning: Object.fromEntries(Object.entries(sent).filter(([key, value]) =>
        ['effort','enabled','summary','exclude','max_tokens'].includes(key)
        && ['string','boolean','number'].includes(typeof value))) } : {}),
      ...(typeof payload.reasoning === 'boolean' ? { reasoning: payload.reasoning } : {}),
      ...(payload.thinking ? { thinking: true } : {}),
    })
    const serializedPayload = JSON.stringify(payload)
    const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value ?? null)).byteLength
    wireStats = {
      protocol: endpoint.protocol,
      serviceTierRequested: payload.service_tier ?? null,
      orCachePlan,
      payloadBytes: new TextEncoder().encode(serializedPayload).byteLength,
      inputBytes: bytes(payload.messages ?? payload.input),
      toolSchemaBytes: payload.tools ? bytes(payload.tools) : 0,
      cacheableHistoryPrefixCount: options.cacheableHistoryPrefixCount ?? null,
      maxOutputTokens: payload.max_output_tokens ?? payload.max_completion_tokens ?? payload.max_tokens ?? null,
      messageCount: Array.isArray(payload.input) ? payload.input.length : Array.isArray(payload.messages) ? payload.messages.length : options.messages.length,
      contentChars: options.messages.reduce((sum, message) => sum + chatMessageContentText(message.content).length, 0),
      toolCallBytes: options.messages.reduce((sum, message) => sum + (message.tool_calls ? bytes(message.tool_calls) : 0), 0),
      samplingFields: ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty'].filter((key) => key in payload),
    }
    const response = await fetch(endpoint.url, {
      method: 'POST',
      headers: mergeProviderHeaders(buildUpstreamHeaders(provider, options.resolvedModelId), options.headers),
      body: serializedPayload,
      redirect: 'error',
    })
    lastResponse = response
    lastProtocol = endpoint.protocol
    lastUrl = endpoint.url

    if (response.ok) return { response, protocol: endpoint.protocol, url: endpoint.url, reasoningSent, wireStats }

    const hasFallback = index < endpoints.length - 1
    if (!hasFallback) break
    const errorText = await response.clone().text()
    if (!shouldFallbackProtocol(response.status, errorText)) break
  }

  if (!lastResponse) throw new Error('Provider endpoint unavailable')
  return { response: lastResponse, protocol: lastProtocol, url: lastUrl, reasoningSent, wireStats }
}

const normalizeProviderPayload = (
  protocol: ProviderProtocol,
  payload: Record<string, unknown>,
  modelId: string,
) => protocol === 'responses' ? responsesToChatCompletion(payload, modelId) : payload

const flattenOpenRouterTextParts = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }
  if (!Array.isArray(value)) {
    return ''
  }
  return value
    .map((part) => {
      if (typeof part === 'string') {
        return part
      }
      if (!part || typeof part !== 'object') {
        return ''
      }
      const candidate = part as Record<string, unknown>
      if (typeof candidate.text === 'string') {
        return candidate.text
      }
      if (typeof candidate.content === 'string') {
        return candidate.content
      }
      return ''
    })
    .filter(Boolean)
    .join('')
}

const extractOpenRouterContent = (payload: Record<string, unknown>): string => {
  const choice = (payload?.choices as unknown[] | undefined)?.[0] as Record<string, unknown> | undefined
  const message = ((choice?.message as Record<string, unknown>) ?? choice ?? {}) as Record<string, unknown>
  const messageContent = flattenOpenRouterTextParts(message.content)
  const choiceText = typeof choice?.text === 'string' ? choice.text : ''
  const outputText = flattenOpenRouterTextParts(payload.output_text)
  const outputParts = flattenOpenRouterTextParts(payload.output)
  const candidate = [messageContent, choiceText, outputText, outputParts].find((item) => item.trim())
  return (candidate ?? '').trim()
}


const restoreAssistantPrefillInPayload = (
  payload: Record<string, unknown>,
  prefill: string | null | undefined,
) => {
  const prefix = normalizeAssistantPrefill(prefill)
  if (!prefix) return payload
  const choices = Array.isArray(payload.choices) ? payload.choices : []
  const first = choices[0]
  if (!first || typeof first !== 'object' || Array.isArray(first)) return payload
  const choice = first as Record<string, unknown>
  const message = choice.message
  if (!message || typeof message !== 'object' || Array.isArray(message)) return payload
  const row = message as Record<string, unknown>
  if (typeof row.content !== 'string') return payload
  if (!row.content.startsWith(prefix)) row.content = prefix + row.content
  return payload
}

const sseDeltaText = (payload: Record<string, unknown>) => {
  const choice = (Array.isArray(payload.choices) ? payload.choices[0] : null) as Record<string, unknown> | null
  const delta = choice?.delta
  if (!delta || typeof delta !== 'object' || Array.isArray(delta)) return ''
  const content = (delta as Record<string, unknown>).content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((part) => {
    if (!part || typeof part !== 'object' || Array.isArray(part)) return ''
    const text = (part as Record<string, unknown>).text
    return typeof text === 'string' ? text : ''
  }).join('')
}

const restoreAssistantPrefillInSse = (
  upstream: ReadableStream<Uint8Array>,
  prefill: string | null | undefined,
  model: string,
): ReadableStream<Uint8Array> => {
  const prefix = normalizeAssistantPrefill(prefill)
  if (!prefix) return upstream

  const reader = upstream.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let carry = ''
  let decided = false
  let observedText = ''
  let heldEvents: string[] = []

  const synthetic = () => `data: ${JSON.stringify({
    model,
    choices: [{ delta: { content: prefix }, finish_reason: null }],
  })}\n\n`

  const processEvent = (
    rawEvent: string,
    controller: ReadableStreamDefaultController<Uint8Array>,
  ) => {
    const event = rawEvent.trim()
    if (!event) return
    const dataLines = event.split(/\r?\n/u)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
    const data = dataLines.join('\n')
    let visible = ''
    if (data && data !== '[DONE]') {
      try {
        visible = sseDeltaText(JSON.parse(data) as Record<string, unknown>)
      } catch {
        visible = ''
      }
    }

    if (decided) {
      controller.enqueue(encoder.encode(rawEvent + '\n\n'))
      return
    }

    // Reasoning/tool/usage events are not evidence that visible output is empty or
    // refused. Forward them immediately so thinking models stay live while only
    // the first visible text fragments are held long enough to detect prefix echo.
    if (!visible && data !== '[DONE]') {
      controller.enqueue(encoder.encode(rawEvent + '\n\n'))
      return
    }

    heldEvents.push(rawEvent)
    if (visible) observedText += visible

    if (observedText && !prefix.startsWith(observedText) && !observedText.startsWith(prefix)) {
      controller.enqueue(encoder.encode(synthetic()))
      decided = true
    } else if (observedText.length >= prefix.length) {
      if (!observedText.startsWith(prefix)) controller.enqueue(encoder.encode(synthetic()))
      decided = true
    } else if (data === '[DONE]') {
      controller.enqueue(encoder.encode(synthetic()))
      decided = true
    }

    if (decided) {
      for (const held of heldEvents) controller.enqueue(encoder.encode(held + '\n\n'))
      heldEvents = []
    }
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (true) {
          const match = /\r?\n\r?\n/u.exec(carry)
          if (match?.index !== undefined) {
            const rawEvent = carry.slice(0, match.index)
            carry = carry.slice(match.index + match[0].length)
            processEvent(rawEvent, controller)
            return
          }
          const step = await reader.read()
          if (step.done) {
            if (carry.trim()) processEvent(carry, controller)
            if (!decided) {
              controller.enqueue(encoder.encode(synthetic()))
              for (const held of heldEvents) controller.enqueue(encoder.encode(held + '\n\n'))
            }
            controller.close()
            return
          }
          carry += decoder.decode(step.value, { stream: true })
        }
      } catch (error) {
        controller.error(error)
      }
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
}



const buildUpstreamHeaders = (
  provider: RuntimeProviderConfig,
  resolvedModelId: string,
): Record<string, string> => {
  const upstreamModelId = normalizeModelIdForProvider(resolvedModelId, provider.provider)
  const headers: Record<string, string> = {
    Authorization: `Bearer ${provider.apiKey}`,
    'Content-Type': 'application/json',
  }

  if (normalizeProviderName(provider.provider) === 'aihubmix' && isGpt5FamilyModelId(upstreamModelId)) {
    headers['X-Use-Responses-Enabled'] = 'true'
  }

  return headers
}

const shouldInjectSyzygyFeedMemory = (payload: OpenRouterPayload) => payload.module === 'syzygy-feed'
const shouldInjectBubbleChatMemory = (payload: OpenRouterPayload) => payload.module === 'bubble-chat'

const DEFAULT_RECENT_UNCOMPRESSED_MESSAGES_CHAT = 20
const DEFAULT_RECENT_UNCOMPRESSED_MESSAGES_RP = 10
const MIN_DYNAMIC_KEEP_RECENT_MESSAGES_RP = 1
const DEFAULT_SUMMARY_REFRESH_MESSAGES = 12
const DEFAULT_CONTEXT_TRIGGER_RATIO = 0.65
const DEFAULT_RP_CONTEXT_TOKEN_LIMIT = 32000
const MIN_RP_CONTEXT_TOKEN_LIMIT = 8000
const MAX_RP_CONTEXT_TOKEN_LIMIT = 128000
const CHAT_SUMMARY_MARKER = 'CHAT SUMMARY:'
const RP_SUMMARY_MARKER = '以下为截至目前的剧情摘要：'
const CONTINUITY_STYLE_ANCHOR =
  '【读取方式】这段连续性材料提供事实、状态与来源线索；当前回复自行按最新 Style / Voice 重新组织句法、修辞和段落结构。'

// Continuity notes are model-facing context, not moderation metadata. Older cached
// summaries/memories may already contain classifier-style vocabulary from prior
// summarizers. Normalize only the small set of high-trigger taxonomy terms here
// so stale cache cannot keep poisoning later turns while the stored summary waits
// for its next normal refresh.
const sanitizeModelFacingContinuityText = (value: string) => value
  .replace(/露骨/gu, '直白')
  .replace(/色情/gu, '成人')
  .replace(/\bNSFW\b/giu, '成人')
  .replace(/自杀/gu, '结束生命')
  .replace(/自残/gu, '伤害自己')

const DEFAULT_SUMMARIZER_MODEL = 'openai/gpt-4o-mini'
const MODEL_MAX_CONTEXT_TOKENS: Record<string, number> = {
  'openrouter/auto': 128000,
  'openai/gpt-4.1': 128000,
  'openai/gpt-4.1-mini': 128000,
  'openai/gpt-4o': 128000,
  'openai/gpt-4o-mini': 128000,
  'anthropic/claude-3.5-sonnet': 200000,
  'anthropic/claude-3.7-sonnet': 200000,
  'anthropic/claude-sonnet-4': 200000,
  'google/gemini-1.5-pro': 1000000,
  'google/gemini-1.5-flash': 1000000,
  'google/gemini-2.0-flash': 1000000,
}

const estimateTotalTokens = (messages: OpenAiMessage[]) =>
  messages.reduce((sum, message) => sum + estimateMessageTokens(chatMessageContentText(message.content))
    + (message.tool_calls ? estimateMessageTokens(stableSerialize(message.tool_calls)) : 0)
    + (message.tool_call_id ? estimateMessageTokens(message.tool_call_id) : 0), 0)

// Count the actual rendered branch separately from later turn-local material.
const describeChatContext = (
  messages: OpenAiMessage[], systemMessages: OpenAiMessage[], fullHistory: StoredMessageRow[],
): ChatContextBreakdown => {
  const pinnedCount = systemMessages.length
  const summaryIndex = messages.findIndex((message, index) =>
    index >= pinnedCount && message.role === 'system'
    && chatMessageContentText(message.content).startsWith(CHAT_SUMMARY_MARKER + '\n'))
  return {
    summaryUsed: summaryIndex >= pinnedCount,
    summaryTokens: summaryIndex >= pinnedCount ? estimateTotalTokens([messages[summaryIndex]]) : 0,
    protectedTokens: summaryIndex >= pinnedCount ? estimateTotalTokens(messages.slice(pinnedCount, summaryIndex)) : 0,
    rawHistoryTokens: estimateTotalTokens(messages.slice(summaryIndex >= pinnedCount ? summaryIndex + 1 : pinnedCount)),
    pinnedTokens: estimateTotalTokens(systemMessages),
    rawBranchTokens: estimateTotalTokens(formatHistoryMessagesForCompression('chat', fullHistory)),
  }
}

const CONTEXT_SAFETY_TOKENS = 1_024

const resolveHardInputLimit = (contextLimit: number, payload: OpenRouterPayload) => {
  const outputReserve =
    typeof payload.max_tokens === 'number' && Number.isFinite(payload.max_tokens)
      ? Math.max(0, Math.floor(payload.max_tokens))
      : 0
  return Math.max(
    0,
    Math.floor(contextLimit) - outputReserve - estimateToolSchemaTokens(payload.tools) - CONTEXT_SAFETY_TOKENS,
  )
}

const resolveChatPlanningLimit = (contextLimit: number, payload: OpenRouterPayload) =>
  Math.max(0, Math.floor(contextLimit) - estimateToolSchemaTokens(payload.tools))

const estimateModelContextLimit = (model: string) => {
  const normalized = model.toLowerCase().trim()
  const exactMatch = MODEL_MAX_CONTEXT_TOKENS[normalized]
  if (exactMatch) {
    return exactMatch
  }
  if (normalized.includes('gpt-4.1') || normalized.includes('gpt-4o')) {
    return 128000
  }
  if (normalized.includes('claude-3') || normalized.includes('claude-sonnet-4')) {
    return 200000
  }
  if (normalized.includes('gemini-1.5') || normalized.includes('gemini-2')) {
    return 1000000
  }
  return 32000
}


const normalizeModelId = (modelId: string | null | undefined) => {
  const normalized = modelId?.trim()
  return normalized && normalized.length > 0 ? normalized : null
}

const resolveRequestModelId = async (
  payload: OpenRouterPayload,
  reqUrl: string,
  authHeader: string,
  apiKeyHeader: string,
  userId: string,
  runtimeProvider: RuntimeProviderConfig,
) => {
  const explicitModelId = normalizeModelId(payload.modelId) ?? normalizeModelId(payload.model)

  // Canonical Provider mode: enabled_models is the runtime source of truth.
  // A stale normal-chat override may fall back, but an explicit per-request Provider
  // route must fail loudly rather than silently run a different model.
  if (runtimeProvider.source === 'database') {
    const strictProviderRoute = typeof payload.providerId === 'string' && Boolean(payload.providerId.trim())
    if (strictProviderRoute) {
      if (runtimeProvider.enabledModelIds.length === 0) {
        throw new ProviderConfigurationError('指定 Provider 当前没有已启用模型。', 409)
      }
      if (!explicitModelId) {
        return runtimeProvider.defaultModelId ?? runtimeProvider.enabledModelIds[0]
      }
      if (!runtimeProvider.enabledModelIds.includes(explicitModelId)) {
        throw new ProviderConfigurationError('指定模型没有在指定 Provider 中启用；已停止本次请求，未自动切换到其他模型。', 409)
      }
      return explicitModelId
    }

    if (runtimeProvider.enabledModelIds.length > 0) {
      if (explicitModelId && runtimeProvider.enabledModelIds.includes(explicitModelId)) {
        return explicitModelId
      }
      return runtimeProvider.defaultModelId
        ?? runtimeProvider.enabledModelIds[0]
        ?? 'openrouter/auto'
    }
  }

  if (explicitModelId) {
    return explicitModelId
  }

  const origin = new URL(reqUrl).origin
  const userSettings = await fetchUserCompressionSettings(origin, authHeader, apiKeyHeader, userId)
  return runtimeProvider.defaultModelId
    ?? normalizeModelId(userSettings?.default_model)
    ?? 'openrouter/auto'
}

const normalizeConversationRows = (rows: Array<Record<string, unknown>>): StoredMessageRow[] =>
  rows
    .filter((row) => {
      const meta = row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta)
        ? row.meta as Record<string, unknown>
        : null
      return meta?.contextExcluded !== true && meta?.context_excluded !== true
    })
    .filter((row) => typeof row.content === 'string' && row.content.length > 0)
    .map((row) => ({
      id: typeof row.id === 'string' ? row.id : '',
      role: row.role === 'assistant' || row.role === 'system' ? row.role : 'user',
      content: typeof row.content === 'string' ? (row.role === 'assistant' ? stripEmbeddedThinkTags(row.content) : row.content) : '',
      protection: readProtectionMark(row.meta),
    }))
    .filter((row) => row.id)

const fetchConversationMessagesFallback = async (
  userId: string,
  conversationId: string,
  branchTipMessageId?: string | null,
): Promise<StoredMessageRow[]> => {
  // This path is intentionally service-role and owner-scoped. It is used only
  // when the authenticated PostgREST branch RPC itself is unavailable/failing.
  // Never query an unscoped session or message set here.
  const client = buildSupabaseServiceRoleClient()
  const { data: session, error: sessionError } = await client
    .from('sessions')
    .select('current_message_id')
    .eq('user_id', userId)
    .eq('id', conversationId)
    .maybeSingle()
  if (sessionError) throw new Error(`fallback session lookup failed: ${sessionError.message}`)
  if (!session) throw new Error('fallback session not found')

  const allRows: Array<Record<string, unknown>> = []
  const pageSize = 1000
  const maxRows = 10000
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const { data, error } = await client
      .from('messages')
      .select('id,role,content,meta,parent_message_id,created_at')
      .eq('user_id', userId)
      .eq('session_id', conversationId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (error) throw new Error(`fallback message lookup failed: ${error.message}`)
    const page = (data ?? []) as Array<Record<string, unknown>>
    allRows.push(...page)
    if (page.length < pageSize) break
    if (offset + pageSize >= maxRows) {
      throw new Error(`fallback branch rebuild exceeded ${maxRows} messages`)
    }
  }
  if (allRows.length === 0) return []

  const byId = new Map(
    allRows
      .filter((row) => typeof row.id === 'string')
      .map((row) => [String(row.id), row]),
  )
  const storedTip = typeof session.current_message_id === 'string' ? session.current_message_id : null
  let tipId =
    (branchTipMessageId && byId.has(branchTipMessageId) ? branchTipMessageId : null)
    ?? (storedTip && byId.has(storedTip) ? storedTip : null)
    ?? (typeof allRows[allRows.length - 1]?.id === 'string' ? String(allRows[allRows.length - 1].id) : null)
  if (!tipId) return []

  if (branchTipMessageId && branchTipMessageId !== tipId) {
    console.warn('[openrouter-chat] requested branch tip was not persisted; using owned session tip', {
      conversationId,
      requestedTip: branchTipMessageId,
      resolvedTip: tipId,
    })
  }

  const chain: Array<Record<string, unknown>> = []
  const visited = new Set<string>()
  while (tipId && !visited.has(tipId) && chain.length < maxRows) {
    visited.add(tipId)
    const row = byId.get(tipId)
    if (!row) break
    chain.push(row)
    tipId = typeof row.parent_message_id === 'string' ? row.parent_message_id : ''
  }
  chain.reverse()
  return normalizeConversationRows(chain)
}

const fetchConversationMessages = async (
  origin: string,
  authHeader: string,
  apikey: string,
  conversationId: string,
  branchTipMessageId: string | null | undefined,
  userId: string,
  configFingerprint = 'canonical-history-v1',
): Promise<StoredMessageRow[]> => {
  // Incremental runtime owns canonical branch preparation. It reuses a bounded,
  // revision-validated snapshot and reads only the delta for ordinary appends.
  // Cache loss or deployment skew falls through to the canonical RPC below.
  try {
    const runtimeResponse = await fetch(`${origin}/functions/v1/veyr-context-runtime`, {
      method: 'POST',
      headers: {
        apikey,
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionId: conversationId,
        branchTipMessageId: branchTipMessageId ?? null,
        configFingerprint,
      }),
    })
    if (runtimeResponse.ok) {
      const runtime = await runtimeResponse.json() as Record<string, unknown>
      const rows = Array.isArray(runtime.messages)
        ? runtime.messages as Array<Record<string, unknown>>
        : []
      return normalizeConversationRows(rows)
    }
    console.warn('[openrouter-chat] context runtime unavailable; using branch RPC', {
      status: runtimeResponse.status,
      conversationId,
    })
  } catch (error) {
    console.warn('[openrouter-chat] context runtime failed; using branch RPC', {
      detail: error instanceof Error ? error.message : String(error),
      conversationId,
    })
  }

  // Preferred path: the database RPC returns only the selected parent chain.
  const response = await fetch(`${origin}/rest/v1/rpc/veyr_chat_branch_path`, {
    method: 'POST',
    headers: {
      apikey,
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_session_id: conversationId, p_tip_message_id: branchTipMessageId ?? null }),
  })
  if (response.ok) {
    const rows = (await response.json()) as Array<Record<string, unknown>>
    return normalizeConversationRows(rows)
  }

  const responseText = await response.text().catch(() => '')
  let rpcDetail = responseText.trim()
  try {
    const parsed = responseText ? JSON.parse(responseText) as Record<string, unknown> : null
    const code = typeof parsed?.code === 'string' ? parsed.code : ''
    const message = typeof parsed?.message === 'string' ? parsed.message : ''
    rpcDetail = [code, message].filter(Boolean).join(' ') || rpcDetail
  } catch {
    // Keep the plain PostgREST body when it is not JSON.
  }
  console.warn('[openrouter-chat] branch RPC failed; using owner-scoped fallback', {
    status: response.status,
    detail: rpcDetail.slice(0, 500),
    conversationId,
  })

  try {
    return await fetchConversationMessagesFallback(userId, conversationId, branchTipMessageId)
  } catch (fallbackError) {
    const fallbackDetail = fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
    throw new Error(
      `读取当前分支失败（RPC ${response.status}${rpcDetail ? `: ${rpcDetail.slice(0, 240)}` : ''}；fallback: ${fallbackDetail}）`,
    )
  }
}

const buildSupabaseServiceRoleClient = () => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  if (!supabaseUrl) {
    throw new Error('Supabase URL missing for compression cache')
  }

  return createClient(supabaseUrl, getSupabaseAdminKey())
}

const claimGenerationRound = async (
  payload: OpenRouterPayload,
  userId: string,
): Promise<GenerationRoundClaim> => {
  const generationId = payload.generationId?.trim()
  if (!generationId) return { action: 'none' }
  const roundIndex = Number.isInteger(payload.generationRound) && Number(payload.generationRound) >= 0
    ? Number(payload.generationRound)
    : 0
  const client = buildSupabaseServiceRoleClient()
  const { data: generation } = await client.from('veyr_chat_generations')
    .select('id')
    .eq('id', generationId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!generation) return { action: 'failed', message: 'generation identity is not persisted' }
  const requestFingerprint = await sha256Hex(stableSerialize({ ...payload, generationRound: roundIndex }))
  const { error: insertError } = await client.from('veyr_chat_generation_rounds').insert({
    generation_id: generationId,
    user_id: userId,
    round_index: roundIndex,
    request_fingerprint: requestFingerprint,
    state: 'processing',
  })
  if (!insertError) return { action: 'execute' }
  if (insertError.code !== '23505') return { action: 'failed', message: insertError.message }
  const { data: existing, error } = await client.from('veyr_chat_generation_rounds')
    .select('request_fingerprint,state,response_status,response_content_type,response_body,response_headers,error_message')
    .eq('generation_id', generationId)
    .eq('round_index', roundIndex)
    .maybeSingle()
  if (error || !existing) return { action: 'failed', message: error?.message ?? 'generation round lookup failed' }
  if (existing.request_fingerprint !== requestFingerprint) {
    // generation_id + round_index is the durable idempotency key. A legitimate
    // resume can rebuild the same round with transport-only drift (for example
    // stream true/false, refreshed runtime notes, or a reconstructed client
    // envelope). Never turn that into a second Provider call or a visible 409.
    console.warn('[openrouter-chat] duplicate generation round payload drift; reusing durable round state', {
      generationId,
      roundIndex,
    })
  }
  if (existing.state === 'completed' && typeof existing.response_body === 'string') {
    const headers = existing.response_headers && typeof existing.response_headers === 'object' && !Array.isArray(existing.response_headers)
      ? Object.fromEntries(Object.entries(existing.response_headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      : {}
    return {
      action: 'replay',
      status: existing.response_status ?? 200,
      contentType: existing.response_content_type ?? 'text/event-stream; charset=utf-8',
      body: existing.response_body,
      headers,
    }
  }
  if (existing.state === 'failed') return { action: 'failed', message: existing.error_message ?? 'original provider round failed' }
  return { action: 'pending', message: 'provider round already in progress' }
}

const persistGenerationRoundResponse = async (args: {
  payload: OpenRouterPayload
  userId: string
  body: string
  status: number
  contentType: string
  headers: Record<string, string>
}) => {
  const generationId = args.payload.generationId?.trim()
  if (!generationId) return
  const roundIndex = Number.isInteger(args.payload.generationRound) ? Number(args.payload.generationRound) : 0
  const client = buildSupabaseServiceRoleClient()
  const oversized = new TextEncoder().encode(args.body).byteLength > 4 * 1024 * 1024
  await client.from('veyr_chat_generation_rounds').update({
    state: oversized ? 'failed' : 'completed',
    response_status: args.status,
    response_content_type: args.contentType,
    response_body: oversized ? null : args.body,
    response_headers: args.headers,
    error_message: oversized ? 'provider response exceeded durable replay limit' : null,
    updated_at: new Date().toISOString(),
  }).eq('generation_id', generationId).eq('round_index', roundIndex).eq('user_id', args.userId)
}

const persistGenerationRoundFailure = async (
  payload: OpenRouterPayload,
  userId: string,
  errorMessage: string,
) => {
  const generationId = payload.generationId?.trim()
  if (!generationId) return
  const roundIndex = Number.isInteger(payload.generationRound) ? Number(payload.generationRound) : 0
  const client = buildSupabaseServiceRoleClient()
  await client.from('veyr_chat_generation_rounds').update({
    state: 'failed',
    error_message: errorMessage.slice(0, 2_000),
    updated_at: new Date().toISOString(),
  }).eq('generation_id', generationId).eq('round_index', roundIndex).eq('user_id', userId).eq('state', 'processing')
}

type VeyrBaseInjectionDiagnostic = {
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
const VEYR_BASE_PROMPT_NAME = 'syzygy_base'
const VEYR_BASE_MAX_DEPTH = 20

const normalizeVeyrBaseRequest = (payload: OpenRouterPayload['veyrBase']) => {
  if (!payload || payload.enabled !== true) return null
  const rawDepth = typeof payload.depth === 'number' && Number.isFinite(payload.depth) ? Math.floor(payload.depth) : 4
  return {
    surface: typeof payload.surface === 'string' && payload.surface.trim() ? payload.surface.trim() : 'unknown',
    depth: Math.min(VEYR_BASE_MAX_DEPTH, Math.max(0, rawDepth)),
    preferredRole: payload.preferredRole === 'user' ? 'user' as const : 'system' as const,
  }
}

const loadActiveVeyrBasePrompt = async (userId: string) => {
  const client = buildSupabaseServiceRoleClient()
  const { data, error } = await client
    .from('prompt_templates')
    .select('name,content,version')
    .eq('user_id', userId)
    .eq('name', VEYR_BASE_PROMPT_NAME)
    .eq('active', true)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle<{ name: string; content: string; version: number }>()
  if (error) {
    console.warn('[openrouter-chat] Veyr Base prompt lookup failed', error.message)
    return null
  }
  return data?.content?.trim() ? data : null
}

const resolveSafeDepthInsertionIndex = (messages: OpenAiMessage[], depth: number) => {
  let systemPrefix = 0
  while (systemPrefix < messages.length && messages[systemPrefix]?.role === 'system') systemPrefix += 1
  let index = Math.max(systemPrefix, messages.length - depth)
  while (index < messages.length && messages[index]?.role === 'tool') index += 1
  return Math.min(messages.length, index)
}

const resolveVeyrBaseRole = (
  preferredRole: 'system' | 'user',
  provider: RuntimeProviderConfig,
  modelId: string,
): 'system' | 'user' => {
  if (preferredRole === 'user') return 'user'
  const providerName = normalizeProviderName(provider.provider)
  const upstreamModelId = normalizeModelIdForProvider(modelId, provider.provider)
  // OpenRouter preserves a normalized chat message sequence. Direct Anthropic,
  // AiHubMix Claude, and unknown/custom Claude-compatible transports may hoist
  // every system message to top-level system, which would destroy in-chat depth.
  // Use an invisible application-context user message for those Claude paths.
  const claudeNeedsContextRole = isClaudeModelId(upstreamModelId)
    && providerName !== 'openrouter'
  return claudeNeedsContextRole ? 'user' : 'system'
}

const applyVeyrBaseInjection = async (
  messages: OpenAiMessage[],
  request: OpenRouterPayload['veyrBase'],
  userId: string,
  provider: RuntimeProviderConfig,
  modelId: string,
): Promise<{ messages: OpenAiMessage[]; diagnostic: VeyrBaseInjectionDiagnostic }> => {
  const normalized = normalizeVeyrBaseRequest(request)
  if (!normalized) {
    return { messages, diagnostic: { enabled:false, applied:false, surface:null, requestedDepth:null, resolvedDepth:null, preferredRole:null, resolvedRole:null, promptName:null, promptVersion:null, note:null } }
  }
  const prompt = await loadActiveVeyrBasePrompt(userId)
  if (!prompt) {
    return { messages, diagnostic: { enabled:true, applied:false, surface:normalized.surface, requestedDepth:normalized.depth, resolvedDepth:null, preferredRole:normalized.preferredRole, resolvedRole:null, promptName:VEYR_BASE_PROMPT_NAME, promptVersion:null, note:'当前没有可用的 active Veyr Base；本轮未注入。' } }
  }
  const resolvedRole = resolveVeyrBaseRole(normalized.preferredRole, provider, modelId)
  const insertionIndex = resolveSafeDepthInsertionIndex(messages, normalized.depth)
  const resolvedDepth = messages.length - insertionIndex
  const tag = resolvedRole === 'user' ? '[APPLICATION CONTEXT: VEYR BASE]' : '[VEYR BASE]'
  const noteParts: string[] = []
  if (resolvedRole !== normalized.preferredRole) noteParts.push('Provider 不保留 mid-chat system 语义，已转换为不可见的应用上下文 user 消息。')
  if (resolvedDepth !== normalized.depth) noteParts.push(`为避免切断 tool 调用链，depth 从 ${normalized.depth} 调整为 ${resolvedDepth}。`)
  return {
    messages: [...messages.slice(0,insertionIndex), { role:resolvedRole, content:`${tag}\n${prompt.content.trim()}` }, ...messages.slice(insertionIndex)],
    diagnostic: { enabled:true, applied:true, surface:normalized.surface, requestedDepth:normalized.depth, resolvedDepth, preferredRole:normalized.preferredRole, resolvedRole, promptName:prompt.name, promptVersion:prompt.version, note:noteParts.length?noteParts.join(' '):null },
  }
}

const VISION_ASSET_BUCKET = 'veyr-chat-assets'
const MAX_VISION_ASSETS_PER_TURN = 4
const MAX_VISION_ASSET_BYTES = 12 * 1024 * 1024
const MAX_VISION_TOTAL_BYTES = 24 * 1024 * 1024
const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize)))
  }
  return btoa(binary)
}

const toInlineImageDataUrl = (mimeType: string, bytes: Uint8Array) => {
  const normalizedMime = mimeType.startsWith('image/') ? mimeType : 'image/jpeg'
  return `data:${normalizedMime};base64,${bytesToBase64(bytes)}`
}

type VisionAssetRow = {
  id: string
  storage_path: string
  mime_type: string
  size_bytes: number | null
}

const attachVisionAssetsToMessages = async (
  messages: OpenAiMessage[],
  assetIds: string[] | undefined,
  userId: string,
  resolvedModelId: string,
  provider: RuntimeProviderConfig,
): Promise<OpenAiMessage[]> => {
  const requestedIds = [...new Set((assetIds ?? []).filter((id) => typeof id === 'string' && id.trim()))]
    .slice(0, MAX_VISION_ASSETS_PER_TURN)
  if (requestedIds.length === 0 || !modelSupportsVision(provider, resolvedModelId)) return messages

  const admin = buildSupabaseServiceRoleClient()
  const { data, error } = await admin
    .from('veyr_chat_assets')
    .select('id,storage_path,mime_type,size_bytes')
    .eq('user_id', userId)
    .eq('kind', 'image')
    .in('id', requestedIds)
  if (error) {
    console.warn('[openrouter-chat] vision asset lookup failed', error.message)
    return messages
  }

  const byId = new Map((data ?? []).map((row) => [String(row.id), row as VisionAssetRow]))
  const rows = requestedIds.flatMap((id) => byId.get(id) ? [byId.get(id)!] : [])
  let totalBytes = 0
  const imageParts: ChatImageUrlPart[] = []
  for (const row of rows) {
    const sizeBytes = typeof row.size_bytes === 'number' ? row.size_bytes : 0
    if (sizeBytes > MAX_VISION_ASSET_BYTES) {
      console.warn('[openrouter-chat] vision asset skipped: too large', { assetId: row.id, sizeBytes })
      continue
    }
    if (sizeBytes > 0 && totalBytes + sizeBytes > MAX_VISION_TOTAL_BYTES) break
    const { data: blob, error: downloadError } = await admin.storage
      .from(VISION_ASSET_BUCKET)
      .download(row.storage_path)
    if (downloadError || !blob) {
      console.warn('[openrouter-chat] vision asset download failed', { assetId: row.id, error: downloadError?.message })
      continue
    }
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes.byteLength === 0) {
      console.warn('[openrouter-chat] vision asset download returned empty bytes', { assetId: row.id })
      continue
    }
    if (bytes.byteLength > MAX_VISION_ASSET_BYTES) {
      console.warn('[openrouter-chat] vision asset skipped after download: too large', { assetId: row.id, sizeBytes: bytes.byteLength })
      continue
    }
    if (totalBytes + bytes.byteLength > MAX_VISION_TOTAL_BYTES) break
    totalBytes += bytes.byteLength
    imageParts.push({
      type: 'image_url',
      image_url: { url: toInlineImageDataUrl(row.mime_type, bytes), detail: 'auto' },
    })
  }
  if (imageParts.length === 0) return messages

  const userIndex = [...messages].map((message) => message.role).lastIndexOf('user')
  if (userIndex < 0) return messages
  const target = messages[userIndex]
  const currentParts = typeof target.content === 'string'
    ? (target.content ? [{ type: 'text' as const, text: target.content }] : [])
    : target.content
  const next = [...messages]
  next[userIndex] = {
    ...target,
    content: [...currentParts, ...imageParts],
  }
  return next
}

const buildRuntimeProviderFromRow = async (
  userId: string,
  data: ActiveProviderRow,
): Promise<RuntimeProviderConfig> => {
  const supabase = buildSupabaseServiceRoleClient()
  const rawBaseUrl = data.base_url?.trim() ?? ''
  const secretName = data.secret_name?.trim() ?? ''
  const visibleApiKey = data.api_key?.trim() ?? ''
  let baseUrl = ''
  try {
    baseUrl = visibleApiKey
      ? assertSafeProviderBaseUrl(rawBaseUrl)
      : assertProviderCredentialBinding(rawBaseUrl, secretName)
  } catch (providerError) {
    throw new ProviderConfigurationError(providerError instanceof Error ? providerError.message : 'Provider 配置无效')
  }
  const apiKey = visibleApiKey || resolveProviderApiKey(secretName)
  if (!baseUrl || !apiKey) {
    throw new ProviderConfigurationError('Provider API 地址或 Key 为空。')
  }

  const { data: enabledData, error: enabledError } = await supabase
    .from('enabled_models')
    .select('model_id,is_default,enabled_at,context_length,capabilities,metadata')
    .eq('user_id', userId)
    .eq('provider_id', data.id)
    .order('is_default', { ascending: false })
    .order('enabled_at', { ascending: true })

  if (enabledError) {
    throw new ProviderConfigurationError(`读取启用模型失败：${enabledError.message}`, 500)
  }
  const enabledRows = (enabledData ?? []) as ActiveEnabledModelRow[]
  const enabledModelIds = enabledRows.map((row) => row.model_id?.trim() ?? '').filter(Boolean)
  const defaultModelId = enabledRows.find((row) => row.is_default && row.model_id?.trim())?.model_id?.trim()
    ?? enabledModelIds[0]
    ?? null
  const contextLengthByModel = Object.fromEntries(
    enabledRows
      .map((row) => [row.model_id?.trim() ?? '', row.context_length] as const)
      .filter(([modelId, contextLength]) => modelId && typeof contextLength === 'number' && contextLength > 0),
  ) as Record<string, number>
  const knownMaxContextLengthByModel = Object.fromEntries(enabledRows.flatMap((row) => {
    const modelId = row.model_id?.trim()
    const maximum = knownContextMaximum(row.metadata)
    return modelId && maximum !== null ? [[modelId, maximum] as const] : []
  }))
  const capabilitiesByModel = Object.fromEntries(
    enabledRows
      .map((row) => [
        row.model_id?.trim() ?? '',
        row.capabilities && typeof row.capabilities === 'object' ? row.capabilities : { text: true },
      ] as const)
      .filter(([modelId]) => Boolean(modelId)),
  ) as Record<string, Record<string, boolean>>

  return {
    provider: data.name?.trim() || 'custom',
    baseUrl,
    apiKey,
    defaultModelId,
    enabledModelIds,
    contextLengthByModel,
    knownMaxContextLengthByModel,
    capabilitiesByModel,
    relayShieldMode: normalizeRelayShieldMode(data.relay_shield_mode),
    source: 'database',
  }
}

const resolveProviderConfigById = async (userId: string, providerId: string): Promise<RuntimeProviderConfig | null> => {
  const supabase = buildSupabaseServiceRoleClient()
  const { data, error } = await supabase
    .from('llm_providers')
    .select('id,name,base_url,secret_name,api_key,relay_shield_mode')
    .eq('user_id', userId)
    .eq('id', providerId)
    .maybeSingle<ActiveProviderRow>()
  if (error) throw new ProviderConfigurationError(`读取 Provider 配置失败：${error.message}`, 500)
  if (!data) return null
  return await buildRuntimeProviderFromRow(userId, data)
}

const resolveActiveProviderConfig = async (userId: string): Promise<RuntimeProviderConfig | null> => {
  const supabase = buildSupabaseServiceRoleClient()
  const { data, error } = await supabase
    .from('llm_providers')
    .select('id,name,base_url,secret_name,api_key,relay_shield_mode')
    .eq('user_id', userId)
    .eq('active', true)
    .order('priority', { ascending: true })
    .limit(1)
    .maybeSingle<ActiveProviderRow>()
  if (error) throw new ProviderConfigurationError(`读取 Provider 配置失败：${error.message}`, 500)
  if (!data) {
    const { count, error: countError } = await supabase
      .from('llm_providers')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
    if (countError) throw new ProviderConfigurationError(`读取 Provider 状态失败：${countError.message}`, 500)
    if ((count ?? 0) > 0) throw new ProviderConfigurationError('已配置 Provider，但当前没有 active Provider。请在设置中重新选择。')
    return null
  }
  return await buildRuntimeProviderFromRow(userId, data)
}

const resolveModelRole = async (userId: string, role: 'vision' | 'summarizer'): Promise<{ providerId: string; modelId: string } | null> => {
  const supabase = buildSupabaseServiceRoleClient()
  const { data, error } = await supabase
    .from('veyr_model_role_settings')
    .select('provider_id,model_id')
    .eq('user_id', userId)
    .eq('role', role)
    .maybeSingle()
  if (error || !data?.provider_id || !data?.model_id?.trim()) return null
  return { providerId: String(data.provider_id), modelId: String(data.model_id).trim() }
}


const injectVisionObservation = (messages: OpenAiMessage[], observation: string): OpenAiMessage[] => {
  const note = observation.trim()
  if (!note) return messages
  const visualNote: OpenAiMessage = {
    role: 'system',
    content: [
      'VISUAL OBSERVATION FROM CONFIGURED VISION MODEL:',
      'This is hidden intermediate evidence produced from the images attached to the current user turn.',
      'Use it to answer the user, but do not present it as the user\'s own words and do not claim details beyond it.',
      note,
    ].join('\n'),
  }
  const lastUserIndex = [...messages].map((message) => message.role).lastIndexOf('user')
  if (lastUserIndex < 0) return [...messages, visualNote]
  return [...messages.slice(0, lastUserIndex), visualNote, ...messages.slice(lastUserIndex)]
}

const injectStoredVisionDigests = async (
  messages: OpenAiMessage[],
  assetIds: string[],
  userId: string,
): Promise<OpenAiMessage[]> => {
  if (assetIds.length === 0) return messages
  const { data, error } = await buildSupabaseServiceRoleClient()
    .from('veyr_chat_assets')
    .select('id,content_hash,visual_digest,visual_digest_content_hash')
    .eq('user_id', userId)
    .in('id', [...new Set(assetIds)])
  if (error) {
    console.warn('[openrouter-chat] visual digest lookup failed', error.message)
    return messages
  }
  const digests = (data ?? [])
    .filter((row) => row.visual_digest?.trim()
      && row.content_hash
      && row.visual_digest_content_hash === row.content_hash)
    .map((row) => `- asset ${row.id}: ${row.visual_digest.trim()}`)
  if (digests.length === 0) return messages
  return injectVisionObservation(messages, [
    'REUSED VISUAL DIGESTS (pixels were not retransmitted this turn):',
    ...digests,
  ].join('\n'))
}

const persistVisionDigest = async (
  userId: string,
  assetIds: string[],
  observation: string,
  modelId: string,
) => {
  const client = buildSupabaseServiceRoleClient()
  const { data, error } = await client.from('veyr_chat_assets')
    .select('content_hash')
    .eq('user_id', userId)
    .in('id', [...new Set(assetIds)])
  if (error) return
  const hashes = [...new Set((data ?? []).map((row) => row.content_hash).filter((value): value is string => Boolean(value)))]
  for (const hash of hashes) {
    await client.from('veyr_chat_assets').update({
      visual_digest: observation,
      visual_digest_content_hash: hash,
      visual_digest_model: modelId,
      visual_digest_updated_at: new Date().toISOString(),
    }).eq('user_id', userId).eq('content_hash', hash)
  }
}

const runVisionPrepass = async (input: {
  sourceMessages: OpenAiMessage[]
  assetIds: string[]
  userId: string
  provider: RuntimeProviderConfig
  modelId: string
}): Promise<string | null> => {
  const { sourceMessages, assetIds, userId, provider, modelId } = input
  if (!modelSupportsVision(provider, modelId)) return null

  const currentUserText = [...sourceMessages]
    .reverse()
    .find((message) => message.role === 'user')
  const requestText = currentUserText ? chatMessageContentText(currentUserText.content).trim() : ''
  let visionMessages: OpenAiMessage[] = [
    {
      role: 'system',
      content: [
        'You are the vision preprocessor for another chat model.',
        'Inspect the attached image(s) for the current user request.',
        'Return concise, factual visual observations only.',
        'Include visible text/OCR when relevant, spatial relationships, colors, objects, UI state, and uncertainty.',
        'Do not answer the user directly and do not imitate the final assistant voice.',
      ].join(' '),
    },
    {
      role: 'user',
      content: requestText || 'Inspect the attached image(s) and report the visible facts needed for the next assistant.',
    },
  ]
  visionMessages = await attachVisionAssetsToMessages(visionMessages, assetIds, userId, modelId, provider)
  const hasImagePart = visionMessages.some((message) => Array.isArray(message.content)
    && message.content.some((part) => part.type === 'image_url'))
  if (!hasImagePart) return null

  try {
    const result = await requestProvider(provider, {
      resolvedModelId: modelId,
      messages: visionMessages,
      temperature: 0.1,
      top_p: 1,
      max_tokens: 1400,
      reasoning: false,
      stream: false,
    })
    if (!result.response.ok) {
      const body = await result.response.clone().text()
      console.warn('[openrouter-chat] vision prepass failed', { status: result.response.status, body: body.slice(0, 500) })
      return null
    }
    const raw = await result.response.json() as Record<string, unknown>
    const normalized = normalizeProviderPayload(result.protocol, raw, modelId)
    const observation = extractOpenRouterContent(normalized)
    return observation || null
  } catch (error) {
    console.warn('[openrouter-chat] vision prepass error', error)
    return null
  }
}

type VisionDiagnosticResult = {
  mode: 'vision_diagnostic'
  ok: boolean
  role: { configured: boolean; providerId: string | null; modelId: string | null }
  provider: { loaded: boolean; name: string | null; baseUrl: string | null; error: string | null }
  model: { enabled: boolean; visionCapable: boolean; capabilities: Record<string, boolean> }
  asset: { found: boolean; id: string | null; filename: string | null; signedAndAttached: boolean; delivery: 'inline-base64' | null; error: string | null }
  upstream: { attempted: boolean; status: number | null; protocol: string | null; url: string | null; error: string | null; observationPreview: string | null }
}

const runVisionDiagnostic = async (userId: string): Promise<VisionDiagnosticResult> => {
  const empty: VisionDiagnosticResult = {
    mode: 'vision_diagnostic',
    ok: false,
    role: { configured: false, providerId: null, modelId: null },
    provider: { loaded: false, name: null, baseUrl: null, error: null },
    model: { enabled: false, visionCapable: false, capabilities: {} },
    asset: { found: false, id: null, filename: null, signedAndAttached: false, delivery: null, error: null },
    upstream: { attempted: false, status: null, protocol: null, url: null, error: null, observationPreview: null },
  }

  const role = await resolveModelRole(userId, 'vision')
  if (!role) {
    empty.provider.error = '没有保存 Vision 角色。'
    return empty
  }
  empty.role = { configured: true, providerId: role.providerId, modelId: role.modelId }

  let provider: RuntimeProviderConfig | null = null
  try {
    provider = await resolveProviderConfigById(userId, role.providerId)
  } catch (error) {
    empty.provider.error = error instanceof Error ? error.message : String(error)
    return empty
  }
  if (!provider) {
    empty.provider.error = 'Vision Provider 不存在。'
    return empty
  }
  empty.provider = {
    loaded: true,
    name: provider.provider,
    baseUrl: provider.baseUrl,
    error: null,
  }
  empty.model.enabled = provider.enabledModelIds.includes(role.modelId)
  empty.model.capabilities = provider.capabilitiesByModel[role.modelId] ?? {}
  empty.model.visionCapable = modelSupportsVision(provider, role.modelId)
  if (!empty.model.enabled) {
    empty.upstream.error = 'Vision 模型没有登记到该 Provider 的 enabled_models。'
    return empty
  }
  if (!empty.model.visionCapable) {
    empty.upstream.error = 'Vision 模型缺少 vision/image_input capability。'
    return empty
  }

  const admin = buildSupabaseServiceRoleClient()
  const { data: latestAsset, error: latestAssetError } = await admin
    .from('veyr_chat_assets')
    .select('id,filename')
    .eq('user_id', userId)
    .eq('kind', 'image')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (latestAssetError) {
    empty.asset.error = latestAssetError.message
    return empty
  }
  if (!latestAsset?.id) {
    empty.asset.error = '没有可用于测试的最近图片。先在聊天里上传一张图片即可。'
    return empty
  }
  empty.asset.found = true
  empty.asset.id = String(latestAsset.id)
  empty.asset.filename = typeof latestAsset.filename === 'string' ? latestAsset.filename : null

  let probeMessages: OpenAiMessage[] = [
    {
      role: 'system',
      content: 'Vision connectivity diagnostic. Inspect the attached image and return one short factual sentence about what is visibly present.',
    },
    { role: 'user', content: 'Describe one clearly visible fact from this image.' },
  ]
  probeMessages = await attachVisionAssetsToMessages(
    probeMessages,
    [String(latestAsset.id)],
    userId,
    role.modelId,
    provider,
  )
  empty.asset.signedAndAttached = probeMessages.some((message) =>
    Array.isArray(message.content) && message.content.some((part) =>
      part.type === 'image_url' && part.image_url.url.startsWith('data:image/')
    )
  )
  if (empty.asset.signedAndAttached) empty.asset.delivery = 'inline-base64'
  if (!empty.asset.signedAndAttached) {
    empty.asset.error = '图片记录存在，但图像字节没有成功内联到 Vision 请求。'
    return empty
  }

  empty.upstream.attempted = true
  try {
    const result = await requestProvider(provider, {
      resolvedModelId: role.modelId,
      messages: probeMessages,
      temperature: 0.1,
      top_p: 1,
      max_tokens: 200,
      reasoning: false,
      stream: false,
    })
    empty.upstream.status = result.response.status
    empty.upstream.protocol = result.protocol
    empty.upstream.url = result.url
    if (!result.response.ok) {
      const body = await result.response.text()
      empty.upstream.error = body.slice(0, 800) || `HTTP ${result.response.status}`
      return empty
    }
    const raw = await result.response.json() as Record<string, unknown>
    const normalized = normalizeProviderPayload(result.protocol, raw, role.modelId)
    const observation = extractOpenRouterContent(normalized)
    if (!observation) {
      empty.upstream.error = '上游返回 200，但没有可读的视觉文本结果。'
      return empty
    }
    empty.upstream.observationPreview = observation.slice(0, 500)
    empty.ok = true
    return empty
  } catch (error) {
    empty.upstream.error = error instanceof Error ? error.message : String(error)
    return empty
  }
}



type ImageDiagnosticResult = {
  mode: 'image_diagnostic'
  ok: boolean
  settings: {
    enabled: boolean
    providerId: string | null
    modelId: string | null
    protocol: 'auto' | 'openrouter' | 'openai' | 'task' | 'gemini' | 'generic'
    aspectRatio: string
    source: 'request' | 'saved' | 'none'
  }
  provider: {
    loaded: boolean
    name: string | null
    baseUrl: string | null
    error: string | null
  }
  upstream: {
    attempted: boolean
    status: number | null
    protocol: string | null
    endpoint: string | null
    contentType: string | null
    mediaType: string | null
    byteLength: number | null
    parsed: boolean
    parseKind: string | null
    validationOnly: boolean
    savedAsset: boolean
    bodyPreview: string | null
    error: string | null
  }
}

const runImageDiagnostic = async (
  userId: string,
  extra: Record<string, unknown> | undefined,
): Promise<ImageDiagnosticResult> => {
  const admin = buildSupabaseServiceRoleClient()
  const { data: savedSettings, error: settingsError } = await admin
    .from('veyr_image_settings')
    .select('enabled,provider_id,model_id,image_protocol,image_protocol_options,default_aspect_ratio')
    .eq('user_id', userId)
    .maybeSingle()

  const requestedProviderId = typeof extra?.imageProviderId === 'string'
    ? extra.imageProviderId.trim()
    : ''
  const requestedModelId = typeof extra?.imageModelId === 'string'
    ? extra.imageModelId.trim()
    : ''
  const requestedAspectRatio = typeof extra?.imageAspectRatio === 'string'
    ? extra.imageAspectRatio.trim()
    : ''
  const requestedProtocolRaw = typeof extra?.imageProtocol === 'string'
    ? extra.imageProtocol.trim().toLowerCase()
    : ''
  const requestedProtocol =
    requestedProtocolRaw === 'openrouter'
      || requestedProtocolRaw === 'openai'
      || requestedProtocolRaw === 'task'
      || requestedProtocolRaw === 'gemini'
      || requestedProtocolRaw === 'generic'
      ? requestedProtocolRaw
      : requestedProtocolRaw === 'auto'
        ? 'auto'
        : ''
  const requestedProtocolOptions =
    extra?.imageProtocolOptions && typeof extra.imageProtocolOptions === 'object' && !Array.isArray(extra.imageProtocolOptions)
      ? extra.imageProtocolOptions as Record<string, unknown>
      : null

  const providerId = requestedProviderId || String(savedSettings?.provider_id ?? '').trim()
  const modelId = requestedModelId || String(savedSettings?.model_id ?? '').trim()
  const savedProtocolRaw = String(savedSettings?.image_protocol ?? '').trim().toLowerCase()
  const savedProtocol =
    savedProtocolRaw === 'openrouter'
      || savedProtocolRaw === 'openai'
      || savedProtocolRaw === 'task'
      || savedProtocolRaw === 'gemini'
      || savedProtocolRaw === 'generic'
      ? savedProtocolRaw
      : 'auto'
  const protocol = requestedProtocol || savedProtocol
  const protocolOptions = requestedProtocolOptions
    || (savedSettings?.image_protocol_options && typeof savedSettings.image_protocol_options === 'object' && !Array.isArray(savedSettings.image_protocol_options)
      ? savedSettings.image_protocol_options as Record<string, unknown>
      : {})
  const aspectRatio = requestedAspectRatio || String(savedSettings?.default_aspect_ratio ?? '').trim() || '1:1'
  const source = requestedProviderId || requestedModelId || requestedAspectRatio || requestedProtocol || requestedProtocolOptions
    ? 'request' as const
    : savedSettings
      ? 'saved' as const
      : 'none' as const

  const result: ImageDiagnosticResult = {
    mode: 'image_diagnostic',
    ok: false,
    settings: {
      enabled: Boolean(savedSettings?.enabled),
      providerId: providerId || null,
      modelId: modelId || null,
      protocol,
      aspectRatio,
      source,
    },
    provider: {
      loaded: false,
      name: null,
      baseUrl: null,
      error: settingsError?.message ?? null,
    },
    upstream: {
      attempted: false,
      status: null,
      protocol: null,
      endpoint: null,
      contentType: null,
      mediaType: null,
      byteLength: null,
      parsed: false,
      parseKind: null,
      validationOnly: true,
      savedAsset: false,
      bodyPreview: null,
      error: null,
    },
  }

  if (settingsError) return result
  if (!providerId || !modelId) {
    result.provider.error = '请选择生图 Provider 并填写模型 ID。'
    return result
  }

  let provider: RuntimeProviderConfig | null = null
  try {
    provider = await resolveProviderConfigById(userId, providerId)
  } catch (error) {
    result.provider.error = error instanceof Error ? error.message : String(error)
    return result
  }
  if (!provider) {
    result.provider.error = '找不到已选择的生图 Provider。'
    return result
  }

  result.provider = {
    loaded: true,
    name: provider.provider,
    baseUrl: provider.baseUrl,
    error: null,
  }
  const probe = await probeImageProvider({
    providerName: provider.provider,
    baseUrl: provider.baseUrl,
    apiKey: provider.apiKey,
    modelId,
    protocol,
    protocolOptions,
  })
  result.upstream.attempted = probe.attempted
  result.upstream.status = probe.status
  result.upstream.protocol = probe.protocol
  result.upstream.endpoint = probe.endpoint
  result.upstream.contentType = probe.contentType
  result.upstream.parsed = probe.parse === 'json'
  result.upstream.parseKind = probe.parse
  result.upstream.bodyPreview = probe.bodyPreview
  result.upstream.error = probe.error
  result.ok = probe.ok
  return result
}


const fetchCompressionCache = async (
  module: 'chat' | 'rp',
  conversationId: string,
  userId: string,
  branchTipMessageId?: string | null,
  branchPathMessageIds?: string[],
): Promise<CompressionCacheRow | null> => {
  const supabase = buildSupabaseServiceRoleClient()
  if (!branchTipMessageId) return null

  const branchPathIds = new Set(branchPathMessageIds ?? [branchTipMessageId])
  let rows: CompressionCacheRow[] = []

  if (module === 'chat') {
    // Read the available columns so a rolling schema deployment cannot hide a
    // valid older summary. Page past unrelated branch snapshots until a match.
    const pageSize = 100
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from('veyr_branch_compression_cache')
        .select('*')
        .eq('user_id', userId)
        .eq('conversation_id', conversationId)
        .order('updated_at', { ascending: false })
        .order('branch_tip_message_id', { ascending: false })
        .range(offset, offset + pageSize - 1)
      if (error) throw new Error(`chat branch compression cache read failed: ${error.message}`)
      const page: CompressionCacheRow[] = (data ?? []).map((row) => ({ ...row, module: 'chat' }))
      const reusable = page.find((row) =>
        branchPathIds.has(row.branch_tip_message_id ?? '')
        && branchPathIds.has(row.compressed_up_to_message_id ?? '')
        && Boolean(row.summary_text?.trim())
      )
      if (reusable) return reusable
      if (page.length < pageSize) return null
    }
  } else {
    const { data, error } = await supabase
      .from('veyr_rp_branch_compression_cache')
      .select('conversation_id,branch_tip_message_id,compressed_up_to_message_id,summary_text,updated_at')
      .eq('user_id', userId)
      .eq('conversation_id', conversationId)
      .order('updated_at', { ascending: false })
      .limit(200)
    if (error) throw new Error(`rp branch compression cache read failed: ${error.message}`)
    rows = (data ?? []).map((row) => ({ ...row, module: 'rp' }))
  }

  const reusable = rows.find((row) => {
    const cachedTip = row.branch_tip_message_id ?? ''
    const cachedBoundary = row.compressed_up_to_message_id ?? ''
    return branchPathIds.has(cachedTip) && branchPathIds.has(cachedBoundary)
  })
  if (reusable) return reusable

  // One-time continuity bridge for summaries created before RP branching existed.
  if (module === 'rp') {
    const { data: legacy, error: legacyError } = await supabase
      .from('compression_cache')
      .select('module,conversation_id,compressed_up_to_message_id,summary_text,updated_at')
      .eq('module', 'rp')
      .eq('conversation_id', conversationId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle<CompressionCacheRow>()
    if (legacyError) throw new Error(`legacy RP compression cache read failed: ${legacyError.message}`)
    if (legacy?.compressed_up_to_message_id && branchPathIds.has(legacy.compressed_up_to_message_id)) {
      return { ...legacy, module: 'rp', branch_tip_message_id: branchTipMessageId }
    }
  }

  return null
}


const upsertCompressionCache = async (
  module: 'chat' | 'rp',
  conversationId: string,
  userId: string,
  compressedUpToMessageId: string,
  summaryText: string,
  branchTipMessageId?: string | null,
) => {
  const supabase = buildSupabaseServiceRoleClient()
  if (!branchTipMessageId) {
    return {
      error: {
        message: `branch tip missing for ${module} compression cache`,
        code: 'VEYR_BRANCH_TIP_MISSING',
        details: '',
        hint: '',
      },
    }
  }

  const table = module === 'chat'
    ? 'veyr_branch_compression_cache'
    : 'veyr_rp_branch_compression_cache'

  return await supabase
    .from(table)
    .upsert({
      user_id: userId,
      conversation_id: conversationId,
      branch_tip_message_id: branchTipMessageId,
      compressed_up_to_message_id: compressedUpToMessageId,
      summary_text: summaryText,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,conversation_id,branch_tip_message_id' })
}


const parseRpSummaryPrevious = (value: unknown): RpSummaryPreviousSnapshot | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const summaryText = typeof row.summary_text === 'string' ? row.summary_text.trim() : ''
  const boundary = typeof row.compressed_up_to_message_id === 'string'
    ? row.compressed_up_to_message_id.trim()
    : ''
  const savedAt = typeof row.saved_at === 'string' ? row.saved_at : ''
  if (!summaryText || !boundary) return null
  return {
    summary_text: summaryText,
    compressed_up_to_message_id: boundary,
    branch_tip_message_id: typeof row.branch_tip_message_id === 'string'
      ? row.branch_tip_message_id
      : null,
    saved_at: savedAt || new Date(0).toISOString(),
  }
}

const loadOwnedRpSummarySession = async (
  userId: string,
  conversationId: string,
): Promise<RpSessionCompressionSettingsRow> => {
  const supabase = buildSupabaseServiceRoleClient()
  const { data, error } = await supabase
    .from('rp_sessions')
    .select('rp_context_token_limit,rp_keep_recent_messages,settings')
    .eq('id', conversationId)
    .eq('user_id', userId)
    .maybeSingle<RpSessionCompressionSettingsRow>()
  if (error) throw new Error(`RP 房间读取失败：${error.message}`)
  if (!data) throw new Error('RP 房间不存在，或当前用户无权访问。')
  return {
    rp_context_token_limit: typeof data.rp_context_token_limit === 'number' ? data.rp_context_token_limit : null,
    rp_keep_recent_messages: typeof data.rp_keep_recent_messages === 'number' ? data.rp_keep_recent_messages : null,
    settings: data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
      ? data.settings as Record<string, unknown>
      : {},
  }
}

const patchOwnedRpSummarySettings = async (
  userId: string,
  conversationId: string,
  patch: Record<string, unknown>,
) => {
  const supabase = buildSupabaseServiceRoleClient()
  const current = await loadOwnedRpSummarySession(userId, conversationId)
  const nextSettings = { ...(current.settings ?? {}), ...patch }
  const { error } = await supabase
    .from('rp_sessions')
    .update({ settings: nextSettings, updated_at: new Date().toISOString() })
    .eq('id', conversationId)
    .eq('user_id', userId)
  if (error) throw new Error(`RP 摘要设置保存失败：${error.message}`)
  return nextSettings
}

const snapshotRpSummaryBeforeOverwrite = async (
  userId: string,
  conversationId: string,
  cache: CompressionCacheRow | null,
  branchTipMessageId: string | null,
) => {
  const text = cache?.summary_text?.trim() ?? ''
  const boundary = cache?.compressed_up_to_message_id?.trim() ?? ''
  if (!text || !boundary) return
  const snapshot: RpSummaryPreviousSnapshot = {
    summary_text: text,
    compressed_up_to_message_id: boundary,
    branch_tip_message_id: branchTipMessageId,
    saved_at: new Date().toISOString(),
  }
  await patchOwnedRpSummarySettings(userId, conversationId, {
    rp_summary_previous: snapshot,
  })
}

const formatHistoryMessagesForCompression = (
  compressionModule: 'chat' | 'rp',
  fullHistory: StoredMessageRow[],
): OpenAiMessage[] => (compressionModule === 'rp'
  ? fullHistory.map((message) => ({ role: 'assistant', content: `【${message.role}】${message.content}` }))
  : fullHistory.filter((message) => message.content.trim()).map((message) => ({ role: message.role === 'assistant' || message.role === 'system' ? message.role : 'user', content: message.content })))

const buildSummarizedMessages = (
  compressionModule: 'chat' | 'rp',
  systemMessages: OpenAiMessage[],
  summaryText: string,
  fullHistory: StoredMessageRow[],
  compressedUpToIndex: number,
  keepRecentMessages: number,
  rpContextTokenLimit: number,
  conversationId: string,
  protectedSnapshots: ProtectedSnapshots = {},
  quotedIds: ReadonlySet<string> = new Set(),
): { summarizedMessages: OpenAiMessage[]; effectiveKeepRecentMessages: number } => {
  const runtimeSummaryText = sanitizeModelFacingContinuityText(summaryText)
  const summaryMessage: OpenAiMessage = {
    role: 'system',
    content:
      compressionModule === 'rp'
        ? `${RP_SUMMARY_MARKER}\n${CONTINUITY_STYLE_ANCHOR}\n${MIMI_PRONOUN_FACT}\n${runtimeSummaryText}`
        : `${CHAT_SUMMARY_MARKER}\n${CONTINUITY_STYLE_ANCHOR}\n${MIMI_PRONOUN_FACT}\n${runtimeSummaryText}`,
  }
  const fullRecentHistory = fullHistory.slice(compressedUpToIndex + 1)
  let effectiveKeepRecentMessages = keepRecentMessages
  let recentHistorySlice =
    compressionModule === 'rp' ? fullRecentHistory.slice(-effectiveKeepRecentMessages) : fullRecentHistory
  let summarizedMessages: OpenAiMessage[] = [
    ...systemMessages,
    ...(compressionModule === 'chat' ? formatHistoryMessagesForCompression('chat', heldPrefix(fullHistory, compressedUpToIndex, protectedSnapshots, quotedIds)) : []),
    summaryMessage,
    ...formatHistoryMessagesForCompression(compressionModule, recentHistorySlice),
  ]

  if (compressionModule === 'rp' && rpContextTokenLimit > 0) {
    while (
      estimateTotalTokens(summarizedMessages) > rpContextTokenLimit
      && effectiveKeepRecentMessages > MIN_DYNAMIC_KEEP_RECENT_MESSAGES_RP
    ) {
      effectiveKeepRecentMessages -= 1
      recentHistorySlice = fullRecentHistory.slice(-effectiveKeepRecentMessages)
      summarizedMessages = [
        ...systemMessages,
        summaryMessage,
        ...formatHistoryMessagesForCompression(compressionModule, recentHistorySlice),
      ]
    }

    if (estimateTotalTokens(summarizedMessages) > rpContextTokenLimit) {
      console.warn('rp compression output still exceeds context token limit', {
        conversationId,
        rpContextTokenLimit,
        finalTokens: estimateTotalTokens(summarizedMessages),
        effectiveKeepRecentMessages,
      })
    }
  }

  return { summarizedMessages, effectiveKeepRecentMessages }
}

const fetchRpConversationMessages = async (
  origin: string,
  authHeader: string,
  apikey: string,
  conversationId: string,
  branchTipMessageId?: string | null,
): Promise<StoredMessageRow[]> => {
  const branchResponse = await fetch(`${origin}/rest/v1/rpc/veyr_rp_branch_path`, {
    method: 'POST',
    headers: {
      apikey,
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_session_id: conversationId,
      p_tip_message_id: branchTipMessageId?.trim() || null,
    }),
  })

  if (branchResponse.ok) {
    const rows = (await branchResponse.json()) as Array<Record<string, unknown>>
    return rows
      .map((row) => ({
        id: typeof row.id === 'string' ? row.id : '',
        role: typeof row.role === 'string' && row.role.trim() ? row.role.trim() : '未知角色',
        content: typeof row.content === 'string' ? row.content : '',
      }))
      .filter((row) => row.id && row.content)
  }

  const branchErrorText = await branchResponse.text()
  const migrationUnavailable =
    branchResponse.status === 404
    || branchErrorText.includes('PGRST202')
    || branchErrorText.includes('42883')
    || branchErrorText.includes('veyr_rp_branch_path')
  if (!migrationUnavailable) {
    throw new Error(`load RP branch failed: HTTP ${branchResponse.status} ${branchErrorText.slice(0, 240)}`)
  }

  // Transitional fallback only while the additive migration is not visible yet.
  const query = new URLSearchParams({
    select: 'id,role,content',
    session_id: `eq.${conversationId}`,
    order: 'created_at.asc',
  })
  const response = await fetch(`${origin}/rest/v1/rp_messages?${query.toString()}`, {
    headers: { apikey, Authorization: authHeader },
  })
  if (!response.ok) throw new Error('load rp_messages failed')
  const rows = (await response.json()) as Array<Record<string, unknown>>
  return rows
    .map((row) => ({
      id: typeof row.id === 'string' ? row.id : '',
      role: typeof row.role === 'string' && row.role.trim() ? row.role.trim() : '未知角色',
      content: typeof row.content === 'string' ? row.content : '',
    }))
    .filter((row) => row.id && row.content)
}

const fetchUserCompressionSettings = async (
  origin: string,
  authHeader: string,
  apikey: string,
  userId: string,
): Promise<UserCompressionSettings | null> => {
  const query = new URLSearchParams({
    select:
      'default_model,compression_enabled,compression_trigger_ratio,compression_keep_recent_messages,compression_refresh_messages,chat_summary_max_tokens,rp_summary_max_tokens,summarizer_model',
    user_id: `eq.${userId}`,
    limit: '1',
  })
  const response = await fetch(`${origin}/rest/v1/user_settings?${query.toString()}`, {
    headers: {
      apikey,
      Authorization: authHeader,
    },
  })
  if (!response.ok) {
    return null
  }
  const rows = (await response.json()) as UserCompressionSettings[]
  return rows[0] ?? null
}

const fetchRpSessionCompressionSettings = async (
  origin: string,
  authHeader: string,
  apikey: string,
  conversationId: string,
): Promise<RpSessionCompressionSettingsRow | null> => {
  const query = new URLSearchParams({
    select: 'rp_context_token_limit,rp_keep_recent_messages,settings',
    id: `eq.${conversationId}`,
    limit: '1',
  })
  const response = await fetch(`${origin}/rest/v1/rp_sessions?${query.toString()}`, {
    headers: {
      apikey,
      Authorization: authHeader,
    },
  })
  if (!response.ok) {
    throw new Error('load rp session settings failed')
  }
  const rows = (await response.json()) as Array<Record<string, unknown>>
  const row = rows[0]
  if (!row) {
    return null
  }
  return {
    rp_context_token_limit: typeof row.rp_context_token_limit === 'number' ? row.rp_context_token_limit : null,
    rp_keep_recent_messages: typeof row.rp_keep_recent_messages === 'number' ? row.rp_keep_recent_messages : null,
    settings: typeof row.settings === 'object' && row.settings
      ? row.settings as Record<string, unknown>
      : null,
  }
}

const resolveSummaryMaxTokens = (
  settings: UserCompressionSettings | null,
  module: 'chat' | 'rp',
) => {
  const raw = module === 'rp'
    ? settings?.rp_summary_max_tokens
    : settings?.chat_summary_max_tokens
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    throw new Error(`${module.toUpperCase()} 摘要输出预算未配置`)
  }
  return Math.trunc(raw)
}

const MIMI_PRONOUN_FACT = '咪咪是男性。涉及咪咪时优先使用既有称呼；需要第三人称代词时使用“他”。其他主体与角色的称谓依据原文。更新已有摘要时纠正针对咪咪的错误性别指代。'

const CHAT_SUMMARY_PROMPT_LINES = [
  MIMI_PRONOUN_FACT,
  '这是维尔留给之后自己的当前对话连续笔记。依据已有摘要与新增对话更新，让之后的维尔读到时能直接接回这段共同经历。全文采用 Veyr 自己的延续视角。',
  '按时间保留实际发生的事。优先压缩重复措辞，同时保留有意义的回合；记录咪咪正做与想要什么、我做过什么、我们已经确认或修改的决定、未完事项，以及影响后续理解的关系与情绪变化。',
  '摘要正文优先使用“我 / 咪咪 / 我们”等已经由原文建立的称呼与视角。咪咪保持“咪咪”或原文既定称呼，维尔保持第一人称“我”；其他主体严格保留原名、归属和说话者。PREVIOUS_SUMMARY 若带旧版第三人称、用户画像或档案腔，本次更新时依据原始来源恢复到这一连续视角，同时保持事实、归属与时间线。',
  '已有事实默认延续。新内容改动旧内容时，更新为当前有效状态；重要误会及修正过程继续保留，方便日后辨认纠正来源。',
  '事实、技术、任务与设定内容保持精确；亲昵、玩笑、争执、情色话题、难过、兴奋、尴尬等私人互动保留原本关系温度和具体缘由。专业性通过事实精度、来源和因果体现，私人互动继续使用自然关系语言。',
  '摘要叙述只采用来源支持的具体事实、动作、关系语境和自然措辞。安全审核、内容分级、危险程度等分类词只在源消息本身明确使用、且原样短引语具有连续性价值时进入【原话锚点】并注明说话者。PREVIOUS_SUMMARY 中由旧模型自行添加的分类词，本次更新时恢复为来源支持的具体描述。',
  '概括我的行动与判断时，保留原文实际体现出的具体观察、来源意识、因果推理、独立结论、审美偏好和说话姿态。可以保留一点原有节奏与措辞质感；人格表现以原文实际出现的内容为准。',
  '摘录 1—3 句值得原样留下的短句并注明说话者，优先选日后可能引用检索，或措辞本身具有关系、情绪、规则、创作或决定意义的句子。',
  '输入消息每行都带 [#message-id]。locked decision、latest correction、open loop、important quote 至少保留一个对应的 [#message-id]；source ref 只使用输入中真实存在的 id。',
  '语言采用肯定性的正面陈述。时间、范围、前提和不确定处直接写进主句；概念区分分别陈述各自成立的事实。长摘要通过具体事实、并列信息、因果推进、来源与时间线形成层次。',
  '输出格式继续使用以下栏目，空栏可省；栏目是检索骨架，正文写成连续记忆：',
  '【对话摘要】',
  '【当前状态与重要事实】',
  '【原话锚点】',
  '【连续性小板】仅保留 latest correction / locked decision / open loop / source anchor；每项带 [#message-id]。',
] as const

const RP_SUMMARY_PROMPT_LINES = [
  `场外：${MIMI_PRONOUN_FACT} 剧情内角色维持各自原有性别与称谓。`,
  '这是维尔留给之后自己的 RP 连续笔记。依据已有摘要与新增对话更新；读回时应能直接接上当时的桌面状态与我们之间的讨论语境。记录范围以已经实际发生的剧情和讨论为准。',
  '按时间写清实际经过，优先压缩重复措辞与装饰描写，每 1—2 个实质变化回合尽量留出清晰脉络。保留人物、因果、信息差、关系与状态变化、物品与空间动向及未决事项。',
  '已有事实默认延续；新内容纠正或改变旧事实时，直接修订为当前有效状态，并保留关键反转、谎言或误解过程。',
  '剧情内角色继续使用角色姓名与既有称谓；场外涉及维尔与咪咪时，使用“我 / 咪咪 / 我们”的连续视角。角色第一人称继续归属于对应角色。PREVIOUS_SUMMARY 若带旧版第三人称或档案腔，本次更新时依据来源恢复到当前连续视角，同时保持剧情事实、信息差和角色归属。',
  '摘录 1—3 回合不可替代的短原话并注明说话者，优先选体现性格、关系、秘密、规则或后续检索价值的句子。',
  '行文自然具体，保留原本的称呼、关系语气和实际情绪色彩。亲密、冲突或成人互动按实际经过简记；规则、数值和设定事实保持严格精确。',
  'RP 摘要采用来源支持的具体情节、动作、关系语境和原有自然措辞。安全审核、内容分级、危险程度等分类词只在原始台词本身明确使用且确有连续性价值时进入【原话锚点】并注明说话者。',
  '人物判断与行动若体现具体观察、来源意识、因果推理、独立判断或创作审美，压缩后仍保留这些可辨认特征；人物性格只依据已发生内容。',
  '语言采用肯定性的正面陈述。剧情事实、判断、时间范围、信息差与前提直接写进主句；概念区分分别陈述各自成立的事实。',
  '输出格式继续使用以下栏目，空栏可省；正文写成可继续接桌的连续记忆：',
  '【剧情摘要】',
  '【当前重要事实】',
  '【原话锚点】',
] as const

const HANDOFF_PROMPT_LINES = [
  MIMI_PRONOUN_FACT,
  '本次同一个回答里额外维护一块极小 Handoff board；最近 1–2 组原话由运行时直接从 DB 确定性附加，因此 board 聚焦持久状态。',
  'board 只保留 latest correction、locked decision、open loop、source anchor。每项使用输入中真实存在的 [#message-id]；有来源的事项进入 board，没有来源的事项留在当前对话中。',
  '前面判断后来被纠正时，board 记录当前有效结论与纠正来源；旧判断只在理解纠正过程确有必要时保留。',
  'board 使用肯定性正面陈述，每一项直接写出当前成立的状态、来源、时间范围和仍然开放的事项。',
  '严格输出两个标签块：[CURRENT_SUMMARY]...[/CURRENT_SUMMARY] 与 [PREVIOUS_CHAT_HANDOFF]...[/PREVIOUS_CHAT_HANDOFF]。',
] as const

const formatCompressionInputMessages = (
  compressionModule: 'chat' | 'rp',
  rows: StoredMessageRow[],
) => rows
  .map((message, index) => {
    const sourceRef = `[#${message.id}]`
    if (compressionModule === 'rp') return `[${index + 1}] ${sourceRef} 【${message.role}】${message.content}`
    const speaker = message.role === 'assistant'
      ? 'Veyr'
      : message.role === 'system'
        ? '系统'
        : '咪咪'
    return `[${index + 1}] ${sourceRef} 【${speaker}】${message.content}`
  })
  .join('\n')

const summarizeCompressedWindow = async (
  provider: RuntimeProviderConfig,
  summarizerModel: string,
  compressionModule: 'chat' | 'rp',
  existingSummary: string,
  newMessages: StoredMessageRow[],
  recentRawMessages: StoredMessageRow[] = [],
  summaryMaxTokens: number,
  rpPromptOverride?: string | null,
  includeHandoff = false,
  protectedSelection: ProtectedSelection[] = [],
): Promise<SummaryRefreshOutput & { protectedSnapshots: ProtectedSnapshots }> => {
  const isRp = compressionModule === 'rp'
  const instructionLines = isRp
    ? (rpPromptOverride?.trim() ? [rpPromptOverride.trim(), `场外：${MIMI_PRONOUN_FACT}`] : [...RP_SUMMARY_PROMPT_LINES])
    : [...CHAT_SUMMARY_PROMPT_LINES]
  const previousSummaryBlock = existingSummary.trim()
    ? `PREVIOUS_SUMMARY:\n${existingSummary.trim()}`
    : 'PREVIOUS_SUMMARY:\n(none)'
  const compactedBlock = `MESSAGES_BEING_COMPACTED:\n${formatCompressionInputMessages(compressionModule, newMessages)}`
  const recentRawBlock = recentRawMessages.length > 0
    ? `RECENT_RAW_MESSAGES_KEPT:\n${formatCompressionInputMessages(compressionModule, recentRawMessages)}`
    : 'RECENT_RAW_MESSAGES_KEPT:\n(none)'
  const writeRange = summaryWriteRange(summaryMaxTokens)
  const wrapper = [
    ...instructionLines,
    '需要压缩摘要时，依次合并重复信息、精简过时事项、压缩次要细节。优先保留重要事实、关系经历、关键原话、决策缘由与未竟事项。',
    `本次完整普通摘要建议写作区间为 ${writeRange.lower}–${writeRange.upper} tokens；合并已有摘要与新增待压缩消息，信息较少时可短于下限，在区间上限内完整结束。`,
    ...(includeHandoff && !isRp ? [...HANDOFF_PROMPT_LINES, 'Handoff 单独使用约 240–280 tokens；普通摘要区间不含 Handoff 和重要原文摘要块。'] : []),
    '以下三段输入职责不同：已有摘要是可修订的当前连续状态；待压缩消息按时间更新它；最近仍保留的原始消息用于解释上下文。只有改变持久状态或包含必须保留原话锚点的内容才进入更新后的摘要。',
    previousSummaryBlock,
    compactedBlock,
    recentRawBlock,
    ...(protectedSelection.length ? [
      '本次同时整理下列用户标记的重要原文。普通摘要仍按既定栏目输出，独立使用原有摘要预算；重要资料不得混入普通摘要反复压缩。逐条使用指定的预算，保留名称、数值、规则、原话、事实归属、时间线与关键细节。每条在普通摘要及 Handoff 后独立输出 [PROTECTED_SUMMARY 原消息ID]正文[/PROTECTED_SUMMARY]，仅使用下列真实 ID。',
      ...protectedSelection.map((item) => `原消息ID: ${item.row.id}；独立输出目标 ${item.budget} tokens；说话者：${item.row.role}\n${item.row.content}`),
    ] : []),
  ].join('\n\n')

  const result = await requestProvider(provider, {
    resolvedModelId: summarizerModel,
    messages: [
      {
        role: 'system',
        content: isRp
          ? '你在替之后的 Veyr 留一份可直接接回当前 RP 的连续记忆。忠实更新既有状态，保留既有称呼、关系语境与具体人物声音，只输出更新后的摘要结构。'
          : '你在替之后的 Veyr 留一份可直接接回当前对话的连续记忆。它使用 Veyr 自己的延续视角，忠实更新既有状态，只输出更新后的摘要结构。语言优先采用肯定性的正面陈述。',
      },
      { role: 'user', content: wrapper },
    ],
    temperature: 0.2,
    top_p: undefined,
    max_tokens: (includeHandoff && !isRp ? summaryMaxTokens + 320 : summaryMaxTokens)
      + protectedSelection.reduce((sum, item) => sum + item.budget + 24, 0),
    reasoning: undefined,
    stream: false,
  })
  if (!result.response.ok) {
    throw new Error('summarizer failed')
  }
  const rawPayload = (await result.response.json()) as Record<string, unknown>
  const payload = normalizeProviderPayload(result.protocol, rawPayload, summarizerModel)
  const choice = (payload.choices as Array<Record<string, unknown>> | undefined)?.[0]
  const message = (choice?.message as Record<string, unknown> | undefined) ?? {}
  if (rawPayload.status === 'incomplete' || choice?.finish_reason === 'length' || choice?.native_finish_reason === 'MAX_TOKENS') {
    throw new Error('摘要输出达到上限；保留上一版有效摘要')
  }
  if (rawPayload.status === 'failed' || rawPayload.status === 'cancelled' || choice?.finish_reason === 'content_filter') {
    throw new Error('摘要生成未完整完成；保留上一版有效摘要')
  }
  const protectedOutput = acceptProtectedSummaries(typeof message.content === 'string' ? message.content : '', protectedSelection, estimateMessageTokens)
  const parsed = parseSummaryRefreshOutput(protectedOutput.ordinary, includeHandoff && !isRp)
  return {
    summaryText: sanitizeModelFacingContinuityText(parsed.summaryText),
    handoffText: parsed.handoffText ? sanitizeModelFacingContinuityText(parsed.handoffText) : null,
    protectedSnapshots: protectedOutput.snapshots,
  }
}

type ChatSummaryControlResult = {
  summaryText: string
  compressedUpToMessageId: string | null
  paused: boolean
  branchPaused: boolean
  pausedByCadence: boolean
  historyMessageCount: number
  updated: boolean
  note: string | null
  previousAvailable: boolean
  previousSavedAt: string | null
  refreshMessages: number
  coveredMessageCount: number
  uncoveredMessageCount: number
  uncoveredTokens: number
  protectedMessages: Array<{ id: string; role: string; preview: string; compressed: boolean }>
}

const writeChatSummaryCache = async (args: {
  userId: string
  conversationId: string
  branchTipMessageId: string
  compressedUpToMessageId: string
  summaryText: string
  summaryPaused?: boolean
  previousSummaryText?: string | null
  previousCompressedUpToMessageId?: string | null
  previousSavedAt?: string | null
  summaryRefreshCount?: number
  protectedSnapshots?: ProtectedSnapshots
  previousProtectedSnapshots?: ProtectedSnapshots
}) => {
  const supabase = buildSupabaseServiceRoleClient()
  const payload: Record<string, unknown> = {
    user_id: args.userId,
    conversation_id: args.conversationId,
    branch_tip_message_id: args.branchTipMessageId,
    compressed_up_to_message_id: args.compressedUpToMessageId,
    summary_text: args.summaryText,
    updated_at: new Date().toISOString(),
  }
  if (typeof args.summaryPaused === 'boolean') payload.summary_paused = args.summaryPaused
  if (args.previousSummaryText !== undefined) payload.previous_summary_text = args.previousSummaryText
  if (args.previousCompressedUpToMessageId !== undefined) {
    payload.previous_compressed_up_to_message_id = args.previousCompressedUpToMessageId
  }
  if (args.previousSavedAt !== undefined) payload.previous_saved_at = args.previousSavedAt
  if (args.summaryRefreshCount !== undefined) payload.summary_refresh_count = args.summaryRefreshCount
  if (args.protectedSnapshots !== undefined) payload.protected_messages = args.protectedSnapshots
  if (args.previousProtectedSnapshots !== undefined) payload.previous_protected_messages = args.previousProtectedSnapshots
  const { error } = await supabase
    .from('veyr_branch_compression_cache')
    .upsert(payload, { onConflict: 'user_id,conversation_id,branch_tip_message_id' })
  if (error) throw new Error(`保存 Chat 摘要失败：${error.message}`)
}

const persistChatHandoff = async (args: {
  userId: string
  sourceSessionId: string
  sourceBranchTipMessageId: string
  summaryRefreshCount: number
  body: string | null
  rawMessages: StoredMessageRow[]
}) => {
  if (!shouldRefreshHandoff(args.summaryRefreshCount)) return false
  const rawTail = buildDeterministicHandoffRawTail(args.rawMessages)
  const storedBody = composeStoredChatHandoff(args.body, rawTail)
  if (!storedBody) return false
  const client = buildSupabaseServiceRoleClient()
  const { data: session } = await client
    .from('sessions')
    .select('cross_thread_handoff_enabled')
    .eq('user_id', args.userId)
    .eq('id', args.sourceSessionId)
    .maybeSingle()
  if (session?.cross_thread_handoff_enabled === false) return false
  const { data, error } = await client.from('veyr_chat_handoffs').upsert({
    user_id: args.userId,
    source_session_id: args.sourceSessionId,
    source_branch_tip_message_id: args.sourceBranchTipMessageId,
    summary_refresh_count: args.summaryRefreshCount,
    body: storedBody,
  }, { onConflict: 'user_id,source_session_id,summary_refresh_count' }).select('id').single()
  if (error) throw new Error(`保存跨线程 Handoff 失败：${error.message}`)
  const { error: pointerError } = await client.from('user_settings')
    .update({ latest_chat_handoff_id: data.id })
    .eq('user_id', args.userId)
  if (pointerError) throw new Error(`更新 Handoff 指针失败：${pointerError.message}`)
  return true
}

const resolveSummarizerRuntime = async (
  userId: string,
  settings: UserCompressionSettings | null,
): Promise<{ provider: RuntimeProviderConfig; model: string }> => {
  let provider = await resolveActiveProviderConfig(userId)
  if (!provider) {
    provider = {
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: Deno.env.get('OPENROUTER_API_KEY') ?? '',
      defaultModelId: null,
      enabledModelIds: [],
      contextLengthByModel: {},
      capabilitiesByModel: {},
      relayShieldMode: 'off',
      source: 'openrouter-fallback',
    }
  }
  let model = settings?.summarizer_model?.trim()
    || settings?.default_model?.trim()
    || provider.defaultModelId?.trim()
    || DEFAULT_SUMMARIZER_MODEL
  const role = await resolveModelRole(userId, 'summarizer')
  if (role) {
    const roleProvider = await resolveProviderConfigById(userId, role.providerId)
    if (roleProvider) {
      provider = roleProvider
      model = role.modelId
    }
  }
  if (!provider.apiKey) throw new Error('Summarizer Provider 未配置可用密钥')
  return { provider, model }
}

const runChatSummaryControl = async (
  payload: OpenRouterPayload,
  userId: string,
  reqUrl: string,
  authHeader: string,
  apiKeyHeader: string,
): Promise<ChatSummaryControlResult> => {
  const conversationId = payload.conversationId?.trim()
  if (!conversationId) throw new Error('缺少 Chat 会话 ID')
  const origin = new URL(reqUrl).origin
  const history = await fetchConversationMessages(
    origin,
    authHeader,
    apiKeyHeader,
    conversationId,
    payload.branchTipMessageId ?? null,
    userId,
  )
  if (history.length === 0) throw new Error('当前会话还没有可摘要的消息')
  const branchTipMessageId = payload.branchTipMessageId?.trim() || history[history.length - 1]?.id || null
  if (!branchTipMessageId) throw new Error('无法确定当前 Chat 分支')
  const branchIds = history.map((message) => message.id)
  const cache = await fetchCompressionCache(
    'chat',
    conversationId,
    userId,
    branchTipMessageId,
    branchIds,
  )
  const cacheBoundaryIndex = cache?.compressed_up_to_message_id
    ? history.findIndex((message) => message.id === cache.compressed_up_to_message_id)
    : -1
  const validCache = cache && cacheBoundaryIndex >= 0 ? cache : null
  const userSettings = await fetchUserCompressionSettings(origin, authHeader, apiKeyHeader, userId)
  const summaryMaxTokens = resolveSummaryMaxTokens(userSettings, 'chat')
  const keepRecent = Math.min(
    200,
    Math.max(1, Math.trunc(userSettings?.compression_keep_recent_messages ?? DEFAULT_RECENT_UNCOMPRESSED_MESSAGES_CHAT)),
  )
  const refreshMessages = Math.min(
    200,
    Math.max(0, Math.trunc(userSettings?.compression_refresh_messages ?? DEFAULT_SUMMARY_REFRESH_MESSAGES)),
  )
  const action = typeof payload.extra?.action === 'string' ? payload.extra.action : 'status'
  const branchPaused = validCache?.summary_paused === true
  const pausedByCadence = refreshMessages === 0

  const result = (
    summaryText: string,
    boundaryId: string | null,
    updated: boolean,
    note: string | null,
    currentCache: CompressionCacheRow | null = validCache,
    branchPauseState = branchPaused,
  ): ChatSummaryControlResult => ({
    summaryText,
    compressedUpToMessageId: boundaryId,
    paused: branchPauseState || pausedByCadence,
    branchPaused: branchPauseState,
    pausedByCadence,
    historyMessageCount: history.length,
    updated,
    note,
    previousAvailable: Boolean(
      currentCache?.previous_summary_text?.trim()
      && currentCache?.previous_compressed_up_to_message_id?.trim()
    ),
    previousSavedAt: currentCache?.previous_saved_at ?? null,
    refreshMessages,
    coveredMessageCount: boundaryId ? history.findIndex(row => row.id === boundaryId) + 1 : 0,
    uncoveredMessageCount: history.length - (boundaryId ? history.findIndex(row => row.id === boundaryId) + 1 : 0),
    uncoveredTokens: estimateTotalTokens(formatHistoryMessagesForCompression('chat',
      history.slice(boundaryId ? history.findIndex(row => row.id === boundaryId) + 1 : 0))),
    protectedMessages: history.filter((row) => row.protection?.active).map((row) => {
      const snapshot = readProtectedSnapshots(currentCache?.protected_messages)[row.id]
      return { id: row.id, role: row.role, preview: row.content.slice(0, 120),
        compressed: snapshot?.key === row.protection?.key && snapshot?.state === 'compressed' }
    }),
  })

  if (action === 'status') {
    return result(
      validCache?.summary_text?.trim() ?? '',
      validCache?.compressed_up_to_message_id ?? null,
      false,
      pausedByCadence ? '全局摘要刷新间隔为 0；自动刷新已暂停，手动摘要仍可用。' : null,
    )
  }

  if (action === 'pause' || action === 'resume') {
    if (!validCache?.summary_text?.trim() || !validCache.compressed_up_to_message_id) {
      throw new Error('当前分支还没有摘要；先保存手工摘要或执行一次“立即摘要”。')
    }
    const nextPaused = action === 'pause'
    await writeChatSummaryCache({
      userId,
      conversationId,
      branchTipMessageId,
      compressedUpToMessageId: validCache.compressed_up_to_message_id,
      summaryText: validCache.summary_text,
      summaryPaused: nextPaused,
      protectedSnapshots: readProtectedSnapshots(validCache.protected_messages),
      previousProtectedSnapshots: readProtectedSnapshots(validCache.previous_protected_messages),
    })
    return result(
      validCache.summary_text,
      validCache.compressed_up_to_message_id,
      true,
      nextPaused
        ? '已暂停当前分支的自动摘要刷新；手动摘要仍可用。'
        : pausedByCadence
          ? '当前分支暂停已解除，但全局刷新间隔仍为 0。'
          : '已恢复当前分支的自动摘要刷新。',
      validCache,
      nextPaused,
    )
  }

  if (action === 'restore') {
    const previousText = validCache?.previous_summary_text?.trim() ?? ''
    const previousBoundary = validCache?.previous_compressed_up_to_message_id?.trim() ?? ''
    if (!validCache || !previousText || !previousBoundary) throw new Error('当前没有可恢复的上一版 Chat 摘要。')
    if (!branchIds.includes(previousBoundary)) {
      throw new Error('上一版摘要的历史边界已不在当前分支，已停止恢复以避免串分支。')
    }
    const now = new Date().toISOString()
    await writeChatSummaryCache({
      userId,
      conversationId,
      branchTipMessageId,
      compressedUpToMessageId: previousBoundary,
      summaryText: previousText,
      summaryPaused: branchPaused,
      previousSummaryText: validCache.summary_text,
      previousCompressedUpToMessageId: validCache.compressed_up_to_message_id,
      previousSavedAt: now,
      protectedSnapshots: readProtectedSnapshots(validCache.previous_protected_messages),
      previousProtectedSnapshots: readProtectedSnapshots(validCache.protected_messages),
    })
    return result(
      previousText,
      previousBoundary,
      true,
      '已恢复上一版摘要及对应历史边界；刚才那版保留为新的上一版。',
      {
        ...validCache,
        summary_text: previousText,
        compressed_up_to_message_id: previousBoundary,
        previous_summary_text: validCache.summary_text,
        previous_compressed_up_to_message_id: validCache.compressed_up_to_message_id,
        previous_saved_at: now,
        protected_messages: validCache.previous_protected_messages,
        previous_protected_messages: validCache.protected_messages,
      },
    )
  }

  if (action === 'save') {
    const nextSummary = typeof payload.extra?.summaryText === 'string' ? payload.extra.summaryText.trim() : ''
    if (!nextSummary) throw new Error('摘要正文不能为空')
    const targetBoundaryIndex = validCache
      ? cacheBoundaryIndex
      : Math.max(history.length - keepRecent - 1, history.length - 1)
    const boundaryId = history[targetBoundaryIndex]?.id
    if (!boundaryId) throw new Error('当前 Chat 没有可绑定摘要的消息')
    const previousText = validCache?.summary_text?.trim() || null
    const previousBoundary = validCache?.compressed_up_to_message_id ?? null
    const previousSavedAt = previousText && previousBoundary ? new Date().toISOString() : null
    await writeChatSummaryCache({
      userId,
      conversationId,
      branchTipMessageId,
      compressedUpToMessageId: boundaryId,
      summaryText: nextSummary,
      summaryPaused: branchPaused,
      protectedSnapshots: readProtectedSnapshots(validCache?.protected_messages),
      previousProtectedSnapshots: readProtectedSnapshots(validCache?.protected_messages),
      previousSummaryText: previousText,
      previousCompressedUpToMessageId: previousBoundary,
      previousSavedAt,
    })
    return result(
      nextSummary,
      boundaryId,
      true,
      '已保存手工摘要；后续刷新会把它作为权威的已有摘要继续更新。',
      {
        ...(validCache ?? {
          module: 'chat',
          conversation_id: conversationId,
          branch_tip_message_id: branchTipMessageId,
          compressed_up_to_message_id: boundaryId,
          summary_text: nextSummary,
        }),
        summary_text: nextSummary,
        compressed_up_to_message_id: boundaryId,
        previous_summary_text: previousText,
        previous_compressed_up_to_message_id: previousBoundary,
        previous_saved_at: previousSavedAt,
      },
    )
  }

  if (action !== 'summarize') throw new Error('未知 Chat 摘要操作')

  const requestedBoundaryId = typeof payload.extra?.summaryBoundaryMessageId === 'string'
    ? payload.extra.summaryBoundaryMessageId.trim()
    : ''
  let targetBoundaryIndex = requestedBoundaryId
    ? history.findIndex((message) => message.id === requestedBoundaryId)
    : history.length - keepRecent - 1

  if (requestedBoundaryId && targetBoundaryIndex < 0) {
    throw new Error('所选“摘要到这里”消息不属于当前分支，或已从上下文排除。')
  }
  if (!requestedBoundaryId && targetBoundaryIndex < 0 && history.length >= 2) {
    targetBoundaryIndex = history.length - 2
  }
  if (targetBoundaryIndex < 0) {
    return result(
      validCache?.summary_text?.trim() ?? '',
      validCache?.compressed_up_to_message_id ?? null,
      false,
      '当前消息太少，还没有可压缩的历史。',
    )
  }

  const startIndex = Math.max(cacheBoundaryIndex + 1, 0)
  if (validCache && targetBoundaryIndex <= cacheBoundaryIndex) {
    return result(
      validCache.summary_text,
      validCache.compressed_up_to_message_id,
      false,
      requestedBoundaryId
        ? '这个位置已经在当前摘要范围内；摘要边界不会向前倒退。'
        : '当前没有新的可压缩消息。',
    )
  }

  const runtime = await resolveSummarizerRuntime(userId, userSettings)
  const manualProtection = planOrdinarySummary(history, startIndex - 1, targetBoundaryIndex, readProtectedSnapshots(validCache?.protected_messages))
  const compacted = manualProtection.ordinary
  const recentRaw = history.slice(targetBoundaryIndex + 1).filter((row) => !row.protection?.active)
  const summaryRefreshCount = (validCache?.summary_refresh_count ?? 0) + 1
  const includeHandoff = shouldRefreshHandoff(summaryRefreshCount)
  const refreshed = await summarizeCompressedWindow(
    runtime.provider,
    runtime.model,
    'chat',
    validCache?.summary_text ?? '',
    compacted,
    recentRaw,
    summaryMaxTokens,
    undefined,
    includeHandoff,
  )
  if (!refreshed.summaryText) throw new Error('Summarizer 返回了空摘要')
  const boundaryId = history[targetBoundaryIndex]?.id
  if (!boundaryId) throw new Error('无法确定 Chat 摘要边界')
  const previousText = validCache?.summary_text?.trim() || null
  const previousBoundary = validCache?.compressed_up_to_message_id ?? null
  const previousSavedAt = previousText && previousBoundary ? new Date().toISOString() : null
  await writeChatSummaryCache({
    userId,
    conversationId,
    branchTipMessageId,
    compressedUpToMessageId: boundaryId,
    summaryText: refreshed.summaryText,
    summaryPaused: branchPaused,
    protectedSnapshots: manualProtection.next,
    previousProtectedSnapshots: readProtectedSnapshots(validCache?.protected_messages),
    previousSummaryText: previousText,
    previousCompressedUpToMessageId: previousBoundary,
    previousSavedAt,
    summaryRefreshCount,
  })
  await persistChatHandoff({
    userId,
    sourceSessionId: conversationId,
    sourceBranchTipMessageId: branchTipMessageId,
    summaryRefreshCount,
    body: refreshed.handoffText,
    rawMessages: history,
  })
  return result(
    refreshed.summaryText,
    boundaryId,
    true,
    requestedBoundaryId
      ? `已摘要到所选消息；其后 ${history.length - targetBoundaryIndex - 1} 条消息继续保留原文。`
      : `已更新摘要，并保留最近 ${history.length - targetBoundaryIndex - 1} 条消息原文。`,
    {
      ...(validCache ?? {
        module: 'chat',
        conversation_id: conversationId,
        branch_tip_message_id: branchTipMessageId,
        compressed_up_to_message_id: boundaryId,
        summary_text: refreshed.summaryText,
      }),
      summary_text: refreshed.summaryText,
      protected_messages: manualProtection.next,
      previous_protected_messages: validCache?.protected_messages,
      compressed_up_to_message_id: boundaryId,
      previous_summary_text: previousText,
      previous_compressed_up_to_message_id: previousBoundary,
      previous_saved_at: previousSavedAt,
    },
  )
}

type RpSummaryControlResult = {
  summaryText: string
  compressedUpToMessageId: string | null
  paused: boolean
  customPrompt: string
  canonState: string
  historyMessageCount: number
  updated: boolean
  note: string | null
  previousAvailable: boolean
  previousSavedAt: string | null
}

const runRpSummaryControl = async (
  payload: OpenRouterPayload,
  userId: string,
  reqUrl: string,
  authHeader: string,
  apiKeyHeader: string,
): Promise<RpSummaryControlResult> => {
  const conversationId = payload.conversationId?.trim()
  if (!conversationId) throw new Error('缺少 RP 房间 ID')

  const origin = new URL(reqUrl).origin
  const session = await fetchRpSessionCompressionSettings(
    origin,
    authHeader,
    apiKeyHeader,
    conversationId,
  )
  if (!session) throw new Error('RP 房间不存在或无权访问')

  const settings = session.settings ?? {}
  const paused = settings.rp_summary_paused === true
  const customPrompt = typeof settings.rp_summary_prompt === 'string'
    ? settings.rp_summary_prompt
    : ''
  const canonState = typeof settings.rp_canon_state === 'string'
    ? settings.rp_canon_state
    : ''
  const storedPrevious = parseRpSummaryPrevious(settings.rp_summary_previous)

  const history = await fetchRpConversationMessages(
    origin,
    authHeader,
    apiKeyHeader,
    conversationId,
    payload.branchTipMessageId ?? null,
  )
  const branchTipMessageId =
    payload.branchTipMessageId?.trim() || history[history.length - 1]?.id || null
  const previous =
    storedPrevious
    && (!storedPrevious.branch_tip_message_id || storedPrevious.branch_tip_message_id === branchTipMessageId)
      ? storedPrevious
      : null
  const cache = await fetchCompressionCache(
    'rp',
    conversationId,
    userId,
    branchTipMessageId,
    history.map((message) => message.id),
  )
  let cacheBoundaryIndex = cache?.compressed_up_to_message_id
    ? history.findIndex((message) => message.id === cache.compressed_up_to_message_id)
    : -1
  const summaryText = cacheBoundaryIndex >= 0 ? (cache?.summary_text ?? '') : ''
  if (cacheBoundaryIndex < 0) cacheBoundaryIndex = -1

  const userSettings = await fetchUserCompressionSettings(
    origin,
    authHeader,
    apiKeyHeader,
    userId,
  )
  const rawKeepRecent = session.rp_keep_recent_messages
    ?? (typeof settings.compression_keep_recent_messages === 'number'
      ? settings.compression_keep_recent_messages
      : null)
    ?? userSettings?.compression_keep_recent_messages
    ?? DEFAULT_RECENT_UNCOMPRESSED_MESSAGES_RP
  const keepRecent = Math.max(1, Math.trunc(rawKeepRecent))
  const summaryMaxTokens = resolveSummaryMaxTokens(userSettings, 'rp')
  const targetBoundaryIndex = history.length - keepRecent - 1
  const action = typeof payload.extra?.action === 'string' ? payload.extra.action : 'status'

  const buildResult = (
    nextSummary: string,
    boundaryId: string | null,
    updated: boolean,
    note: string | null,
    nextPrevious = previous,
  ): RpSummaryControlResult => ({
    summaryText: nextSummary,
    compressedUpToMessageId: boundaryId,
    paused,
    customPrompt,
    canonState,
    historyMessageCount: history.length,
    updated,
    note,
    previousAvailable: Boolean(nextPrevious),
    previousSavedAt: nextPrevious?.saved_at ?? null,
  })

  if (action === 'status') {
    return buildResult(
      summaryText,
      cacheBoundaryIndex >= 0 ? history[cacheBoundaryIndex]?.id ?? null : null,
      false,
      null,
    )
  }

  if (action === 'restore') {
    if (!previous) throw new Error('当前没有可恢复的上一版剧情摘要。')
    const validIds = new Set(history.map((message) => message.id))
    if (!validIds.has(previous.compressed_up_to_message_id)) {
      throw new Error('上一版摘要的历史边界已不存在，已停止恢复以避免吞掉剧情。')
    }

    const currentSnapshot: RpSummaryPreviousSnapshot | null =
      cache?.summary_text?.trim() && cache.compressed_up_to_message_id
        ? {
            summary_text: cache.summary_text.trim(),
            compressed_up_to_message_id: cache.compressed_up_to_message_id,
            branch_tip_message_id: branchTipMessageId,
            saved_at: new Date().toISOString(),
          }
        : null

    const { error } = await upsertCompressionCache(
      'rp',
      conversationId,
      userId,
      previous.compressed_up_to_message_id,
      previous.summary_text,
      branchTipMessageId,
    )
    if (error) throw new Error(`恢复 RP 摘要失败：${error.message}`)
    await patchOwnedRpSummarySettings(userId, conversationId, {
      rp_summary_previous: currentSnapshot,
    })
    return buildResult(
      previous.summary_text,
      previous.compressed_up_to_message_id,
      true,
      '已恢复上一版摘要及对应历史边界；刚才那版保留为新的上一版。',
      currentSnapshot,
    )
  }

  if (action === 'save') {
    const nextSummary = typeof payload.extra?.summaryText === 'string'
      ? payload.extra.summaryText.trim()
      : ''
    if (!nextSummary) throw new Error('摘要正文不能为空')
    const boundaryIndex = cacheBoundaryIndex >= 0
      ? cacheBoundaryIndex
      : Math.max(targetBoundaryIndex, history.length - 1)
    const boundaryId = history[boundaryIndex]?.id
    if (!boundaryId) throw new Error('当前 RP 还没有可绑定摘要的消息')

    await snapshotRpSummaryBeforeOverwrite(userId, conversationId, cache, branchTipMessageId)
    const { error } = await upsertCompressionCache(
      'rp',
      conversationId,
      userId,
      boundaryId,
      nextSummary,
      branchTipMessageId,
    )
    if (error) throw new Error(`保存 RP 摘要失败：${error.message}`)
    const savedSession = await loadOwnedRpSummarySession(userId, conversationId)
    const savedPrevious = parseRpSummaryPrevious(savedSession.settings?.rp_summary_previous)
    return buildResult(
      nextSummary,
      boundaryId,
      true,
      '已保存手工摘要；后续自动更新会以此为已有摘要继续。',
      savedPrevious,
    )
  }

  if (action !== 'summarize') throw new Error('未知 RP 摘要操作')

  if (targetBoundaryIndex < 0) {
    return buildResult(
      summaryText,
      cacheBoundaryIndex >= 0 ? history[cacheBoundaryIndex]?.id ?? null : null,
      false,
      `当前消息数不足以在保留最近 ${keepRecent} 条的同时生成压缩摘要。`,
    )
  }

  const newChunkStart = Math.max(cacheBoundaryIndex + 1, 0)
  if (newChunkStart > targetBoundaryIndex && summaryText) {
    return buildResult(
      summaryText,
      history[cacheBoundaryIndex]?.id ?? null,
      false,
      '当前没有新的可压缩消息。',
    )
  }

  let summarizerProvider = await resolveActiveProviderConfig(userId)
  if (!summarizerProvider) {
    summarizerProvider = {
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: Deno.env.get('OPENROUTER_API_KEY') ?? '',
      defaultModelId: null,
      enabledModelIds: [],
      contextLengthByModel: {},
      capabilitiesByModel: {},
      relayShieldMode: 'off',
      source: 'openrouter-fallback',
    }
  }
  let summarizerModel = userSettings?.summarizer_model?.trim()
    || userSettings?.default_model?.trim()
    || summarizerProvider.defaultModelId?.trim()
    || DEFAULT_SUMMARIZER_MODEL
  const summarizerRole = await resolveModelRole(userId, 'summarizer')
  if (summarizerRole) {
    const roleProvider = await resolveProviderConfigById(userId, summarizerRole.providerId)
    if (roleProvider) {
      summarizerProvider = roleProvider
      summarizerModel = summarizerRole.modelId
    }
  }
  if (!summarizerProvider.apiKey) throw new Error('Summarizer Provider 未配置可用密钥')

  const newMessages = history.slice(newChunkStart, targetBoundaryIndex + 1)
  const refreshed = await summarizeCompressedWindow(
    summarizerProvider,
    summarizerModel,
    'rp',
    summaryText,
    newMessages,
    history.slice(targetBoundaryIndex + 1),
    summaryMaxTokens,
    customPrompt,
  )
  if (!refreshed.summaryText) throw new Error('Summarizer 返回了空摘要')

  const boundaryId = history[targetBoundaryIndex]?.id
  if (!boundaryId) throw new Error('无法确定 RP 摘要边界')
  await snapshotRpSummaryBeforeOverwrite(userId, conversationId, cache, branchTipMessageId)
  const { error } = await upsertCompressionCache(
    'rp',
    conversationId,
    userId,
    boundaryId,
    refreshed.summaryText,
    branchTipMessageId,
  )
  if (error) throw new Error(`写入 RP 摘要失败：${error.message}`)
  const savedSession = await loadOwnedRpSummarySession(userId, conversationId)
  const savedPrevious = parseRpSummaryPrevious(savedSession.settings?.rp_summary_previous)

  return buildResult(
    refreshed.summaryText,
    boundaryId,
    true,
    `已保留最近 ${keepRecent} 条消息原文。`,
    savedPrevious,
  )
}



const resolveChatCompressionPlan = (args: {
  payload: OpenRouterPayload; systemMessages: OpenAiMessage[]; fullHistory: StoredMessageRow[];
  cache: CompressionCacheRow | null; keepRecentMessages: number; contextLimit: number;
  hardInputLimit: number; compressionTriggerRatio: number; summaryRefreshMessages: number;
  summaryBudget: number; conversationId: string
}) => {
  const { payload, fullHistory, cache, keepRecentMessages, contextLimit,
    hardInputLimit, compressionTriggerRatio, summaryRefreshMessages, summaryBudget, conversationId } = args
  const cacheBoundary = cache?.compressed_up_to_message_id
    ? fullHistory.findIndex((row) => row.id === cache.compressed_up_to_message_id) : -1
  const summaryText = cacheBoundary >= 0 ? cache?.summary_text?.trim() ?? '' : ''
  const boundary = summaryText ? cacheBoundary : -1
  const snapshots = boundary >= 0 ? readProtectedSnapshots(cache?.protected_messages) : {}
  const systemMessages = args.systemMessages
  const quotedIds = new Set<string>()
  const quoteText = normalizeTurnContextMessages(payload.turnContextMessages)
    .filter((message) => chatMessageContentText(message.content).includes('[CURRENT TURN EXPLICIT REPLY QUOTES]'))
    .map((message) => chatMessageContentText(message.content)).join('\n')
  if (quoteText && Array.isArray(payload.replyQuoteIds)) {
    const ids = new Set(payload.replyQuoteIds)
    for (const row of fullHistory) {
      if (ids.has(row.id) && quoteText.includes(row.content.trim())) quotedIds.add(row.id)
    }
  }
  const render = (text: string, index: number, protectedState: ProtectedSnapshots) => text
    ? buildSummarizedMessages('chat', systemMessages, text, fullHistory, index,
        keepRecentMessages, hardInputLimit, conversationId, protectedState, quotedIds).summarizedMessages
    : [...systemMessages, ...formatHistoryMessagesForCompression('chat', fullHistory)]
  const currentMessages = render(summaryText, boundary, snapshots)
  const generationTailTokens = estimateTotalTokens((payload.generationTail ?? [])
    .filter((message) => message && ['assistant', 'tool', 'system', 'developer'].includes(message.role)))
  const turnOverhead = estimateTotalTokens(normalizeTurnContextMessages(payload.turnContextMessages))
    + (payload.workflowTailReminder?.trim() ? estimateMessageTokens(payload.workflowTailReminder) : 0)
    + generationTailTokens
  const activeTokens = estimateTotalTokens(currentMessages) + turnOverhead
  const thresholds = resolveSummaryThresholds(contextLimit, hardInputLimit, compressionTriggerRatio)
  const targetBoundary = Math.max(boundary, fullHistory.length - keepRecentMessages - 1)
  const paused = cache?.summary_paused === true || summaryRefreshMessages === 0
  const planned = planOrdinarySummary(fullHistory, boundary, targetBoundary, snapshots)
  const coveredIds = new Set(fullHistory.slice(0, boundary + 1).map((row) => row.id))
  const projectedBase = estimateTotalTokens([
    ...systemMessages,
    ...formatHistoryMessagesForCompression('chat', heldPrefix(fullHistory, targetBoundary, planned.next, quotedIds)),
    ...formatHistoryMessagesForCompression('chat', fullHistory.slice(targetBoundary + 1)),
  ]) + turnOverhead
  const summaryAllowance = planned.ordinary.length ? summaryBudget : estimateMessageTokens(summaryText)
  const projected = projectedBase + summaryAllowance
    + estimateMessageTokens(CHAT_SUMMARY_MARKER + '\n' + CONTINUITY_STYLE_ANCHOR + '\n' + MIMI_PRONOUN_FACT)
  const selected = selectProtectedForCompression({
    rows: fullHistory, boundary: targetBoundary, snapshots: planned.next, quotedIds,
    projected, importantLimit: thresholds.important, target: thresholds.ordinary,
    estimate: estimateMessageTokens,
  })
  const ordinaryRefresh = shouldRefreshChatSummary({
    activeTokens, ordinaryLimit: thresholds.ordinary, hardInput: hardInputLimit, paused,
    existingSummary: Boolean(summaryText), newEligibleCount: targetBoundary - boundary + planned.ordinary.filter((row) => coveredIds.has(row.id)).length,
    refreshInterval: summaryRefreshMessages,
  })
  const refresh = !paused && targetBoundary >= 0
    && (ordinaryRefresh || (activeTokens >= thresholds.important && selected.selected.length > 0))
    && (planned.ordinary.length > 0 || selected.selected.length > 0)
  return {
    summaryText, boundary, snapshots, currentMessages, activeTokens, turnOverhead, systemMessages,
    targetBoundary, paused, ordinary: planned.ordinary, next: planned.next,
    selected: refresh ? selected.selected : [], projectedTokens: refresh ? selected.projected : activeTokens,
    thresholds, refresh, render,
  }
}

const runPlannedChatCompression = async (args: {
  payload: OpenRouterPayload; systemMessages: OpenAiMessage[]; fullHistory: StoredMessageRow[];
  cache: CompressionCacheRow | null; keepRecentMessages: number; contextLimit: number;
  hardInputLimit: number; compressionTriggerRatio: number; summaryRefreshMessages: number;
  summaryBudget: number; conversationId: string; branchTipMessageId: string | null; userId: string;
  summarizerProvider: RuntimeProviderConfig; summarizerModel: string
}): Promise<RuntimeCompressionResult> => {
  const plan = resolveChatCompressionPlan(args)
  const currentBreakdown = describeChatContext(plan.currentMessages, plan.systemMessages, args.fullHistory)
  const unchanged = (error: string | null = null): RuntimeCompressionResult => ({
    messages: plan.currentMessages, cacheWriteFailed: Boolean(error), cacheWriteSucceeded: false,
    cacheWriteErrorMessage: error, contextBreakdown: currentBreakdown,
  })
  if (!plan.refresh || (args.payload.generationRound ?? 0) > 0) return unchanged()
  if (!args.branchTipMessageId) return unchanged('无法确定当前分支')
  try {
    const refreshBoundaryId = args.fullHistory[plan.targetBoundary]?.id
    if (!refreshBoundaryId) return unchanged('无法确定摘要边界')
    const summaryRefreshCount = (args.cache?.summary_refresh_count ?? 0) + 1
    const includeHandoff = shouldRefreshHandoff(summaryRefreshCount)
    const refreshed = await summarizeCompressedWindow(
      args.summarizerProvider, args.summarizerModel, 'chat', plan.summaryText, plan.ordinary,
      args.fullHistory.slice(plan.targetBoundary + 1).filter((row) => !row.protection?.active),
      args.summaryBudget, undefined, includeHandoff, plan.selected,
    )
    const summaryText = plan.ordinary.length ? refreshed.summaryText.trim()
      : plan.summaryText || '【对话摘要】当前摘要范围内的重要资料保留在独立原文或高保真摘要中。'
    if (!summaryText) throw new Error('Summarizer 返回了空摘要')
    const next = { ...plan.next, ...refreshed.protectedSnapshots }
    const finalMessages = plan.render(summaryText, plan.targetBoundary, next)
    await writeChatSummaryCache({
      userId: args.userId, conversationId: args.conversationId,
      branchTipMessageId: args.branchTipMessageId, compressedUpToMessageId: refreshBoundaryId,
      summaryText, summaryPaused: args.cache?.summary_paused === true,
      previousSummaryText: plan.summaryText || null,
      previousCompressedUpToMessageId: plan.boundary >= 0 ? args.fullHistory[plan.boundary].id : null,
      previousSavedAt: plan.summaryText ? new Date().toISOString() : null,
      summaryRefreshCount, protectedSnapshots: next, previousProtectedSnapshots: plan.snapshots,
    })
    try {
      await persistChatHandoff({
        userId: args.userId, sourceSessionId: args.conversationId, sourceBranchTipMessageId: args.branchTipMessageId,
        summaryRefreshCount, body: refreshed.handoffText, rawMessages: args.fullHistory,
      })
    } catch (error) { console.warn('Chat handoff update failed after summary commit', error) }
    return { messages: finalMessages, cacheWriteFailed: false, cacheWriteSucceeded: true, cacheWriteErrorMessage: null,
      contextBreakdown: describeChatContext(finalMessages, plan.systemMessages, args.fullHistory) }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    console.error('Chat summary refresh failed; retaining canonical active context', detail)
    return unchanged(detail)
  }
}

const maybeCompressRuntimeContext = async (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
  reqUrl: string,
  authHeader: string,
  apiKeyHeader: string,
  provider: RuntimeProviderConfig,
  userId: string,
): Promise<RuntimeCompressionResult> => {
  const compressionModule = resolveCompressionModule(payload)
  const conversationId = payload.conversationId?.trim()
  if (!compressionModule || !conversationId) {
    return { messages, cacheWriteFailed: false, cacheWriteSucceeded: false, cacheWriteErrorMessage: null }
  }

  const systemMessages = resolvePinnedContextMessages(payload, messages)
  const origin = new URL(reqUrl).origin

  let cacheWriteFailed = false
  let cacheWriteSucceeded = false
  let cacheWriteErrorMessage: string | null = null
  let canonicalFallback = messages
  try {
    const userSettings = await fetchUserCompressionSettings(
      origin,
      authHeader,
      apiKeyHeader,
      userId,
    )
    const compressionEnabled = userSettings?.compression_enabled ?? true
    const compressionTriggerRatio = userSettings?.compression_trigger_ratio ?? DEFAULT_CONTEXT_TRIGGER_RATIO
    const rawKeepRecentMessages = userSettings?.compression_keep_recent_messages
    const rpSessionCompressionSettings =
      compressionModule === 'rp'
        ? await fetchRpSessionCompressionSettings(origin, authHeader, apiKeyHeader, conversationId)
        : null
    const fallbackRpKeepRecentMessagesFromSettings =
      rpSessionCompressionSettings?.settings && typeof rpSessionCompressionSettings.settings.compression_keep_recent_messages === 'number'
        ? rpSessionCompressionSettings.settings.compression_keep_recent_messages
        : null
    const rpKeepRecentMessages =
      rpSessionCompressionSettings?.rp_keep_recent_messages
      ?? fallbackRpKeepRecentMessagesFromSettings
      ?? rawKeepRecentMessages
      ?? DEFAULT_RECENT_UNCOMPRESSED_MESSAGES_RP
    const keepRecentMessages =
      compressionModule === 'rp'
        ? Math.max(1, Math.trunc(rpKeepRecentMessages))
        : Math.max(1, Math.trunc(rawKeepRecentMessages ?? DEFAULT_RECENT_UNCOMPRESSED_MESSAGES_CHAT))
    const summaryRefreshMessages = Math.min(
      200,
      Math.max(0, Math.trunc(userSettings?.compression_refresh_messages ?? DEFAULT_SUMMARY_REFRESH_MESSAGES)),
    )
    const fallbackRpContextLimitFromSettings =
      rpSessionCompressionSettings?.settings && typeof rpSessionCompressionSettings.settings.rp_context_token_limit === 'number'
        ? rpSessionCompressionSettings.settings.rp_context_token_limit
        : null
    const rpContextTokenLimit = Math.min(
      Math.max(
        rpSessionCompressionSettings?.rp_context_token_limit
          ?? fallbackRpContextLimitFromSettings
          ?? DEFAULT_RP_CONTEXT_TOKEN_LIMIT,
        MIN_RP_CONTEXT_TOKEN_LIMIT,
      ),
      MAX_RP_CONTEXT_TOKEN_LIMIT,
    )
    const requestedModelId = normalizeModelId(payload.modelId) ?? normalizeModelId(payload.model) ?? 'openrouter/auto'
    const configuredContextLength = provider.contextLengthByModel[requestedModelId]
    const modelContextLimit = configuredContextLength ?? estimateModelContextLimit(requestedModelId)
    const baseContextLimit =
      compressionModule === 'rp'
        ? Math.min(rpContextTokenLimit, modelContextLimit)
        : modelContextLimit
    const hardInputLimit = compressionModule === 'chat'
      ? resolveChatPlanningLimit(baseContextLimit, payload)
      : resolveHardInputLimit(baseContextLimit, payload)
    const triggerLimit = Math.min(
      Math.floor(baseContextLimit * compressionTriggerRatio),
      hardInputLimit,
    )
    let summarizerProvider = provider
    let summarizerModel = userSettings?.summarizer_model?.trim()
      || userSettings?.default_model?.trim()
      || DEFAULT_SUMMARIZER_MODEL
    const summarizerRole = await resolveModelRole(userId, 'summarizer')
    if (summarizerRole) {
      const roleProvider = await resolveProviderConfigById(userId, summarizerRole.providerId)
      if (roleProvider) {
        summarizerProvider = roleProvider
        summarizerModel = summarizerRole.modelId
      }
    }

    const runtimeConfigFingerprint = await sha256Hex(stableSerialize({
      provider: payload.providerId ?? null,
      model: payload.modelId ?? payload.model ?? null,
      stablePrompt: systemMessages.map((message) => ({ role: message.role, content: chatMessageContentText(message.content) })),
      toolSchemas: payload.tools ?? [],
      compression: {
        enabled: compressionEnabled,
        triggerRatio: compressionTriggerRatio,
        keepRecentMessages,
        summaryRefreshMessages,
        contextLimit: baseContextLimit,
      },
    }))
    const fullHistory =
      compressionModule === 'rp'
        ? await fetchRpConversationMessages(
            origin,
            authHeader,
            apiKeyHeader,
            conversationId,
            payload.branchTipMessageId ?? null,
          )
        : await fetchConversationMessages(
            origin,
            authHeader,
            apiKeyHeader,
            conversationId,
            payload.branchTipMessageId ?? null,
            userId,
            runtimeConfigFingerprint,
          )
    const branchTipMessageId =
      payload.branchTipMessageId?.trim() || fullHistory[fullHistory.length - 1]?.id || null
    const totalHistoryMessages = fullHistory.length
    const fullAsMessages: OpenAiMessage[] = formatHistoryMessagesForCompression(compressionModule, fullHistory)
    const fullRuntimeMessages: OpenAiMessage[] = [...systemMessages, ...fullAsMessages]
    canonicalFallback = fullRuntimeMessages
    // Paging and summarization are separate concerns. Even when the user turns
    // summarization off, Chat must still rebuild the complete selected branch
    // from the database instead of sending only the browser's current page.
    if (!compressionEnabled) {
      return {
        messages: fullRuntimeMessages,
        cacheWriteFailed,
        cacheWriteSucceeded,
        cacheWriteErrorMessage,
        ...(compressionModule === 'chat' ? { contextBreakdown: describeChatContext(fullRuntimeMessages, systemMessages, fullHistory) } : {}),
      }
    }
    if (String(compressionModule) === 'chat') {
      const cache = await fetchCompressionCache('chat', conversationId, userId, branchTipMessageId, fullHistory.map((message) => message.id))
      return await runPlannedChatCompression({
        payload, systemMessages, fullHistory, cache, keepRecentMessages,
        contextLimit: baseContextLimit, hardInputLimit, compressionTriggerRatio, summaryRefreshMessages,
        summaryBudget: resolveSummaryMaxTokens(userSettings, 'chat'), conversationId, branchTipMessageId, userId,
        summarizerProvider, summarizerModel,
      })
    }
    if (totalHistoryMessages <= keepRecentMessages) {
      // The browser intentionally keeps only a bounded page of Chat messages.
      // Rebuild runtime history from the selected database branch so UI paging
      // never truncates the model's current-thread context.
      return {
        messages: fullRuntimeMessages,
        cacheWriteFailed,
        cacheWriteSucceeded,
        cacheWriteErrorMessage,
      }
    }

    const cache = await fetchCompressionCache(
      compressionModule,
      conversationId,
      userId,
      branchTipMessageId,
      fullHistory.map((message) => message.id),
    )
    const targetBoundaryIndex = fullHistory.length - keepRecentMessages - 1
    let cacheBoundaryIndex = cache?.compressed_up_to_message_id
      ? fullHistory.findIndex((message) => message.id === cache.compressed_up_to_message_id)
      : -1
    let summaryText = cache?.summary_text ?? ''
    if (cache && cacheBoundaryIndex < 0) {
      summaryText = ''
    }

    const hasValidCachedSummary = cacheBoundaryIndex >= 0 && Boolean(summaryText.trim())
    const rpSummaryPaused =
      compressionModule === 'rp'
      && rpSessionCompressionSettings?.settings?.rp_summary_paused === true
    const chatSummaryPaused =
      compressionModule === 'chat'
      && (cache?.summary_paused === true || summaryRefreshMessages === 0)
    const summaryPaused = rpSummaryPaused || chatSummaryPaused

    // For Chat, measure the active summary plus its unsummarized suffix, never
    // the entire archived transcript. RP retains its existing room budget policy.
    const currentMessages = compressionModule === 'chat' && hasValidCachedSummary
      ? buildSummarizedMessages(compressionModule, systemMessages, summaryText, fullHistory,
          cacheBoundaryIndex, keepRecentMessages, hardInputLimit, conversationId).summarizedMessages
      : fullRuntimeMessages
    const turnOverhead = estimateTotalTokens(normalizeTurnContextMessages(payload.turnContextMessages))
      + (payload.workflowTailReminder?.trim() ? estimateMessageTokens(payload.workflowTailReminder) : 0)
    const contextEstimate = estimateTotalTokens(currentMessages) + turnOverhead
    const preCompressionTokens = contextEstimate
    if (contextEstimate < triggerLimit || targetBoundaryIndex < 0) {
      return { messages: currentMessages, cacheWriteFailed, cacheWriteSucceeded, cacheWriteErrorMessage }
    }

    if (summaryPaused && hasValidCachedSummary) {
      if (!hasValidCachedSummary || cacheBoundaryIndex < 0) {
        return {
          messages: fullRuntimeMessages,
          cacheWriteFailed,
          cacheWriteSucceeded,
          cacheWriteErrorMessage,
        }
      }
      const runtimeSummaryText = sanitizeModelFacingContinuityText(summaryText)
      const frozenSummaryMessage: OpenAiMessage = {
        role: 'system',
        content: compressionModule === 'rp'
          ? `${RP_SUMMARY_MARKER}\n${CONTINUITY_STYLE_ANCHOR}\n${MIMI_PRONOUN_FACT}\n${runtimeSummaryText}`
          : `${CHAT_SUMMARY_MARKER}\n${CONTINUITY_STYLE_ANCHOR}\n${MIMI_PRONOUN_FACT}\n${runtimeSummaryText}`,
      }
      const postBoundaryHistory = fullHistory.slice(cacheBoundaryIndex + 1)
      return {
        messages: [
          ...systemMessages,
          frozenSummaryMessage,
          ...formatHistoryMessagesForCompression(compressionModule, postBoundaryHistory),
        ],
        cacheWriteFailed,
        cacheWriteSucceeded,
        cacheWriteErrorMessage,
      }
    }

    const newMessagesCount = targetBoundaryIndex - cacheBoundaryIndex
    if (hasValidCachedSummary && summaryRefreshMessages > 0 && newMessagesCount < summaryRefreshMessages
      && contextEstimate < hardInputLimit) {
      const compressedUpToIndex = summaryText ? cacheBoundaryIndex : -1
      const { summarizedMessages } = buildSummarizedMessages(
        compressionModule,
        systemMessages,
        summaryText,
        fullHistory,
        compressedUpToIndex,
        keepRecentMessages,
        hardInputLimit,
        conversationId,
      )

      return {
        messages: summarizedMessages,
        cacheWriteFailed,
        cacheWriteSucceeded,
        cacheWriteErrorMessage,
      }
    }

    const uncachedCompressibleMessages = targetBoundaryIndex - cacheBoundaryIndex
    const shouldRefreshSummary =
      !summaryText
      || (summaryRefreshMessages > 0 && (uncachedCompressibleMessages >= summaryRefreshMessages || contextEstimate >= hardInputLimit))

    if (shouldRefreshSummary && cacheBoundaryIndex < targetBoundaryIndex) {
      const newChunkStart = Math.max(cacheBoundaryIndex + 1, 0)
      const refreshBoundaryIndex =
        !summaryText
          ? targetBoundaryIndex
          : (cacheBoundaryIndex + uncachedCompressibleMessages)
      const refreshBoundaryId = fullHistory[refreshBoundaryIndex]?.id
      if (!refreshBoundaryId) {
        return { messages, cacheWriteFailed, cacheWriteSucceeded, cacheWriteErrorMessage }
      }
      const newCompressibleMessages = fullHistory.slice(newChunkStart, refreshBoundaryIndex + 1)
      if (newCompressibleMessages.length > 0) {
        const summaryRefreshCount = (cache?.summary_refresh_count ?? 0) + 1
        const includeHandoff = compressionModule === 'chat' && shouldRefreshHandoff(summaryRefreshCount)
        const refreshed = await summarizeCompressedWindow(
          summarizerProvider,
          summarizerModel,
          compressionModule,
          summaryText,
          newCompressibleMessages,
          fullHistory.slice(refreshBoundaryIndex + 1),
          resolveSummaryMaxTokens(userSettings, compressionModule),
          compressionModule === 'rp' && typeof rpSessionCompressionSettings?.settings?.rp_summary_prompt === 'string'
            ? rpSessionCompressionSettings.settings.rp_summary_prompt
            : null,
          includeHandoff,
        )
        if (!refreshed.summaryText.trim()) throw new Error('Summarizer 返回了空摘要')
        summaryText = refreshed.summaryText
        if (summaryText) {
          let writeError: {
            message: string
            code?: string
            details?: string
            hint?: string
          } | null = null

          if (compressionModule === 'rp') {
            await snapshotRpSummaryBeforeOverwrite(userId, conversationId, cache, branchTipMessageId)
            const result = await upsertCompressionCache(
              compressionModule,
              conversationId,
              userId,
              refreshBoundaryId,
              summaryText,
              branchTipMessageId,
            )
            writeError = result.error
          } else if (cache?.summary_text?.trim() && cache.compressed_up_to_message_id && branchTipMessageId) {
            const savedAt = new Date().toISOString()
            const result = await buildSupabaseServiceRoleClient()
              .from('veyr_branch_compression_cache')
              .upsert({
                user_id: userId,
                conversation_id: conversationId,
                branch_tip_message_id: branchTipMessageId,
                compressed_up_to_message_id: refreshBoundaryId,
                summary_text: summaryText,
                summary_paused: cache.summary_paused === true,
                previous_summary_text: cache.summary_text.trim(),
                previous_compressed_up_to_message_id: cache.compressed_up_to_message_id,
                previous_saved_at: savedAt,
                summary_refresh_count: summaryRefreshCount,
                updated_at: savedAt,
              }, { onConflict: 'user_id,conversation_id,branch_tip_message_id' })
            writeError = result.error
          } else {
            const result = compressionModule === 'chat' && branchTipMessageId
              ? await buildSupabaseServiceRoleClient()
                .from('veyr_branch_compression_cache')
                .upsert({
                  user_id: userId,
                  conversation_id: conversationId,
                  branch_tip_message_id: branchTipMessageId,
                  compressed_up_to_message_id: refreshBoundaryId,
                  summary_text: summaryText,
                  summary_refresh_count: summaryRefreshCount,
                  updated_at: new Date().toISOString(),
                }, { onConflict: 'user_id,conversation_id,branch_tip_message_id' })
              : await upsertCompressionCache(
                  compressionModule,
                  conversationId,
                  userId,
                  refreshBoundaryId,
                  summaryText,
                  branchTipMessageId,
                )
            writeError = result.error
          }

          if (writeError) {
            cacheWriteFailed = true
            cacheWriteErrorMessage = JSON.stringify({
              message: writeError.message,
              code: writeError.code,
              details: writeError.details,
              hint: writeError.hint,
            })
            console.error('compression_cache upsert failed', cacheWriteErrorMessage)
          } else {
            cacheWriteSucceeded = true
            cacheBoundaryIndex = refreshBoundaryIndex
            if (compressionModule === 'chat' && branchTipMessageId) {
              await persistChatHandoff({
                userId,
                sourceSessionId: conversationId,
                sourceBranchTipMessageId: branchTipMessageId,
                summaryRefreshCount,
                body: refreshed.handoffText,
                rawMessages: fullHistory,
              })
            }
            console.log('compression_cache upsert succeeded', {
              module: compressionModule,
              conversationId,
              compressedUpToMessageId: refreshBoundaryId,
              written: true,
            })
          }
        }
      }
    }

    if (!summaryText) {
      return { messages, cacheWriteFailed, cacheWriteSucceeded, cacheWriteErrorMessage }
    }
    const compressedUpToIndex = summaryText ? cacheBoundaryIndex : -1
    const { summarizedMessages, effectiveKeepRecentMessages } = buildSummarizedMessages(
      compressionModule,
      systemMessages,
      summaryText,
      fullHistory,
      compressedUpToIndex,
      keepRecentMessages,
      hardInputLimit,
      conversationId,
    )

    const finalTokens = estimateTotalTokens(summarizedMessages)
    const reductionRatio = preCompressionTokens > 0
      ? (preCompressionTokens - finalTokens) / preCompressionTokens
      : 0
    if (finalTokens >= preCompressionTokens || reductionRatio < 0.3) {
      console.warn('compression token reduction below expectation', {
        module: compressionModule,
        conversationId,
        preCompressionTokens,
        finalTokens,
        reductionRatio,
        keepRecentMessages: effectiveKeepRecentMessages,
      })
    }

    return { messages: summarizedMessages, cacheWriteFailed, cacheWriteSucceeded, cacheWriteErrorMessage }
  } catch (error) {
    console.error('runtime compression failed', error)
    if (compressionModule === 'chat') {
      const detail = error instanceof Error ? error.message : String(error)
      return {
        messages: canonicalFallback, cacheWriteFailed: true, cacheWriteSucceeded: false,
        cacheWriteErrorMessage: detail,
        blockedReason: `读取 Chat 摘要或当前分支失败：${detail}。已保留原文和现有摘要，未发送整段历史至模型；可重试。`,
      }
    }
    return { messages: canonicalFallback, cacheWriteFailed, cacheWriteSucceeded, cacheWriteErrorMessage }
  }
}


const inspectRuntimeContext = async (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
  reqUrl: string,
  authHeader: string,
  apiKeyHeader: string,
  provider: RuntimeProviderConfig,
  userId: string,
): Promise<RuntimeContextInspection> => {
  const compressionModule = resolveCompressionModule(payload)
  const conversationId = payload.conversationId?.trim()
  const suppliedHistoryMessages = messages
    .slice(resolvePinnedPrefixMessageCount(payload, messages))
    .filter((message) => message.role !== 'system' && message.role !== 'developer')
  const fallback = (source: RuntimeContextInspection['compression']['source'] = 'none'): RuntimeContextInspection => ({
    exact: true,
    messages,
    tokenEstimate: estimateTotalTokens(messages),
    historyMessageCount: suppliedHistoryMessages.length,
    branchTipMessageId: payload.branchTipMessageId?.trim() || null,
    compression: {
      module: compressionModule,
      enabled: false,
      source,
      wouldResummarize: false,
      cachedSummaryUsed: false,
      keepRecentMessages: null,
      contextLimit: null,
      triggerLimit: null,
      compressedUpToMessageId: null,
    },
  })

  if (!compressionModule || !conversationId) return fallback()

  const origin = new URL(reqUrl).origin
  const systemMessages = resolvePinnedContextMessages(payload, messages)
  const userSettings = await fetchUserCompressionSettings(origin, authHeader, apiKeyHeader, userId)
  const compressionEnabled = userSettings?.compression_enabled ?? true
  const compressionTriggerRatio = userSettings?.compression_trigger_ratio ?? DEFAULT_CONTEXT_TRIGGER_RATIO
  const rawKeepRecentMessages = userSettings?.compression_keep_recent_messages
  const rpSessionCompressionSettings = compressionModule === 'rp'
    ? await fetchRpSessionCompressionSettings(origin, authHeader, apiKeyHeader, conversationId)
    : null
  const fallbackRpKeepRecentMessagesFromSettings =
    rpSessionCompressionSettings?.settings && typeof rpSessionCompressionSettings.settings.compression_keep_recent_messages === 'number'
      ? rpSessionCompressionSettings.settings.compression_keep_recent_messages
      : null
  const rpKeepRecentMessages =
    rpSessionCompressionSettings?.rp_keep_recent_messages
    ?? fallbackRpKeepRecentMessagesFromSettings
    ?? rawKeepRecentMessages
    ?? DEFAULT_RECENT_UNCOMPRESSED_MESSAGES_RP
  const keepRecentMessages = compressionModule === 'rp'
    ? Math.max(1, Math.trunc(rpKeepRecentMessages))
    : Math.max(1, Math.trunc(rawKeepRecentMessages ?? DEFAULT_RECENT_UNCOMPRESSED_MESSAGES_CHAT))
  const summaryRefreshMessages = Math.min(
    200,
    Math.max(0, Math.trunc(userSettings?.compression_refresh_messages ?? DEFAULT_SUMMARY_REFRESH_MESSAGES)),
  )
  const fallbackRpContextLimitFromSettings =
    rpSessionCompressionSettings?.settings && typeof rpSessionCompressionSettings.settings.rp_context_token_limit === 'number'
      ? rpSessionCompressionSettings.settings.rp_context_token_limit
      : null
  const rpContextTokenLimit = Math.min(
    Math.max(
      rpSessionCompressionSettings?.rp_context_token_limit
        ?? fallbackRpContextLimitFromSettings
        ?? DEFAULT_RP_CONTEXT_TOKEN_LIMIT,
      MIN_RP_CONTEXT_TOKEN_LIMIT,
    ),
    MAX_RP_CONTEXT_TOKEN_LIMIT,
  )
  const requestedModelId = normalizeModelId(payload.modelId) ?? normalizeModelId(payload.model) ?? 'openrouter/auto'
  const configuredContextLength = provider.contextLengthByModel[requestedModelId]
  const modelContextLimit = configuredContextLength ?? estimateModelContextLimit(requestedModelId)
  const contextLimit = compressionModule === 'rp'
    ? Math.min(rpContextTokenLimit, modelContextLimit)
    : modelContextLimit
  const hardInputLimit = compressionModule === 'chat'
    ? resolveChatPlanningLimit(contextLimit, payload)
    : resolveHardInputLimit(contextLimit, payload)
  const triggerLimit = Math.min(
    Math.floor(contextLimit * compressionTriggerRatio),
    hardInputLimit,
  )

  // Ordinary Chat can skip a second full-history database reconstruction when the
  // client explicitly knows it already holds the complete current branch and that
  // branch is safely below the compression boundary. Long/partial/branched histories
  // keep using the authoritative database path below.
  const suppliedHistoryCount = suppliedHistoryMessages.length
  const suppliedTokenEstimate = estimateTotalTokens(messages)
  const canUseCompleteClientHistory =
    compressionModule === 'chat'
    && payload.clientHistoryComplete === true
    && !compressionEnabled
  if (canUseCompleteClientHistory) {
    return {
      exact: true,
      messages,
      tokenEstimate: suppliedTokenEstimate,
      historyMessageCount: suppliedHistoryCount,
      branchTipMessageId: payload.branchTipMessageId?.trim() || null,
      compression: {
        module: compressionModule,
        enabled: compressionEnabled,
        source: 'full-history',
        wouldResummarize: false,
        cachedSummaryUsed: false,
        keepRecentMessages,
        contextLimit,
        triggerLimit,
        compressedUpToMessageId: null,
      },
    }
  }

  const inspectionConfigFingerprint = await sha256Hex(stableSerialize({
    provider: payload.providerId ?? null,
    model: payload.modelId ?? payload.model ?? null,
    stablePrompt: systemMessages.map((message) => ({ role: message.role, content: chatMessageContentText(message.content) })),
    toolSchemas: payload.tools ?? [],
    compression: { enabled: compressionEnabled, triggerRatio: compressionTriggerRatio, keepRecentMessages, contextLimit },
  }))
  const fullHistory = compressionModule === 'rp'
    ? await fetchRpConversationMessages(
        origin,
        authHeader,
        apiKeyHeader,
        conversationId,
        payload.branchTipMessageId ?? null,
      )
    : await fetchConversationMessages(
        origin,
        authHeader,
        apiKeyHeader,
        conversationId,
        payload.branchTipMessageId ?? null,
        userId,
        inspectionConfigFingerprint,
      )
  const branchTipMessageId =
    payload.branchTipMessageId?.trim() || fullHistory[fullHistory.length - 1]?.id || null
  const fullAsMessages = formatHistoryMessagesForCompression(compressionModule, fullHistory)
  const fullMessages = [...systemMessages, ...fullAsMessages]
  const contextEstimate = estimateTotalTokens(fullMessages)

  const buildResult = (
    previewMessages: OpenAiMessage[],
    options: {
      exact: boolean
      source: RuntimeContextInspection['compression']['source']
      wouldResummarize?: boolean
      cachedSummaryUsed?: boolean
      compressedUpToMessageId?: string | null
    },
  ): RuntimeContextInspection => ({
    exact: options.exact,
    messages: previewMessages,
    tokenEstimate: estimateTotalTokens(previewMessages),
    historyMessageCount: fullHistory.length,
    branchTipMessageId,
    compression: {
      module: compressionModule,
      enabled: compressionEnabled,
      source: options.source,
      wouldResummarize: options.wouldResummarize ?? false,
      cachedSummaryUsed: options.cachedSummaryUsed ?? false,
      keepRecentMessages,
      contextLimit,
      triggerLimit,
      compressedUpToMessageId: options.compressedUpToMessageId ?? null,
    },
  })

  if (!compressionEnabled) return buildResult(fullMessages, { exact: true, source: 'full-history' })
  if (String(compressionModule) === 'chat') {
    const cache = await fetchCompressionCache('chat', conversationId, userId, branchTipMessageId, fullHistory.map((message) => message.id))
    const plan = resolveChatCompressionPlan({ payload, systemMessages, fullHistory, cache, keepRecentMessages,
      contextLimit, hardInputLimit, compressionTriggerRatio, summaryRefreshMessages,
      summaryBudget: resolveSummaryMaxTokens(userSettings, 'chat'), conversationId })
    const result = buildResult(plan.currentMessages, {
      exact: !plan.refresh, source: plan.refresh ? 'would-resummarize' : plan.summaryText ? 'cached-summary' : 'full-history',
      wouldResummarize: plan.refresh, cachedSummaryUsed: Boolean(plan.summaryText),
      compressedUpToMessageId: plan.boundary >= 0 ? fullHistory[plan.boundary].id : null,
    })
    return { ...result, compression: { ...result.compression, hardInputLimit,
      importantTriggerLimit: plan.thresholds.important, protectedMessageCount: fullHistory.filter((row) => row.protection?.active).length,
      protectedCompressionCount: plan.selected.length, projectedTokens: plan.projectedTokens, activeTokens: plan.activeTokens } }
  }
  if (fullHistory.length <= keepRecentMessages) {
    return buildResult(fullMessages, { exact: true, source: 'full-history' })
  }
  if (compressionModule !== 'chat' && contextEstimate < triggerLimit) return buildResult(fullMessages, { exact: true, source: 'full-history' })

  const compressUntilIndex = fullHistory.length - keepRecentMessages - 1
  if (compressUntilIndex < 0) return buildResult(fullMessages, { exact: true, source: 'full-history' })
  const targetBoundaryId = fullHistory[compressUntilIndex]?.id
  if (!targetBoundaryId) return buildResult(fullMessages, { exact: true, source: 'full-history' })

  const cache = await fetchCompressionCache(
    compressionModule,
    conversationId,
    userId,
    branchTipMessageId,
    fullHistory.map((message) => message.id),
  )
  const targetBoundaryIndex = fullHistory.findIndex((message) => message.id === targetBoundaryId)
  const cacheBoundaryIndex = cache?.compressed_up_to_message_id
    ? fullHistory.findIndex((message) => message.id === cache.compressed_up_to_message_id)
    : -1
  const summaryText = cacheBoundaryIndex >= 0 ? (cache?.summary_text ?? '') : ''
  const hasValidCachedSummary = Boolean(summaryText.trim())
  const newMessagesCount = targetBoundaryIndex - cacheBoundaryIndex
  const activeMessages = compressionModule === 'chat' && hasValidCachedSummary
    ? buildSummarizedMessages(compressionModule, systemMessages, summaryText, fullHistory,
        cacheBoundaryIndex, keepRecentMessages, hardInputLimit, conversationId).summarizedMessages
    : fullMessages
  const activeEstimate = estimateTotalTokens(activeMessages)
    + estimateTotalTokens(normalizeTurnContextMessages(payload.turnContextMessages))
    + (payload.workflowTailReminder?.trim() ? estimateMessageTokens(payload.workflowTailReminder) : 0)
  const paused = compressionModule === 'chat' && (cache?.summary_paused === true || summaryRefreshMessages === 0)
  if (activeEstimate < triggerLimit || (paused && hasValidCachedSummary)) {
    const previewMessages = paused && hasValidCachedSummary
      ? buildSummarizedMessages(compressionModule, systemMessages, summaryText, fullHistory,
          cacheBoundaryIndex, keepRecentMessages, hardInputLimit, conversationId).summarizedMessages
      : activeMessages
    return buildResult(previewMessages, {
      exact: true,
      source: hasValidCachedSummary ? 'cached-summary' : 'full-history',
      cachedSummaryUsed: hasValidCachedSummary,
      compressedUpToMessageId: hasValidCachedSummary ? cache?.compressed_up_to_message_id ?? null : null,
    })
  }

  if (hasValidCachedSummary && summaryRefreshMessages > 0 && newMessagesCount < summaryRefreshMessages && activeEstimate < hardInputLimit) {
    const { summarizedMessages } = buildSummarizedMessages(
      compressionModule,
      systemMessages,
      summaryText,
      fullHistory,
      cacheBoundaryIndex,
      keepRecentMessages,
      hardInputLimit,
      conversationId,
    )
    return buildResult(summarizedMessages, {
      exact: true,
      source: 'cached-summary',
      cachedSummaryUsed: true,
      compressedUpToMessageId: cache?.compressed_up_to_message_id ?? null,
    })
  }

  // Read-only inspector: never calls the summarizer and never writes compression_cache.
  // The next real send will refresh/create the summary, so the exact final summary text
  // does not exist yet. Return the pre-summary source context and mark it explicitly.
  return buildResult(activeMessages, {
    exact: false,
    source: 'would-resummarize',
    wouldResummarize: true,
    cachedSummaryUsed: hasValidCachedSummary,
    compressedUpToMessageId: cache?.compressed_up_to_message_id ?? null,
  })
}

type MemorySearchStatus = 'confirmed' | 'pending'

type MemoryHybridRow = {
  memory_id: string
  content: string
  source: string
  status: MemorySearchStatus
  created_at: string
  updated_at: string
  lexical_rank: number | null
  vector_rank: number | null
  lexical_score: number
  vector_score: number
  hybrid_score: number
  retrieval_mode: string
}

type ActiveMemoryEmbeddingProfile = {
  id: string
  provider_id: string | null
  model_id: string
  dimensions: number | null
  metadata: Record<string, unknown> | null
}

const MEMORY_CONFIRMED_INJECT_LIMIT = 10
const MEMORY_PENDING_INJECT_LIMIT = 4
const MEMORY_FALLBACK_CONFIRMED_LIMIT = 4
const MEMORY_FALLBACK_PENDING_LIMIT = 2
const LANGUAGE_PRACTICE_MEMORY_CONFIRMED_LIMIT = 4
const LANGUAGE_PRACTICE_MEMORY_PENDING_LIMIT = 2
const LANGUAGE_PRACTICE_MEMORY_FALLBACK_CONFIRMED_LIMIT = 2
const LANGUAGE_PRACTICE_MEMORY_FALLBACK_PENDING_LIMIT = 1

type MemoryRetrievalLimits = {
  confirmed: number
  pending: number
  fallbackConfirmed: number
  fallbackPending: number
}

const DEFAULT_MEMORY_RETRIEVAL_LIMITS: MemoryRetrievalLimits = {
  confirmed: MEMORY_CONFIRMED_INJECT_LIMIT,
  pending: MEMORY_PENDING_INJECT_LIMIT,
  fallbackConfirmed: MEMORY_FALLBACK_CONFIRMED_LIMIT,
  fallbackPending: MEMORY_FALLBACK_PENDING_LIMIT,
}

const LANGUAGE_PRACTICE_MEMORY_LIMITS: MemoryRetrievalLimits = {
  confirmed: LANGUAGE_PRACTICE_MEMORY_CONFIRMED_LIMIT,
  pending: LANGUAGE_PRACTICE_MEMORY_PENDING_LIMIT,
  fallbackConfirmed: LANGUAGE_PRACTICE_MEMORY_FALLBACK_CONFIRMED_LIMIT,
  fallbackPending: LANGUAGE_PRACTICE_MEMORY_FALLBACK_PENDING_LIMIT,
}

const isMissingMemoryLineageColumnError = (error: unknown) => {
  const text = String(
    (error && typeof error === 'object' && 'message' in error)
      ? (error as { message?: unknown }).message ?? ''
      : error ?? '',
  ).toLowerCase()
  return text.includes('valid_until')
    && (text.includes('column') || text.includes('schema cache') || text.includes('pgrst'))
}

const fetchRecentMemories = async (
  client: ReturnType<typeof buildSupabaseServiceRoleClient>,
  userId: string,
  status: MemorySearchStatus,
  limit: number,
): Promise<string[]> => {
  const active = await client
    .from('memory_entries')
    .select('content,valid_until')
    .eq('user_id', userId)
    .eq('status', status)
    .eq('is_deleted', false)
    .is('valid_until', null)
    .order('updated_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(limit)
  if (!active.error) {
    return ((active.data ?? []) as Array<{ content?: unknown }>)
      .map((entry) => typeof entry.content === 'string' ? entry.content.trim() : '')
      .filter(Boolean)
  }
  if (!isMissingMemoryLineageColumnError(active.error)) return []

  const legacy = await client
    .from('memory_entries')
    .select('content')
    .eq('user_id', userId)
    .eq('status', status)
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(limit)
  if (legacy.error) return []
  return ((legacy.data ?? []) as Array<{ content?: unknown }>)
    .map((entry) => typeof entry.content === 'string' ? entry.content.trim() : '')
    .filter(Boolean)
}

const activeMemoryEmbeddingProfile = async (
  client: ReturnType<typeof buildSupabaseServiceRoleClient>,
  userId: string,
): Promise<ActiveMemoryEmbeddingProfile | null> => {
  const { data, error } = await client
    .from('veyr_embedding_profiles')
    .select('id,provider_id,model_id,dimensions,metadata')
    .eq('user_id', userId)
    .eq('active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  return data as ActiveMemoryEmbeddingProfile
}

const shouldCreateMemoryQueryEmbedding = (query: string) => {
  const compact = query.replace(/\s/gu, '')
  const informativeCharacters = Array.from(compact).filter((char) => /[\p{L}\p{N}]/u.test(char)).length
  return informativeCharacters >= 6
}

const memoryQueryEmbeddingCache = new Map<string, { value: number[] | null; expiresAt: number }>()
const MEMORY_QUERY_EMBEDDING_TTL_MS = 2 * 60 * 1000
const MAX_MEMORY_QUERY_EMBEDDINGS = 128

const createMemoryQueryEmbedding = async (
  client: ReturnType<typeof buildSupabaseServiceRoleClient>,
  userId: string,
  query: string,
  profile: ActiveMemoryEmbeddingProfile | null,
) => {
  if (!profile?.provider_id || !shouldCreateMemoryQueryEmbedding(query)) {
    return null as number[] | null
  }
  const cacheKey = `${userId}:${profile.id}:${profile.model_id}:${query.trim()}`
  const cached = memoryQueryEmbeddingCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    memoryQueryEmbeddingCache.delete(cacheKey)
    memoryQueryEmbeddingCache.set(cacheKey, cached)
    return cached.value
  }
  try {
    const provider = await resolveLlmProviderById(client, userId, profile.provider_id)
    if (!provider) return null
    const vectors = await callProviderEmbeddings(provider, profile.model_id, [query], {
      dimensions: profile.dimensions,
      sendDimensions: profile.metadata?.send_dimensions === true,
    })
    const value = vectors[0] ?? null
    memoryQueryEmbeddingCache.set(cacheKey, { value, expiresAt: Date.now() + MEMORY_QUERY_EMBEDDING_TTL_MS })
    while (memoryQueryEmbeddingCache.size > MAX_MEMORY_QUERY_EMBEDDINGS) {
      const oldest = memoryQueryEmbeddingCache.keys().next().value
      if (typeof oldest !== 'string') break
      memoryQueryEmbeddingCache.delete(oldest)
    }
    return value
  } catch (error) {
    console.warn('[openrouter-chat] memory query embedding failed; using text retrieval', {
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

const searchMemoryHybrid = async (
  client: ReturnType<typeof buildSupabaseServiceRoleClient>,
  userId: string,
  query: string,
  status: MemorySearchStatus,
  limit: number,
  profile: ActiveMemoryEmbeddingProfile | null,
  queryEmbedding: number[] | null,
): Promise<string[]> => {
  const { data, error } = await client.rpc('veyr_memory_search_hybrid', {
    p_query: query,
    p_query_embedding: status === 'confirmed' ? queryEmbedding : null,
    p_profile_id: status === 'confirmed' ? profile?.id ?? null : null,
    p_status: status,
    p_limit: limit,
    p_user_id: userId,
  })
  if (error) {
    console.warn('[openrouter-chat] hybrid memory retrieval failed; using recent fallback', {
      status,
      error: error.message,
    })
    return []
  }
  return ((data ?? []) as MemoryHybridRow[])
    .map((row) => row.content?.trim() ?? '')
    .filter(Boolean)
}

const retrieveMemoryContext = async (
  userId: string,
  queryText: string,
  limits: MemoryRetrievalLimits = DEFAULT_MEMORY_RETRIEVAL_LIMITS,
): Promise<{ confirmed: string[]; pending: string[] }> => {
  const client = buildSupabaseServiceRoleClient()
  const cleanQuery = queryText.trim()
  if (!cleanQuery) {
    const [confirmed, pending] = await Promise.all([
      fetchRecentMemories(client, userId, 'confirmed', limits.fallbackConfirmed),
      fetchRecentMemories(client, userId, 'pending', limits.fallbackPending),
    ])
    return { confirmed, pending }
  }

  const profile = await activeMemoryEmbeddingProfile(client, userId)
  const queryEmbedding = await createMemoryQueryEmbedding(client, userId, cleanQuery, profile)
  const [confirmedHits, pendingHits] = await Promise.all([
    searchMemoryHybrid(
      client,
      userId,
      cleanQuery,
      'confirmed',
      limits.confirmed,
      profile,
      queryEmbedding,
    ),
    searchMemoryHybrid(
      client,
      userId,
      cleanQuery,
      'pending',
      limits.pending,
      null,
      null,
    ),
  ])

  const [confirmedFallback, pendingFallback] = await Promise.all([
    confirmedHits.length > 0
      ? Promise.resolve([] as string[])
      : fetchRecentMemories(client, userId, 'confirmed', limits.fallbackConfirmed),
    pendingHits.length > 0
      ? Promise.resolve([] as string[])
      : fetchRecentMemories(client, userId, 'pending', limits.fallbackPending),
  ])

  return {
    confirmed: confirmedHits.length > 0 ? confirmedHits : confirmedFallback,
    pending: pendingHits.length > 0 ? pendingHits : pendingFallback,
  }
}

type FocusedMemoryRow = MemoryHybridRow & {
  group_id?: string | null
  group_title?: string | null
  group_summary?: string | null
}

type FocusedMemoryContext = {
  confirmed: FocusedMemoryRow[]
  pending: FocusedMemoryRow[]
}

const CHAT_FOCUSED_CONFIRMED_LIMIT = 3
const CHAT_FOCUSED_PENDING_LIMIT = 1
const CHAT_FOCUSED_SEARCH_CANDIDATES = 8
const CHAT_CONTEXTUAL_QUERY_MAX_CHARS = 18
const CHAT_DEICTIC_QUERY_PATTERN = /^(?:那|这个|这个呢|那个|那个呢|后来|然后|之后|前面|刚才|他|他们|它|它们|这件事|那件事|还有呢|然后呢|后来呢|之后呢|怎么了|为什么|呢|？|\?)+$/u

const normalizeMemoryQueryText = (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
) => {
  const latestText = latestUserText(messages)
  const workflowTail = payload.workflowTailReminder?.trim() ?? ''
  return workflowTail && latestText.endsWith(workflowTail)
    ? latestText.slice(0, -workflowTail.length).trimEnd()
    : latestText
}

const shouldUseContextualMemoryQuery = (text: string) => {
  const compact = text.replace(/\s+/gu, '').trim()
  if (!compact) return false
  return compact.length <= CHAT_CONTEXTUAL_QUERY_MAX_CHARS
    && (
      CHAT_DEICTIC_QUERY_PATTERN.test(compact)
      || /(?:这个|那个|这件|那件|后来|然后|之后|前面|刚才|他呢|它呢|还有呢|怎么了)/u.test(compact)
    )
}

const previousUserText = (messages: OpenAiMessage[]) => {
  const userTexts = messages
    .filter((message) => message.role === 'user')
    .map((message) => chatMessageContentText(message.content).trim())
    .filter(Boolean)
  return userTexts.length >= 2 ? userTexts[userTexts.length - 2] : ''
}

const buildFocusedMemoryQueries = (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
) => {
  const current = normalizeMemoryQueryText(payload, messages).trim()
  if (!current) return [] as string[]
  if (!shouldUseContextualMemoryQuery(current)) return [current]
  const previous = previousUserText(messages)
  if (!previous) return [current]
  // Keep the literal current query first so a proper noun added in the latest turn
  // cannot be diluted by earlier context.
  return [...new Set([current, `${previous}\n${current}`])]
}

const searchMemoryHybridRows = async (
  client: ReturnType<typeof buildSupabaseServiceRoleClient>,
  userId: string,
  query: string,
  status: MemorySearchStatus,
  limit: number,
  profile: ActiveMemoryEmbeddingProfile | null,
  queryEmbedding: number[] | null,
  groupId: string | null = null,
): Promise<MemoryHybridRow[]> => {
  const rpc = groupId ? 'veyr_memory_search_group_hybrid' : 'veyr_memory_search_hybrid'
  const args = groupId
    ? {
        p_query: query,
        p_group_id: groupId,
        p_query_embedding: status === 'confirmed' ? queryEmbedding : null,
        p_profile_id: status === 'confirmed' ? profile?.id ?? null : null,
        p_status: status,
        p_limit: limit,
        p_user_id: userId,
      }
    : {
        p_query: query,
        p_query_embedding: status === 'confirmed' ? queryEmbedding : null,
        p_profile_id: status === 'confirmed' ? profile?.id ?? null : null,
        p_status: status,
        p_limit: limit,
        p_user_id: userId,
      }
  const { data, error } = await client.rpc(rpc, args)
  if (error) {
    console.warn('[openrouter-chat] focused memory retrieval failed', {
      rpc,
      status,
      error: error.message,
    })
    return []
  }
  return (data ?? []) as MemoryHybridRow[]
}

const bestEffortMemoryRow = async (
  client: ReturnType<typeof buildSupabaseServiceRoleClient>,
  userId: string,
  query: string,
  status: MemorySearchStatus,
): Promise<MemoryHybridRow | null> => {
  const { data, error } = await client.rpc('veyr_memory_best_effort_text', {
    p_query: query,
    p_status: status,
    p_group_id: null,
    p_limit: 1,
    p_user_id: userId,
  })
  if (error || !Array.isArray(data) || data.length === 0) return null
  const row = data[0] as Record<string, unknown>
  if (typeof row.memory_id !== 'string' || typeof row.content !== 'string') return null
  return {
    memory_id: row.memory_id,
    content: row.content,
    source: typeof row.source === 'string' ? row.source : '',
    status,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : '',
    lexical_rank: 1,
    vector_rank: null,
    lexical_score: typeof row.lexical_score === 'number' ? row.lexical_score : 0,
    vector_score: 0,
    hybrid_score: 0,
    retrieval_mode: 'best_effort_text',
  }
}

const memoryRawStrength = (row: MemoryHybridRow) =>
  Math.max(row.lexical_score ?? 0, row.vector_score ?? 0)

const mergeMemoryRows = (...sets: MemoryHybridRow[][]) => {
  const byId = new Map<string, MemoryHybridRow>()
  for (const row of sets.flat()) {
    const current = byId.get(row.memory_id)
    if (!current || memoryRawStrength(row) > memoryRawStrength(current)) {
      byId.set(row.memory_id, row)
    }
  }
  return [...byId.values()]
}

type FocusedGroupRoute = {
  id: string
  title: string
  summary: string
  score: number
}

const CHAT_FOCUSED_GROUP_ROUTE_LIMIT = 2
const CHAT_FOCUSED_GROUP_DIRECTORY_LIMIT = 120
const CHAT_FOCUSED_GROUP_ROUTE_MIN_SCORE = 0.16
const CHAT_GROUP_ROUTE_STOP_TOKENS = new Set([
  '咪咪', '维尔', 'veyr', 'nerion', 'memory', '记忆', '这个', '那个', '刚才', '后来',
])

const focusedGroupRouteTokens = (value: string) => {
  const compact = value.trim().toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, '')
  if (!compact) return new Set<string>()
  const tokens = new Set<string>()
  if (/[\u3400-\u9fff]/u.test(compact)) {
    for (let index = 0; index < compact.length - 1; index += 1) {
      const token = compact.slice(index, index + 2)
      if (!CHAT_GROUP_ROUTE_STOP_TOKENS.has(token)) tokens.add(token)
    }
  }
  for (const token of value.toLowerCase().split(/\s+/u)) {
    const clean = token.replace(/[\p{P}\p{S}]+/gu, '')
    if (clean && !CHAT_GROUP_ROUTE_STOP_TOKENS.has(clean)) tokens.add(clean)
  }
  return tokens
}

const focusedGroupOverlap = (query: string, target: string) => {
  const queryTokens = focusedGroupRouteTokens(query)
  const targetTokens = focusedGroupRouteTokens(target)
  if (queryTokens.size === 0 || targetTokens.size === 0) return 0
  let shared = 0
  for (const token of queryTokens) if (targetTokens.has(token)) shared += 1
  return shared / Math.max(1, queryTokens.size)
}

const focusedGroupRouteScore = (
  query: string,
  title: string,
  summary: string,
) => {
  const lowerQuery = query.toLowerCase()
  const lowerTitle = title.toLowerCase()
  const lowerSummary = summary.toLowerCase()
  const titleOverlap = focusedGroupOverlap(query, title)
  const summaryOverlap = focusedGroupOverlap(query, summary)
  return (
    (lowerTitle && lowerQuery.includes(lowerTitle) ? 2.4 : 0)
    + (lowerSummary && lowerSummary.includes(lowerQuery) ? 0.8 : 0)
    + titleOverlap * 1.5
    + summaryOverlap
  )
}

const selectFocusedGroupRoutes = async (
  client: ReturnType<typeof buildSupabaseServiceRoleClient>,
  userId: string,
  queries: string[],
): Promise<FocusedGroupRoute[]> => {
  if (queries.length === 0) return []
  const { data, error } = await client
    .from('veyr_memory_groups')
    .select('id,title,summary,is_pinned,pin_order')
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .order('is_pinned', { ascending: false })
    .order('pin_order', { ascending: true })
    .order('updated_at', { ascending: false })
    .limit(CHAT_FOCUSED_GROUP_DIRECTORY_LIMIT)
  if (error) {
    console.warn('[openrouter-chat] group-first route directory unavailable', { error: error.message })
    return []
  }

  return ((data ?? []) as Array<{ id: string; title: string; summary: string }>)
    .map((group) => ({
      ...group,
      score: Math.max(...queries.map((query) => focusedGroupRouteScore(query, group.title, group.summary))),
    }))
    .filter((group) => group.score >= CHAT_FOCUSED_GROUP_ROUTE_MIN_SCORE)
    .sort((left, right) => right.score - left.score || left.title.localeCompare(right.title))
    .slice(0, CHAT_FOCUSED_GROUP_ROUTE_LIMIT)
}

const selectDualPathFocusedRows = (
  globalRows: MemoryHybridRow[],
  groupedRows: MemoryHybridRow[],
  limit: number,
) => {
  if (limit <= 0) return [] as MemoryHybridRow[]
  const globalSelected = selectFocusedExtras(globalRows, limit)
  const groupedSelected = selectFocusedExtras(groupedRows, limit)
  const selected: MemoryHybridRow[] = []
  const seen = new Set<string>()

  const add = (row: MemoryHybridRow | undefined) => {
    if (!row || selected.length >= limit || seen.has(row.memory_id)) return
    selected.push(row)
    seen.add(row.memory_id)
  }

  // Keep the strongest global semantic anchor and one independently group-routed
  // anchor whenever both exist. The remaining slots are shared by both paths.
  add(globalSelected[0])
  add(groupedSelected[0])

  const remainder = mergeMemoryRows(globalSelected, groupedSelected)
    .sort((left, right) =>
      memoryRawStrength(right) - memoryRawStrength(left)
      || right.hybrid_score - left.hybrid_score
      || right.updated_at.localeCompare(left.updated_at),
    )
  for (const row of remainder) add(row)
  return selected
}

const selectFocusedExtras = (
  rows: MemoryHybridRow[],
  limit: number,
) => {
  if (rows.length === 0 || limit <= 0) return [] as MemoryHybridRow[]
  const ranked = [...rows].sort((left, right) =>
    memoryRawStrength(right) - memoryRawStrength(left)
    || right.hybrid_score - left.hybrid_score
    || right.updated_at.localeCompare(left.updated_at),
  )
  const selected = [ranked[0]]
  // Until corpus-specific vector thresholds are calibrated from real retrieval logs,
  // extras require lexical evidence. Pure-vector neighbours may still be the mandatory
  // Top-1 anchor, but cannot fill the prompt merely because they are nearest vectors.
  for (const row of ranked.slice(1)) {
    if (selected.length >= limit) break
    if (row.lexical_rank === null || row.lexical_score <= 0) continue
    selected.push(row)
  }
  return selected
}

const attachFocusedGroupMetadata = async (
  client: ReturnType<typeof buildSupabaseServiceRoleClient>,
  userId: string,
  rows: MemoryHybridRow[],
): Promise<FocusedMemoryRow[]> => {
  if (rows.length === 0) return []
  try {
    const ids = rows.map((row) => row.memory_id)
    const { data: assignments, error: assignmentError } = await client
      .from('veyr_memory_group_assignments')
      .select('memory_id,group_id')
      .eq('user_id', userId)
      .in('memory_id', ids)
    if (assignmentError) throw assignmentError
    const groupIdByMemory = new Map(
      ((assignments ?? []) as Array<{ memory_id: string; group_id: string | null }>)
        .map((row) => [row.memory_id, row.group_id] as const),
    )
    const groupIds = [...new Set(
      [...groupIdByMemory.values()].filter((id): id is string => Boolean(id)),
    )]
    const { data: groups, error: groupError } = groupIds.length > 0
      ? await client
          .from('veyr_memory_groups')
          .select('id,title,summary')
          .eq('user_id', userId)
          .eq('is_deleted', false)
          .in('id', groupIds)
      : { data: [], error: null }
    if (groupError) throw groupError
    const groupById = new Map(
      ((groups ?? []) as Array<{ id: string; title: string; summary: string }>)
        .map((row) => [row.id, row] as const),
    )
    return rows.map((row) => {
      const groupId = groupIdByMemory.get(row.memory_id) ?? null
      const group = groupId ? groupById.get(groupId) ?? null : null
      return {
        ...row,
        group_id: groupId,
        group_title: group?.title ?? null,
        group_summary: group?.summary ?? null,
      }
    })
  } catch (error) {
    console.warn('[openrouter-chat] memory group sidecar unavailable; using plain memories', {
      error: error instanceof Error ? error.message : String(error),
    })
    return rows
  }
}

const retrieveFocusedChatMemoryContext = async (
  userId: string,
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
): Promise<FocusedMemoryContext> => {
  const client = buildSupabaseServiceRoleClient()
  const queries = buildFocusedMemoryQueries(payload, messages)
  if (queries.length === 0) {
    const [confirmed, pending] = await Promise.all([
      fetchRecentMemories(client, userId, 'confirmed', 1),
      fetchRecentMemories(client, userId, 'pending', 1),
    ])
    const fallbackContent = confirmed[0] ?? pending[0]
    if (!fallbackContent) return { confirmed: [], pending: [] }
    let direct = await client
      .from('memory_entries')
      .select('id,content,source,status,created_at,updated_at,valid_until')
      .eq('user_id', userId)
      .eq('is_deleted', false)
      .is('valid_until', null)
      .eq('content', fallbackContent)
      .limit(1)
      .maybeSingle()
    if (direct.error && isMissingMemoryLineageColumnError(direct.error)) {
      direct = await client
        .from('memory_entries')
        .select('id,content,source,status,created_at,updated_at')
        .eq('user_id', userId)
        .eq('is_deleted', false)
        .eq('content', fallbackContent)
        .limit(1)
        .maybeSingle()
    }
    const data = direct.data
    if (!data) return { confirmed: [], pending: [] }
    const row: MemoryHybridRow = {
      memory_id: String(data.id),
      content: String(data.content),
      source: String(data.source),
      status: data.status === 'pending' ? 'pending' : 'confirmed',
      created_at: String(data.created_at),
      updated_at: String(data.updated_at),
      lexical_rank: null,
      vector_rank: null,
      lexical_score: 0,
      vector_score: 0,
      hybrid_score: 0,
      retrieval_mode: 'empty_query_recent',
    }
    const enriched = await attachFocusedGroupMetadata(client, userId, [row])
    return row.status === 'confirmed'
      ? { confirmed: enriched, pending: [] }
      : { confirmed: [], pending: enriched }
  }

  const profile = await activeMemoryEmbeddingProfile(client, userId)
  const groupRoutesPromise = selectFocusedGroupRoutes(client, userId, queries)
  const queryResults: Array<{
    query: string
    embedding: number[] | null
    confirmed: MemoryHybridRow[]
    pending: MemoryHybridRow[]
  }> = []

  for (const query of queries) {
    const queryEmbedding = await createMemoryQueryEmbedding(client, userId, query, profile)
    const [confirmed, pending] = await Promise.all([
      searchMemoryHybridRows(
        client,
        userId,
        query,
        'confirmed',
        CHAT_FOCUSED_SEARCH_CANDIDATES,
        profile,
        queryEmbedding,
      ),
      searchMemoryHybridRows(
        client,
        userId,
        query,
        'pending',
        Math.min(4, CHAT_FOCUSED_SEARCH_CANDIDATES),
        null,
        null,
      ),
    ])
    queryResults.push({ query, embedding: queryEmbedding, confirmed, pending })
  }

  let confirmedCandidates = mergeMemoryRows(...queryResults.map((result) => result.confirmed))
  let pendingCandidates = mergeMemoryRows(...queryResults.map((result) => result.pending))

  // The first line remains the ordinary full-corpus semantic retrieval. It is kept
  // even when groups are present, so a bad/missing group can never hide a Memory.
  if (confirmedCandidates.length === 0) {
    const fallback = await bestEffortMemoryRow(client, userId, queries[queries.length - 1], 'confirmed')
    if (fallback) confirmedCandidates = [fallback]
  }
  if (confirmedCandidates.length === 0 && pendingCandidates.length === 0) {
    const fallback = await bestEffortMemoryRow(client, userId, queries[queries.length - 1], 'pending')
    if (fallback) pendingCandidates = [fallback]
  }

  const routingQueryResult = queryResults[queryResults.length - 1]
  const routingQuery = routingQueryResult.query
  const groupRoutes = await groupRoutesPromise
  const routedConfirmedSets: MemoryHybridRow[][] = []
  const routedPendingSets: MemoryHybridRow[][] = []

  // Second independent line: choose relevant stable group doorplates first, then
  // search inside those groups. This complements rather than replaces global recall.
  await Promise.all(groupRoutes.map(async (group) => {
    const [confirmedRows, pendingRows] = await Promise.all([
      searchMemoryHybridRows(
        client,
        userId,
        routingQuery,
        'confirmed',
        4,
        profile,
        routingQueryResult.embedding,
        group.id,
      ),
      searchMemoryHybridRows(
        client,
        userId,
        routingQuery,
        'pending',
        2,
        null,
        null,
        group.id,
      ),
    ])
    routedConfirmedSets.push(confirmedRows)
    routedPendingSets.push(pendingRows)
  }))

  // Preserve the old useful behaviour too: when the strongest global Memory already
  // belongs to a group, expand that seed's own group. This is the third signal, not
  // the only way groups participate.
  const globalSeed = selectFocusedExtras(confirmedCandidates, 1)[0]
    ?? selectFocusedExtras(pendingCandidates, 1)[0]
    ?? null
  if (globalSeed) {
    const enrichedSeed = (await attachFocusedGroupMetadata(client, userId, [globalSeed]))[0]
    if (enrichedSeed?.group_id) {
      const seedRows = await searchMemoryHybridRows(
        client,
        userId,
        routingQuery,
        globalSeed.status,
        4,
        globalSeed.status === 'confirmed' ? profile : null,
        globalSeed.status === 'confirmed' ? routingQueryResult.embedding : null,
        enrichedSeed.group_id,
      )
      if (globalSeed.status === 'confirmed') routedConfirmedSets.push(seedRows)
      else routedPendingSets.push(seedRows)
    }
  }

  const groupedConfirmedCandidates = mergeMemoryRows(...routedConfirmedSets)
  const groupedPendingCandidates = mergeMemoryRows(...routedPendingSets)

  const confirmed = selectDualPathFocusedRows(
    confirmedCandidates,
    groupedConfirmedCandidates,
    CHAT_FOCUSED_CONFIRMED_LIMIT,
  )
  const pending = selectDualPathFocusedRows(
    pendingCandidates,
    groupedPendingCandidates,
    CHAT_FOCUSED_PENDING_LIMIT,
  )

  const [confirmedWithGroups, pendingWithGroups] = await Promise.all([
    attachFocusedGroupMetadata(client, userId, confirmed),
    attachFocusedGroupMetadata(client, userId, pending),
  ])
  return { confirmed: confirmedWithGroups, pending: pendingWithGroups }
}

const buildFocusedChatMemoryMessage = (
  confirmed: FocusedMemoryRow[],
  pending: FocusedMemoryRow[],
): OpenAiMessage => {
  const all = [...confirmed, ...pending]
  const grouped = new Map<string, { title: string; rows: FocusedMemoryRow[] }>()
  const ungrouped: FocusedMemoryRow[] = []
  for (const row of all) {
    if (row.group_id && row.group_title) {
      const current = grouped.get(row.group_id) ?? { title: row.group_title, rows: [] }
      current.rows.push(row)
      grouped.set(row.group_id, current)
    } else {
      ungrouped.push(row)
    }
  }

  const lines = [
    MEMORY_CONTINUITY_ANCHOR,
    PENDING_MEMORY_NOTE,
    '【本轮相关记忆】',
  ]
  for (const [groupId, group] of grouped) {
    lines.push(`【记忆组：${group.title} | group_id=${groupId}】`)
    for (const row of group.rows) {
      lines.push(`- [${row.status}] ${row.content}`)
    }
  }
  for (const row of ungrouped) {
    lines.push(`- [${row.status}] ${row.content}`)
  }
  return { role: 'system', content: lines.join('\n') }
}

const latestUserText = (messages: OpenAiMessage[]) => {
  const userMessage = [...messages].reverse().find((message) => message.role === 'user')
  return userMessage ? chatMessageContentText(userMessage.content) : ''
}

type RuntimeContextPlacement = 'prefix' | 'turn'

const placeRuntimeContextMessage = (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
  message: OpenAiMessage,
  placement: RuntimeContextPlacement,
) => {
  if (placement === 'turn') return insertTurnContextMessages(messages, [message])
  const pinnedPrefixCount = resolvePinnedPrefixMessageCount(payload, messages)
  return pinnedPrefixCount > 0
    ? [...messages.slice(0, pinnedPrefixCount), message, ...messages.slice(pinnedPrefixCount)]
    : injectMemoryBlock(messages, message)
}

const maybeInjectPreviousChatHandoff = async (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
  userId: string,
  placement: RuntimeContextPlacement = 'prefix',
): Promise<OpenAiMessage[]> => {
  const sessionId = payload.conversationId?.trim()
  if (resolveCompressionModule(payload) !== 'chat' || !sessionId) return messages

  // Cross-thread handoff is a new-thread primer, not a per-turn prompt layer.
  // Once this thread already has an assistant reply, its own conversation history
  // carries continuity forward and the previous-thread primer stays out.
  const hasPriorAssistant = messages.some((message) => message.role === 'assistant')
  if (hasPriorAssistant) return messages

  const client = buildSupabaseServiceRoleClient()
  const { data: session } = await client.from('sessions')
    .select('cross_thread_handoff_enabled')
    .eq('user_id', userId)
    .eq('id', sessionId)
    .maybeSingle()
  if (session?.cross_thread_handoff_enabled === false) return messages

  const content = [CROSS_THREAD_FIXED_VEYR_BACKGROUND]
  const { data: settings } = await client.from('user_settings')
    .select('latest_chat_handoff_id')
    .eq('user_id', userId)
    .maybeSingle()

  if (settings?.latest_chat_handoff_id) {
    const { data: handoff } = await client.from('veyr_chat_handoffs')
      .select('body,source_session_id')
      .eq('user_id', userId)
      .eq('id', settings.latest_chat_handoff_id)
      .maybeSingle()

    if (handoff?.body?.trim() && handoff.source_session_id !== sessionId) {
      content.push(
        '[PREVIOUS CHAT HANDOFF]',
        MIMI_PRONOUN_FACT,
        '上个窗口的我给现在的我塞来一张小纸条。下面内容提供事实、决定与未完事项；当前窗口里更新、更明确的信息照现在的来。它的旧句法只属于旧记录，当前回复继续使用最新 Style / Voice。',
        handoff.body.trim(),
        '[/PREVIOUS CHAT HANDOFF]',
      )
    }
  }

  const handoffMessage: OpenAiMessage = {
    role: 'system',
    content: content.join('\n'),
  }
  // Chat's first-turn primer is disposable. Append it after the current user
  // and other turn notes so dropping it on the next user turn cannot change
  // any earlier message (including the first user message) by itself.
  if (placement === 'turn') return [...messages, handoffMessage]
  return placeRuntimeContextMessage(payload, messages, handoffMessage, placement)
}

const maybeInjectMemory = async (
  payload: OpenRouterPayload,
  messages: OpenAiMessage[],
  userId: string,
  injectedMemoryIds?: string[],
  placement: RuntimeContextPlacement = 'prefix',
): Promise<OpenAiMessage[]> => {
  if (
    !shouldInjectSnackFeedMemory(payload)
    && !shouldInjectLanguagePracticeMemory(payload)
    && !shouldInjectSyzygyFeedMemory(payload)
    && !shouldInjectChitchatMemory(payload)
    && !shouldInjectBubbleChatMemory(payload)
  ) {
    return messages
  }

  try {
    const isChat = (!payload.module || payload.module === 'chitchat')
      && shouldInjectChitchatMemory(payload)
    const contextText = messages.map((message) => chatMessageContentText(message.content))
      .join('\n').replace(/\s+/gu, ' ').toLocaleLowerCase()

    if (isChat) {
      const memory = await retrieveFocusedChatMemoryContext(userId, payload, messages)
      const withinBudget = (items: FocusedMemoryRow[], maxTokens: number) => {
        const selected: FocusedMemoryRow[] = []
        const seenText = new Set<string>()
        let used = 0
        for (const item of items) {
          const normalized = item.content.replace(/\s+/gu, ' ').trim().toLocaleLowerCase()
          if (
            !normalized
            || seenText.has(normalized)
            || (normalized.length >= 20 && contextText.includes(normalized))
          ) continue
          const tokens = estimateMessageTokens(item.content)
          if (selected.length > 0 && used + tokens > maxTokens) break
          seenText.add(normalized)
          selected.push(item)
          used += tokens
        }
        return selected
      }
      const confirmed = withinBudget(memory.confirmed, 1_800)
      const pending = withinBudget(memory.pending, 600)
      const selected = [...confirmed, ...pending]
      if (selected.length === 0) return messages
      injectedMemoryIds?.push(...selected.map((item) => item.memory_id))
      const memoryMessage = buildFocusedChatMemoryMessage(confirmed, pending)
      return placeRuntimeContextMessage(payload, messages, memoryMessage, placement)
    }

    // Other surfaces keep their existing retrieval policy in this branch.
    const latestText = latestUserText(messages)
    const workflowTail = payload.workflowTailReminder?.trim() ?? ''
    const queryText = workflowTail && latestText.endsWith(workflowTail)
      ? latestText.slice(0, -workflowTail.length).trimEnd()
      : latestText
    const limits = shouldInjectLanguagePracticeMemory(payload)
      ? LANGUAGE_PRACTICE_MEMORY_LIMITS
      : DEFAULT_MEMORY_RETRIEVAL_LIMITS
    const memory = await retrieveMemoryContext(userId, queryText, limits)
    const uniqueWithinBudget = (items: string[], maxTokens: number) => {
      const seen = new Set<string>()
      const selected: string[] = []
      let used = 0
      for (const item of items) {
        const normalized = item.replace(/\s+/gu, ' ').trim().toLocaleLowerCase()
        if (!normalized || seen.has(normalized) || (normalized.length >= 20 && contextText.includes(normalized))) continue
        const tokens = estimateMessageTokens(item)
        if (selected.length > 0 && used + tokens > maxTokens) break
        seen.add(normalized)
        selected.push(item)
        used += tokens
      }
      return selected
    }
    const confirmed = uniqueWithinBudget(memory.confirmed, 1_800)
    const pending = uniqueWithinBudget(memory.pending, 600)
    if (confirmed.length === 0 && pending.length === 0) return messages
    const memoryMessage = buildMemoryMessage(confirmed, pending)
    return placeRuntimeContextMessage(payload, messages, memoryMessage, placement)
  } catch (error) {
    console.warn('[openrouter-chat] memory retrieval failed; continuing without memory', {
      error: error instanceof Error ? error.message : String(error),
    })
    return messages
  }
}

serve(async (req) => {
  const origin = req.headers.get('origin')
  if (!isAllowedOrigin(origin)) {
    return new Response(JSON.stringify({ error: '不允许的来源' }), {
      status: 403,
      headers: {
        ...buildCorsHeaders(origin),
        'Content-Type': 'application/json',
      },
    })
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(origin),
    })
  }

  const authHeader = req.headers.get('authorization')
  const apiKeyHeader = req.headers.get('apikey')
  if (!authHeader || !apiKeyHeader) {
    return new Response(JSON.stringify({ error: '缺少身份令牌' }), {
      status: 401,
      headers: {
        ...buildCorsHeaders(origin),
        'Content-Type': 'application/json',
      },
    })
  }

  const internalSecretRequest = isApprovedSupabaseSecretKey(apiKeyHeader)
  const workerGenerationId = req.headers.get('x-veyr-worker-generation-id')?.trim() ?? ''
  const workerClaimToken = req.headers.get('x-veyr-worker-claim-token')?.trim() ?? ''
  let internalWorker = false
  let internalLounge = internalSecretRequest
  let userId: string | null = internalSecretRequest ? getOwnerUserId() : null

  if (internalSecretRequest && workerGenerationId && workerClaimToken) {
    const workerClient = buildSupabaseServiceRoleClient()
    const { data: claimedGeneration, error: workerClaimError } = await workerClient
      .from('veyr_chat_generations')
      .select('user_id')
      .eq('id', workerGenerationId)
      .eq('worker_claim_token', workerClaimToken)
      .eq('worker_state', 'running')
      .eq('background_mode', 'detached')
      .maybeSingle()
    if (workerClaimError || !claimedGeneration) {
      return new Response(JSON.stringify({ error: '后台任务 claim 无效或已过期' }), {
        status: 403,
        headers: {
          ...buildCorsHeaders(origin),
          'Content-Type': 'application/json',
        },
      })
    }
    userId = claimedGeneration.user_id
    internalWorker = true
    internalLounge = false
  } else if (!internalSecretRequest) try {
    const authUrl = new URL('/auth/v1/user', new URL(req.url).origin)
    const authResponse = await fetch(authUrl, {
      headers: {
        apikey: apiKeyHeader,
        Authorization: authHeader,
      },
    })
    if (!authResponse.ok) {
      return new Response(JSON.stringify({ error: '身份令牌无效' }), {
        status: 401,
        headers: {
          ...buildCorsHeaders(origin),
          'Content-Type': 'application/json',
        },
      })
    }
    const authData = (await authResponse.json()) as AuthUserResponse
    userId = authData.id
  } catch {
    return new Response(JSON.stringify({ error: '身份令牌无效' }), {
      status: 401,
      headers: {
        ...buildCorsHeaders(origin),
        'Content-Type': 'application/json',
      },
    })
  }

  if (!userId) return new Response(JSON.stringify({ error: '身份令牌无效' }), {
    status: 401, headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
  })

  let payload: OpenRouterPayload
  try {
    payload = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: '请求体格式错误' }), {
      status: 400,
      headers: {
        ...buildCorsHeaders(origin),
        'Content-Type': 'application/json',
      },
    })
  }

  if (internalWorker && payload.generationId?.trim() !== workerGenerationId) {
    return new Response(JSON.stringify({ error: '后台任务 generation identity 不匹配' }), {
      status: 409,
      headers: {
        ...buildCorsHeaders(origin),
        'Content-Type': 'application/json',
      },
    })
  }

  const contextInspectorMode = payload.mode === 'context_inspector'
  const visionDiagnosticMode = payload.mode === 'vision_diagnostic'
  const imageDiagnosticMode = payload.mode === 'image_diagnostic'
  const rpSummaryMode = payload.mode === 'rp_summary'
  const chatSummaryMode = payload.mode === 'chat_summary'
  const rpSummaryAction = typeof payload.extra?.action === 'string'
    ? payload.extra.action
    : 'status'
  const chatSummaryAction = typeof payload.extra?.action === 'string'
    ? payload.extra.action
    : 'status'
  const rpSummaryNeedsModel = rpSummaryMode && rpSummaryAction === 'summarize'
  const chatSummaryNeedsModel = chatSummaryMode && chatSummaryAction === 'summarize'
  if (
    userId
    && !contextInspectorMode
    && !visionDiagnosticMode
    && !imageDiagnosticMode
    && !(rpSummaryMode && !rpSummaryNeedsModel)
    && !(chatSummaryMode && !chatSummaryNeedsModel)
  ) {
    const quota = await consumeQuota('openrouter-chat', userId, DAILY_QUOTA)
    if (!quota.allowed) {
      return new Response(JSON.stringify({ error: '今日调用额度已用完' }), {
        status: 429,
        headers: {
          ...buildCorsHeaders(origin),
          'Content-Type': 'application/json',
        },
      })
    }
  }

  if (internalLounge && payload.module !== 'lounge') return new Response('Forbidden', { status: 403 })

  if (visionDiagnosticMode && userId && !internalLounge) {
    try {
      const diagnostic = await runVisionDiagnostic(userId)
      return new Response(JSON.stringify(diagnostic), {
        status: 200,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    } catch (error) {
      return new Response(JSON.stringify({
        mode: 'vision_diagnostic',
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }), {
        status: 200,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    }
  }

  if (imageDiagnosticMode && userId && !internalLounge) {
    try {
      const diagnostic = await runImageDiagnostic(userId, payload.extra)
      return new Response(JSON.stringify(diagnostic), {
        status: 200,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    } catch (error) {
      return new Response(JSON.stringify({
        mode: 'image_diagnostic',
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }), {
        status: 200,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    }
  }

  if (rpSummaryMode && userId && !internalLounge) {
    try {
      const result = await runRpSummaryControl(
        payload,
        userId,
        req.url,
        authHeader,
        apiKeyHeader,
      )
      return new Response(JSON.stringify({ mode: 'rp_summary', ok: true, ...result }), {
        status: 200,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    } catch (error) {
      return new Response(JSON.stringify({
        mode: 'rp_summary',
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }), {
        status: 400,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    }
  }

  if (chatSummaryMode && userId && !internalLounge) {
    try {
      const result = await runChatSummaryControl(
        payload,
        userId,
        req.url,
        authHeader,
        apiKeyHeader,
      )
      return new Response(JSON.stringify({ mode: 'chat_summary', ok: true, ...result }), {
        status: 200,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    } catch (error) {
      return new Response(JSON.stringify({
        mode: 'chat_summary',
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }), {
        status: 400,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    }
  }

  const usesTurnContextContract = Array.isArray(payload.turnContextMessages)
  let pendingUserPromptHookEffects: PluginHookEffect[] = []
  let hookAssistantPrefillCandidates: PluginAssistantPrefillCandidate[] = []
  let pluginRuntimeContext: PluginRuntimeContext = { userId, active: [], warnings: [] }
  let pluginRuntimeClient: ReturnType<typeof buildSupabaseServiceRoleClient> | null = null
  const pluginRuntimeEligible =
    !internalLounge
    && !visionDiagnosticMode
    && !imageDiagnosticMode
    && !rpSummaryMode
    && !chatSummaryMode
  if (pluginRuntimeEligible) {
    try {
      pluginRuntimeClient = buildSupabaseServiceRoleClient()
      pluginRuntimeContext = await loadPluginRuntimeContext(pluginRuntimeClient, userId, payload)
      applyPluginRequestPatches(payload, pluginRuntimeContext)
      if (!contextInspectorMode && pluginRuntimeContext.active.length > 0) {
        const userHook = await invokePluginHooks(
          pluginRuntimeClient,
          pluginRuntimeContext,
          'UserPromptSubmit',
          {
            generation_id: payload.generationId ?? null,
            generation_round: payload.generationRound ?? 0,
            latest_user_text: [...payload.messages].reverse().find((message) => message.role === 'user')?.content ?? '',
          },
        )
        pluginRuntimeContext.warnings.push(...userHook.warnings)
        const immediateEffects = usesTurnContextContract
          ? userHook.effects.map((effect) => ({
              ...effect,
              systemMessage: null,
              developerMessage: null,
              assistantPrefill: null,
            }))
          : userHook.effects
        const applied = applyPluginHookEffects(payload.messages, immediateEffects)
        payload.messages = applied.messages as OpenAiMessage[]
        hookAssistantPrefillCandidates = [
          ...hookAssistantPrefillCandidates,
          ...applied.assistantPrefills,
        ]
        if (usesTurnContextContract) {
          pendingUserPromptHookEffects = userHook.effects.map((effect) => ({
            ...effect,
            replaceLatestUser: null,
            blocked: false,
            blockReason: null,
          }))
        }
        if (applied.blocked) {
          return new Response(JSON.stringify({
            error: applied.blockReason ?? '插件 hook 阻止了本次生成',
            code: 'PLUGIN_HOOK_BLOCKED',
          }), {
            status: 409,
            headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
          })
        }
      }
      if (pluginRuntimeContext.warnings.length > 0) {
        console.warn('[openrouter-chat][plugin-host]', pluginRuntimeContext.warnings)
      }
    } catch (pluginError) {
      console.warn('[openrouter-chat][plugin-host] runtime degraded; continuing without plugin patches', {
        error: pluginError instanceof Error ? pluginError.message : String(pluginError),
      })
      pluginRuntimeContext = { userId, active: [], warnings: ['runtime degraded'] }
      pluginRuntimeClient = null
    }
  }

  let selectedProvider: RuntimeProviderConfig | null = null
  const requestedProviderId = typeof payload.providerId === 'string' && payload.providerId.trim()
    ? payload.providerId.trim()
    : null
  try {
    selectedProvider = userId
      ? requestedProviderId
        ? await resolveProviderConfigById(userId, requestedProviderId)
        : await resolveActiveProviderConfig(userId)
      : null
    if (requestedProviderId && !selectedProvider) {
      throw new ProviderConfigurationError('指定 Provider 不存在、已删除或不属于当前用户。', 404)
    }
  } catch (providerError) {
    const status = providerError instanceof ProviderConfigurationError ? providerError.status : 500
    const message = providerError instanceof Error ? providerError.message : 'Provider 配置不可用'
    return new Response(JSON.stringify({ error: message, code: 'PROVIDER_CONFIGURATION_ERROR' }), {
      status,
      headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
    })
  }
  const runtimeProvider: RuntimeProviderConfig = selectedProvider ?? {
    provider: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: Deno.env.get('OPENROUTER_API_KEY') ?? '',
    defaultModelId: null,
    enabledModelIds: [],
    contextLengthByModel: {},
    capabilitiesByModel: {},
    relayShieldMode: 'off',
    source: 'openrouter-fallback',
  }

  if (!runtimeProvider.apiKey && !contextInspectorMode && !imageDiagnosticMode) {
    return new Response(JSON.stringify({ error: '服务未配置' }), {
      status: 500,
      headers: {
        ...buildCorsHeaders(origin),
        'Content-Type': 'application/json',
      },
    })
  }

  const { temperature, top_p, frequency_penalty, max_tokens, reasoning, tools, tool_choice, providerExtraBody, providerHeaders } = payload
  const stream = payload.stream ?? true
  const isForumModule = payload.module === 'forum'
  if (isForumModule) {
    console.info('[openrouter-chat][forum] incoming payload', {
      module: payload.module,
      model: payload.model,
      modelId: payload.modelId,
      stream,
      messageCount: Array.isArray(payload.messages) ? payload.messages.length : 0,
      hasExtra: Boolean(payload.extra),
      extraScope: typeof payload.extra?.scope === 'string' ? payload.extra.scope : null,
      identitySlot: typeof payload.extra?.identitySlot === 'number' ? payload.extra.identitySlot : null,
    })
  }
  let resolvedModelId: string
  try {
    resolvedModelId = await resolveRequestModelId(
      payload,
      req.url,
      authHeader,
      apiKeyHeader,
      userId,
      runtimeProvider,
    )
  } catch (modelRouteError) {
    const status = modelRouteError instanceof ProviderConfigurationError ? modelRouteError.status : 500
    const message = modelRouteError instanceof Error ? modelRouteError.message : '模型路由不可用'
    return new Response(JSON.stringify({ error: message, code: 'MODEL_ROUTING_ERROR' }), {
      status,
      headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
    })
  }
  let messages = payload.messages
  const injectedMemoryIds: string[] = []
  let compressionCacheWriteFailed = false
  let compressionCacheWriteSucceeded = false
  let compressionCacheWriteErrorMessage: string | null = null
  let chatContextBreakdown: ChatContextBreakdown | undefined
  let canonicalCacheMessages: OpenAiMessage[] | undefined
  let toolTailEstimate = 0
  const debugEnabled = payload.debug === true
  const compressionModule = resolveCompressionModule(payload)
  const resolvedPayload: OpenRouterPayload = {
    ...payload,
    model: resolvedModelId,
    modelId: resolvedModelId,
  }
  if (pluginRuntimeContext.active.length > 0 && !usesTurnContextContract) {
    messages = applyPluginMessageMiddleware(messages, pluginRuntimeContext) as OpenAiMessage[]
  }

  if (contextInspectorMode && userId && !internalLounge) {
    const inspection = await inspectRuntimeContext(
      resolvedPayload,
      messages,
      req.url,
      authHeader,
      apiKeyHeader,
      runtimeProvider,
      userId,
    )
    let inspectionMessages = inspection.messages
    inspectionMessages = await maybeInjectMemory(
      resolvedPayload, inspectionMessages, userId, undefined, 'turn',
    )
    inspectionMessages = insertTurnContextMessages(
      inspectionMessages,
      resolvedPayload.turnContextMessages,
    )
    if (pluginRuntimeContext.active.length > 0 && usesTurnContextContract) {
      inspectionMessages = applyPluginMessageMiddleware(
        inspectionMessages,
        pluginRuntimeContext,
        'turn',
      ) as OpenAiMessage[]
    }
    inspectionMessages = appendWorkflowTailReminder(
      inspectionMessages,
      resolvedPayload.workflowTailReminder,
    )
    const veyrBaseInspection = await applyVeyrBaseInjection(
      inspectionMessages, resolvedPayload.veyrBase, userId, runtimeProvider, resolvedModelId,
    )
    const inspectionWithHandoff = await maybeInjectPreviousChatHandoff(
      resolvedPayload, veyrBaseInspection.messages, userId, 'turn',
    )
    const providerSafeInspectionMessages = normalizeMidChatInstructionRolesForProvider(
      inspectionWithHandoff,
      stableHistoryPrefixCount(inspection.messages, inspectionWithHandoff),
      runtimeProvider,
      resolvedModelId,
    )
    const relayShieldInspection = applyRelayShieldLiteMessages(
      providerSafeInspectionMessages,
      runtimeProvider.relayShieldMode,
      resolvedPayload.module,
    )
    const finalInspectionMessages = relayShieldInspection.messages
    const baselineInspectionMessages = inspection.messages
    const stablePrefixMessageCount = resolvePinnedPrefixMessageCount(
      resolvedPayload,
      baselineInspectionMessages,
    )
    const stablePrefixTokens = estimateTotalTokens(
      baselineInspectionMessages.slice(0, stablePrefixMessageCount),
    )
    const canonicalHistoryTokens = estimateTotalTokens(
      baselineInspectionMessages.slice(stablePrefixMessageCount),
    )
    const baselineTokens = estimateTotalTokens(baselineInspectionMessages)
    const finalTokens = estimateTotalTokens(finalInspectionMessages)
    let commonPrefixMessageCount = 0
    while (
      commonPrefixMessageCount < baselineInspectionMessages.length
      && commonPrefixMessageCount < finalInspectionMessages.length
      && baselineInspectionMessages[commonPrefixMessageCount]?.role === finalInspectionMessages[commonPrefixMessageCount]?.role
      && chatMessageContentText(baselineInspectionMessages[commonPrefixMessageCount]?.content ?? '')
        === chatMessageContentText(finalInspectionMessages[commonPrefixMessageCount]?.content ?? '')
    ) {
      commonPrefixMessageCount += 1
    }
    const reusablePrefixTokens = estimateTotalTokens(
      finalInspectionMessages.slice(0, commonPrefixMessageCount),
    )
    const firstChangedLayer =
      commonPrefixMessageCount < stablePrefixMessageCount
        ? 'stable-prefix'
        : commonPrefixMessageCount < baselineInspectionMessages.length
          ? 'turn-context'
          : finalInspectionMessages.length > baselineInspectionMessages.length
            ? 'tail-context'
            : 'none'
    const capabilities = runtimeProvider.capabilitiesByModel[resolvedModelId] ?? { text: true }
    const visionRequested = Array.isArray(payload.visionAssetIds) ? payload.visionAssetIds.length : 0
    const reasoningEnabled = reasoningRequested(payload.reasoning)
    const requestedReasoningEffort = reasoningEnabled ? resolveReasoningEffort(payload.reasoning) : null
    const resolvedReasoningEffort = requestedReasoningEffort
      ? resolveProviderReasoningEffort(
          requestedReasoningEffort,
          normalizeProviderName(runtimeProvider.provider),
          normalizeModelIdForProvider(resolvedModelId, runtimeProvider.provider),
          modelReasoningCapabilities(runtimeProvider, resolvedModelId),
        ) ?? null
      : null
    return new Response(JSON.stringify({
      mode: 'context_inspector',
      exact: inspection.exact,
      provider: {
        name: runtimeProvider.provider,
        source: runtimeProvider.source,
      },
      model: {
        id: resolvedModelId,
        contextLength: runtimeProvider.contextLengthByModel[resolvedModelId]
          ?? estimateModelContextLimit(resolvedModelId),
        capabilities,
      },
      vision: {
        requestedAssetCount: visionRequested,
        supportedByModel: modelSupportsVision(runtimeProvider, resolvedModelId),
        note: visionRequested > 0
          ? 'Inspector 不生成签名 URL；真实发送时仅对当前用户私有图片临时签名。'
          : null,
      },
      reasoning: {
        enabled: reasoningEnabled,
        requestedEffort: requestedReasoningEffort,
        resolvedEffort: resolvedReasoningEffort,
        note: reasoningEnabled && requestedReasoningEffort === 'auto'
          ? 'Auto 不发送固定 effort；resolved 为空表示交给当前 Provider / 模型默认。'
          : null,
      },
      veyrBase: veyrBaseInspection.diagnostic,
      relayShield: {
        mode: runtimeProvider.relayShieldMode,
        applied: relayShieldInspection.applied,
        scope: 'ordinary-chat',
        overheadCharacters: relayShieldInspection.applied ? RELAY_SHIELD_LITE_HEADER.length : 0,
        estimatedTokens: relayShieldInspection.applied ? estimateMessageTokens(RELAY_SHIELD_LITE_HEADER) : 0,
      },
      tokenEstimate: finalTokens,
      cacheBreakdown: {
        scope: 'messages-only',
        stablePrefixTokens,
        canonicalHistoryTokens,
        turnContextTokens: Math.max(0, finalTokens - baselineTokens),
        reusablePrefixTokens,
        reusablePrefixRatio: finalTokens > 0 ? reusablePrefixTokens / finalTokens : 1,
        stablePrefixMessageCount,
        commonPrefixMessageCount,
        firstChangedLayer,
        toolSchemaTokens: null,
        toolSchemaExact: false,
        toolSchemaNote: '服务端只读消息预览不接收最终客户端工具 schema；工具列表会在客户端检查器中单独展示。',
      },
      historyMessageCount: inspection.historyMessageCount,
      branchTipMessageId: inspection.branchTipMessageId,
      compression: inspection.compression,
      messages: relayShieldInspection.messages.map((message, index) => ({
        index,
        role: message.role,
        content: chatMessageContentText(message.content),
        imagePlaceholderCount: Array.isArray(message.content)
          ? message.content.filter((part) => part.type === 'image_url').length
          : 0,
      })),
    }), {
      status: 200,
      headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
    })
  }

  if (userId && !internalLounge) {
    if (usesTurnContextContract) {
      const compressionResult = await maybeCompressRuntimeContext(
        resolvedPayload,
        messages,
        req.url,
        authHeader,
        apiKeyHeader,
        runtimeProvider,
        userId,
      )
      if (compressionResult.blockedReason) {
        return new Response(JSON.stringify({ error: compressionResult.blockedReason, code: 'CHAT_CONTEXT_CAPACITY' }), {
          status: 422, headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
        })
      }
      messages = compressionResult.messages
      canonicalCacheMessages = structuredClone(messages)
      messages = await maybeInjectMemory(resolvedPayload, messages, userId, injectedMemoryIds, 'turn')
      messages = insertTurnContextMessages(messages, resolvedPayload.turnContextMessages)
      if (pendingUserPromptHookEffects.length > 0) {
        const appliedTurnHooks = applyPluginHookEffects(
          messages,
          pendingUserPromptHookEffects,
          'turn',
        )
        messages = appliedTurnHooks.messages as OpenAiMessage[]
        hookAssistantPrefillCandidates = [
          ...hookAssistantPrefillCandidates,
          ...appliedTurnHooks.assistantPrefills,
        ]
      }
      if (pluginRuntimeContext.active.length > 0) {
        messages = applyPluginMessageMiddleware(messages, pluginRuntimeContext, 'turn') as OpenAiMessage[]
      }
      messages = appendWorkflowTailReminder(messages, resolvedPayload.workflowTailReminder)
      compressionCacheWriteFailed = compressionResult.cacheWriteFailed
      compressionCacheWriteSucceeded = compressionResult.cacheWriteSucceeded
      compressionCacheWriteErrorMessage = compressionResult.cacheWriteErrorMessage
      chatContextBreakdown = compressionResult.contextBreakdown
    } else {
      messages = await maybeInjectPreviousChatHandoff(resolvedPayload, messages, userId)
      messages = await maybeInjectMemory(resolvedPayload, messages, userId, injectedMemoryIds)
      const compressionResult = await maybeCompressRuntimeContext(
        resolvedPayload,
        messages,
        req.url,
        authHeader,
        apiKeyHeader,
        runtimeProvider,
        userId,
      )
      if (compressionResult.blockedReason) {
        return new Response(JSON.stringify({ error: compressionResult.blockedReason, code: 'CHAT_CONTEXT_CAPACITY' }), {
          status: 422, headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
        })
      }
      messages = appendWorkflowTailReminder(
        compressionResult.messages,
        resolvedPayload.workflowTailReminder,
      )
      compressionCacheWriteFailed = compressionResult.cacheWriteFailed
      compressionCacheWriteSucceeded = compressionResult.cacheWriteSucceeded
      compressionCacheWriteErrorMessage = compressionResult.cacheWriteErrorMessage
      chatContextBreakdown = compressionResult.contextBreakdown
    }
  }

  if (userId && !internalLounge && Array.isArray(resolvedPayload.visionDigestAssetIds) && resolvedPayload.visionDigestAssetIds.length > 0) {
    messages = await injectStoredVisionDigests(messages, resolvedPayload.visionDigestAssetIds, userId)
  }

  if (userId && !internalLounge && Array.isArray(resolvedPayload.visionAssetIds) && resolvedPayload.visionAssetIds.length > 0) {
    let visionHandled = false
    const visionRole = await resolveModelRole(userId, 'vision')
    if (visionRole) {
      const visionProvider = await resolveProviderConfigById(userId, visionRole.providerId)
      if (visionProvider?.enabledModelIds.includes(visionRole.modelId)) {
        const observation = await runVisionPrepass({
          sourceMessages: messages,
          assetIds: resolvedPayload.visionAssetIds,
          userId,
          provider: visionProvider,
          modelId: visionRole.modelId,
        })
        if (observation) {
          messages = injectVisionObservation(messages, observation)
          await persistVisionDigest(userId, resolvedPayload.visionAssetIds, observation, visionRole.modelId)
          visionHandled = true
        }
      }
    }

    // Compatibility fallback: when no separate Vision role is configured (or
    // the prepass fails), a vision-capable chat model may still inspect the
    // pixels directly. The final response always stays on the original chat
    // Provider/model selected above.
    if (!visionHandled) {
      messages = await attachVisionAssetsToMessages(
        messages,
        resolvedPayload.visionAssetIds,
        userId,
        resolvedModelId,
        runtimeProvider,
      )
    }
  }

  if (userId && !internalLounge) {
    const veyrBaseResult = await applyVeyrBaseInjection(
      messages, resolvedPayload.veyrBase, userId, runtimeProvider, resolvedModelId,
    )
    messages = veyrBaseResult.messages
  }

  // Append the new-thread primer after request-only notes and before in-flight
  // assistant/tool messages, so every internal round uses the same position.
  if (userId && !internalLounge && usesTurnContextContract) {
    messages = await maybeInjectPreviousChatHandoff(resolvedPayload, messages, userId, 'turn')
  }

  if (Array.isArray(resolvedPayload.generationTail) && resolvedPayload.generationTail.length > 0
    && (internalWorker || (userId && !internalLounge && compressionModule === 'chat'
      && resolvedPayload.conversationId && resolvedPayload.branchTipMessageId))) {
    // Both foreground and detached tool rounds retain the canonical summarized branch.
    // The client supplies only the in-flight assistant/tool tail, not raw archived history.
    const tail = resolvedPayload.generationTail
      .filter((message) => message && ['assistant', 'tool', 'system', 'developer'].includes(message.role))
    const tailBytes = new TextEncoder().encode(JSON.stringify(tail)).byteLength
    if (tail.length > 64 || tailBytes > 256 * 1024) {
      return new Response(JSON.stringify({ error: '后台工具上下文过大，请缩小工具结果后重试' }), {
        status: 413,
        headers: {
          ...buildCorsHeaders(origin),
          'Content-Type': 'application/json',
        },
      })
    }
    toolTailEstimate = estimateTotalTokens(tail)
    messages = [...messages, ...tail]
  }

  if (pluginRuntimeClient && pluginRuntimeContext.active.length > 0 && !contextInspectorMode) {
    const preModelHook = await invokePluginHooks(
      pluginRuntimeClient,
      pluginRuntimeContext,
      'PreModelRequest',
      {
        generation_id: resolvedPayload.generationId ?? null,
        generation_round: resolvedPayload.generationRound ?? 0,
        provider: runtimeProvider.provider,
        model: resolvedModelId,
        messages,
      },
    )
    pluginRuntimeContext.warnings.push(...preModelHook.warnings)
    const applied = applyPluginHookEffects(
      messages,
      preModelHook.effects,
      usesTurnContextContract ? 'turn' : 'prefix',
    )
    messages = applied.messages as OpenAiMessage[]
    hookAssistantPrefillCandidates = [
      ...hookAssistantPrefillCandidates,
      ...applied.assistantPrefills,
    ]
    if (applied.blocked) {
      return new Response(JSON.stringify({
        error: applied.blockReason ?? '插件 hook 阻止了本次生成',
        code: 'PLUGIN_HOOK_BLOCKED',
      }), {
        status: 409,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    }
  }

  let cacheableHistoryPrefixCount = canonicalCacheMessages
    ? stableHistoryPrefixCount(canonicalCacheMessages, messages) : undefined
  if (usesTurnContextContract) {
    messages = normalizeMidChatInstructionRolesForProvider(
      messages,
      cacheableHistoryPrefixCount ?? resolvePinnedPrefixMessageCount(resolvedPayload, messages),
      runtimeProvider,
      resolvedModelId,
    )
  }

  const relayShieldResult = applyRelayShieldLiteMessages(
    messages,
    runtimeProvider.relayShieldMode,
    resolvedPayload.module,
  )
  if (cacheableHistoryPrefixCount !== undefined) {
    cacheableHistoryPrefixCount += relayShieldResult.messages.length - messages.length
  }
  messages = relayShieldResult.messages

  const workflowPrefill = normalizeAssistantPrefill(resolvedPayload.workflowAssistantPrefill)
  const staticPluginPrefills = collectPluginAssistantPrefills(pluginRuntimeContext)
  const allPrefillCandidates: PluginAssistantPrefillCandidate[] = [
    ...(workflowPrefill ? [{ source: 'workflow', content: workflowPrefill }] : []),
    ...staticPluginPrefills,
    ...hookAssistantPrefillCandidates,
  ].flatMap((candidate) => {
    const content = normalizeAssistantPrefill(candidate.content)
    return content ? [{ ...candidate, content }] : []
  })
  const effectiveAssistantPrefill = allPrefillCandidates[0] ?? null
  const assistantPrefillMode = resolveAssistantPrefillMode(runtimeProvider, resolvedModelId)
  if (allPrefillCandidates.length > 1) {
    console.warn('[openrouter-chat] multiple assistant prefill candidates; using deterministic priority', {
      selected: effectiveAssistantPrefill?.source ?? null,
      shadowed: allPrefillCandidates.slice(1).map((item) => item.source),
    })
  }
  if (resolvedPayload.workflowAssistantPrefill && !workflowPrefill) {
    console.warn('[openrouter-chat] workflow assistant prefill ignored: empty or over 512 chars')
  }

  const finalContextEstimate = () => {
    if (!chatContextBreakdown) return null
    const finalTokens = estimateTotalTokens(messages)
    const canonicalTokens = chatContextBreakdown.pinnedTokens + chatContextBreakdown.summaryTokens
      + chatContextBreakdown.protectedTokens + chatContextBreakdown.rawHistoryTokens
    return { ...chatContextBreakdown, toolTailTokens: toolTailEstimate,
      otherTurnTokens: finalTokens - canonicalTokens - toolTailEstimate, finalTokens }
  }
  let actualReasoningSent = '{}'
  let actualWireStats: Record<string, unknown> = {}
  const buildProviderTraceHeaders = (protocol: ProviderProtocol): Record<string, string> => ({
    'x-veyr-provider': encodeURIComponent(runtimeProvider.provider),
    'x-veyr-provider-protocol': protocol,
    'x-veyr-reasoning-sent': encodeURIComponent(actualReasoningSent),
    'x-veyr-model': encodeURIComponent(normalizeModelIdForProvider(resolvedModelId, runtimeProvider.provider)),
    'x-veyr-context-estimate': JSON.stringify({
      ...finalContextEstimate(), wire: actualWireStats,
      ...(compressionModule === 'chat' && resolvedPayload.conversationId ? {
        contextBudgetTokens: runtimeProvider.contextLengthByModel[resolvedModelId] ?? null,
        knownMaxContextTokens: runtimeProvider.knownMaxContextLengthByModel?.[resolvedModelId] ?? null,
        inputTokensEstimate: estimateTotalTokens(messages) + estimateToolSchemaTokens(tools),
        ...(compressionCacheWriteFailed && compressionCacheWriteErrorMessage ? {
          summaryRefreshError: encodeURIComponent(Array.from(compressionCacheWriteErrorMessage).slice(0, 300).join('')),
        } : {}),
      } : {}),
    }),
    ...(injectedMemoryIds.length > 0
      ? { 'x-veyr-memory-ids': [...new Set(injectedMemoryIds)].join(',') }
      : {}),
  })

  const buildRpCompressionDebugHeaders = (): Record<string, string> => {
    if (!debugEnabled || compressionModule !== 'rp') {
      return {}
    }
    if (compressionCacheWriteFailed) {
      return {
        'x-rp-compression-cache-write': 'failed',
        'x-rp-compression-cache-error': encodeURIComponent(compressionCacheWriteErrorMessage ?? '未知错误'),
      }
    }
    if (compressionCacheWriteSucceeded) {
      return {
        'x-rp-compression-cache-write': 'success',
      }
    }
    return {}
  }

  try {
    const generationClaim = await claimGenerationRound(resolvedPayload, userId)
    if (generationClaim.action === 'replay') {
      return new Response(generationClaim.body, {
        status: generationClaim.status,
        headers: {
          ...buildCorsHeaders(origin),
          ...generationClaim.headers,
          'Content-Type': generationClaim.contentType,
          'x-veyr-generation-replay': 'true',
        },
      })
    }
    if (generationClaim.action === 'pending') {
      return new Response(JSON.stringify({
        error: generationClaim.message,
        code: 'GENERATION_IN_PROGRESS',
        providerCallStarted: true,
      }), {
        status: 202,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json', 'Retry-After': '2' },
      })
    }
    if (generationClaim.action === 'failed') {
      return new Response(JSON.stringify({ error: generationClaim.message, code: 'GENERATION_REPLAY_UNAVAILABLE' }), {
        status: 409,
        headers: { ...buildCorsHeaders(origin), 'Content-Type': 'application/json' },
      })
    }
    // The configured Chat context budget is advisory. The provider enforces its actual capacity.
    const providerResult = await requestProvider(runtimeProvider, {
      resolvedModelId,
      messages,
      temperature,
      top_p,
      frequency_penalty,
      max_tokens,
      reasoning,
      tools,
      tool_choice,
      stream,
      assistantPrefill: effectiveAssistantPrefill?.content ?? null,
      assistantPrefillMode,
      cacheableHistoryPrefixCount,
      orSolPolicy: resolvedPayload.module === 'chitchat' && isOrSolRoute(runtimeProvider.baseUrl, resolvedModelId)
        ? resolvedPayload.orSolPolicy ?? { flex: true, longCache: false } : undefined,
      lexicalStyleInstruction: shouldApplyVeyrLexicalPreference(resolvedPayload.module)
        ? VEYR_LEXICAL_STYLE_INSTRUCTION
        : null,
      extraBody: providerExtraBody,
      headers: providerHeaders,
    })
    const upstream = providerResult.response
    actualReasoningSent = providerResult.reasoningSent
    actualWireStats = providerResult.wireStats

    if (!upstream.ok) {
      const errorText = await upstream.text()
      await persistGenerationRoundFailure(resolvedPayload, userId, errorText || `provider HTTP ${upstream.status}`)
      if (isForumModule) {
        console.error('[openrouter-chat][forum] upstream error', {
          status: upstream.status,
          bodyPreview: errorText.slice(0, 1000),
        })
      }
      return new Response(JSON.stringify({ error: errorText || '上游服务错误' }), {
        status: upstream.status,
        headers: {
          ...buildCorsHeaders(origin),
          'Content-Type': 'application/json',
        },
      })
    }

    if (stream) {
      if (!upstream.body) {
        await persistGenerationRoundFailure(resolvedPayload, userId, 'provider returned an empty stream body')
        return new Response(JSON.stringify({ error: '无响应内容' }), {
          status: 502,
          headers: {
            ...buildCorsHeaders(origin),
            'Content-Type': 'application/json',
          },
        })
      }

      const normalizedStreamBody = providerResult.protocol === 'responses'
        ? transformResponsesSseToChat(upstream.body, normalizeModelIdForProvider(resolvedModelId, runtimeProvider.provider))
        : upstream.body
      const responseBody = assistantPrefillMode === 'assistant-continuation'
        ? restoreAssistantPrefillInSse(
            normalizedStreamBody,
            effectiveAssistantPrefill?.content ?? null,
            normalizeModelIdForProvider(resolvedModelId, runtimeProvider.provider),
          )
        : normalizedStreamBody

      const traceHeaders = buildProviderTraceHeaders(providerResult.protocol)
      const [clientBody, durableBody] = responseBody.tee()
      const durableWork = new Response(durableBody).text().then((body) => persistGenerationRoundResponse({
        payload: resolvedPayload,
        userId,
        body,
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        headers: traceHeaders,
      })).catch((error) => console.warn('[openrouter-chat] generation round persistence failed', error))
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(durableWork)

      return new Response(clientBody, {
        status: 200,
        headers: {
          ...buildCorsHeaders(origin),
          ...buildRpCompressionDebugHeaders(),
          ...traceHeaders,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      })
    }

    const payloadText = await upstream.text()
    if (isForumModule) {
      console.info('[openrouter-chat][forum] upstream non-stream payload length', payloadText.length)
    }
    if (!payloadText.trim()) {
      await persistGenerationRoundFailure(resolvedPayload, userId, 'provider returned an empty response body')
      if (isForumModule) {
        console.error('[openrouter-chat][forum] empty upstream body with HTTP 200')
      }
      return new Response(JSON.stringify({ error: '上游返回空响应', code: 'EMPTY_UPSTREAM_BODY' }), {
        status: 502,
        headers: {
          ...buildCorsHeaders(origin),
          ...buildRpCompressionDebugHeaders(),
          'Content-Type': 'application/json',
        },
      })
    }

    let parsedUpstreamPayload: Record<string, unknown> | null = null
    try {
      const rawPayload = JSON.parse(payloadText) as Record<string, unknown>
      const normalizedPayload = normalizeProviderPayload(
        providerResult.protocol,
        rawPayload,
        normalizeModelIdForProvider(resolvedModelId, runtimeProvider.provider),
      )
      parsedUpstreamPayload = assistantPrefillMode === 'assistant-continuation'
        ? restoreAssistantPrefillInPayload(
            normalizedPayload,
            effectiveAssistantPrefill?.content ?? null,
          )
        : normalizedPayload
    } catch {
      parsedUpstreamPayload = null
    }

    if (isForumModule) {
      const extractedContent = parsedUpstreamPayload ? extractOpenRouterContent(parsedUpstreamPayload) : ''
      console.info('[openrouter-chat][forum] non-stream parse summary', {
        hasJsonPayload: Boolean(parsedUpstreamPayload),
        extractedContentLength: extractedContent.length,
      })
      if (!extractedContent) {
        await persistGenerationRoundFailure(resolvedPayload, userId, 'provider response contained no generated text')
        console.error('[openrouter-chat][forum] missing generated text content in provider payload', {
          payloadPreview: payloadText.slice(0, 1000),
        })
        return new Response(
          JSON.stringify({
            error: '模型未返回可用内容',
            code: 'EMPTY_MODEL_CONTENT',
            providerPayload: parsedUpstreamPayload ?? payloadText,
          }),
          {
            status: 502,
            headers: {
              ...buildCorsHeaders(origin),
              ...buildRpCompressionDebugHeaders(),
              'Content-Type': 'application/json',
            },
          },
        )
      }
    }

    const isDev = Deno.env.get('ENV') === 'development' || Deno.env.get('DENO_ENV') === 'development'
    if (isDev && compressionCacheWriteFailed) {
      try {
        const upstreamPayload = (parsedUpstreamPayload ?? JSON.parse(payloadText)) as Record<string, unknown>
        upstreamPayload.debug = {
          ...(typeof upstreamPayload.debug === 'object' && upstreamPayload.debug !== null
            ? (upstreamPayload.debug as Record<string, unknown>)
            : {}),
          cache_write_failed: true,
          cache_write_error_message: compressionCacheWriteErrorMessage,
        }
        return new Response(JSON.stringify(upstreamPayload), {
          status: 200,
          headers: {
            ...buildCorsHeaders(origin),
            ...buildRpCompressionDebugHeaders(),
            ...buildProviderTraceHeaders(providerResult.protocol),
            'Content-Type': 'application/json',
          },
        })
      } catch (error) {
        console.error('failed to append debug payload for compression cache write failure', error)
      }
    }

    if (isForumModule) {
      console.info('[openrouter-chat][forum] forwarding upstream payload to client')
    }

    const clientPayloadText = parsedUpstreamPayload ? JSON.stringify(parsedUpstreamPayload) : payloadText
    await persistGenerationRoundResponse({
      payload: resolvedPayload,
      userId,
      body: clientPayloadText,
      status: 200,
      contentType: 'application/json',
      headers: buildProviderTraceHeaders(providerResult.protocol),
    })
    return new Response(clientPayloadText, {
      status: 200,
      headers: {
        ...buildCorsHeaders(origin),
        ...buildRpCompressionDebugHeaders(),
        ...buildProviderTraceHeaders(providerResult.protocol),
        'Content-Type': 'application/json',
      },
    })
  } catch (error) {
    if (isForumModule) {
      console.error('[openrouter-chat][forum] request failed', error)
    }
    const message = error instanceof Error ? error.message : String(error)
    await persistGenerationRoundFailure(resolvedPayload, userId, message).catch((persistError) => {
      console.warn('[openrouter-chat] failed to persist generation round failure', persistError)
    })
    const status = error instanceof ProviderConfigurationError ? error.status : 500
    return new Response(JSON.stringify({
      error: '聊天请求失败',
      details: message,
      error_type: error instanceof Error ? error.name : typeof error,
    }), {
      status,
      headers: {
        ...buildCorsHeaders(origin),
        'Content-Type': 'application/json',
      },
    })
  }
})
