import type { ReasoningEffort, UserSettings } from '../types'
import { supabase } from '../supabase/client'
import {
  DEFAULT_SNACK_SYSTEM_OVERLAY,
  DEFAULT_SYZYGY_POST_PROMPT,
  DEFAULT_SYZYGY_REPLY_PROMPT,
  DEFAULT_LETTER_REPLY_PROMPT,
  DEFAULT_BUBBLE_CHAT_PROMPT,
  DEFAULT_LOUNGE_SCENE_PROMPT,
  resolveSnackSystemOverlay,
  resolveSyzygyPostPrompt,
  resolveSyzygyReplyPrompt,
  resolveLetterReplyPrompt,
  resolveBubbleChatPrompt,
  resolveLoungeScenePrompt,
} from '../constants/aiOverlays'

type UserSettingsRow = {
  user_id: string
  enabled_models: string[] | null
  default_model: string | null
  memory_extract_model: string | null
  compression_enabled: boolean | null
  compression_trigger_ratio: number | null
  compression_keep_recent_messages: number | null
  compression_refresh_messages: number | null
  chat_summary_max_tokens: number | null
  rp_summary_max_tokens: number | null
  summarizer_model: string | null
  memory_merge_enabled: boolean | null
  memory_auto_extract_enabled: boolean | null
  memory_auto_extract_cooldown_minutes: number | null
  temperature: number | null
  top_p: number | null
  frequency_penalty: number | null
  max_tokens: number | null
  system_prompt: string | null
  snack_system_prompt: string | null
  syzygy_post_system_prompt: string | null
  syzygy_reply_system_prompt: string | null
  letter_reply_system_prompt: string | null
  enable_reasoning: boolean | null
  chat_reasoning_enabled: boolean | null
  rp_reasoning_enabled: boolean | null
  chat_reasoning_effort: string | null
  rp_reasoning_effort: string | null
  bubble_chat_model: string | null
  bubble_chat_system_prompt: string | null
  bubble_chat_max_tokens: number | null
  bubble_chat_temperature: number | null
  lounge_scene_prompt: string | null
  updated_at: string
}

const defaultModel = 'openrouter/auto'

const isMissingMemoryCooldownColumn = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const record = error as Record<string, unknown>
  const text = [record.message, record.details, record.hint, record.code]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
  return /memory_auto_extract_cooldown_minutes|column.*not found|schema cache/i.test(text)
}

const isMissingFrequencyPenaltyColumn = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const record = error as Record<string, unknown>
  const text = [record.message, record.details, record.hint, record.code]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
  return /frequency_penalty|column.*not found|schema cache/i.test(text)
}

const isMissingCompressionRefreshColumn = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const record = error as Record<string, unknown>
  const text = [record.message, record.details, record.hint, record.code]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
  return /compression_refresh_messages|column.*not found|schema cache/i.test(text)
}

const isMissingSummaryBudgetColumns = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const record = error as Record<string, unknown>
  const text = [record.message, record.details, record.hint, record.code]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
  return /chat_summary_max_tokens|rp_summary_max_tokens|column.*not found|schema cache/i.test(text)
}

const REASONING_EFFORTS = new Set<ReasoningEffort>(['auto', 'low', 'medium', 'high', 'xhigh'])

const normalizeReasoningEffort = (value: unknown): ReasoningEffort =>
  typeof value === 'string' && REASONING_EFFORTS.has(value as ReasoningEffort)
    ? value as ReasoningEffort
    : 'auto'

const isMissingReasoningEffortColumn = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const record = error as Record<string, unknown>
  const text = [record.message, record.details, record.hint, record.code]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
  return /chat_reasoning_effort|rp_reasoning_effort|column.*not found|schema cache/i.test(text)
}

const HIGH_THINKING_STORAGE_KEY_PREFIX = 'hamster-high-thinking:'

type HighThinkingLocalSettings = {
  chatHighThinkingEnabled: boolean
  rpHighThinkingEnabled: boolean
}

const readHighThinkingLocalSettings = (userId: string): HighThinkingLocalSettings => {
  if (typeof window === 'undefined') {
    return { chatHighThinkingEnabled: false, rpHighThinkingEnabled: false }
  }
  try {
    const raw = window.localStorage.getItem(`${HIGH_THINKING_STORAGE_KEY_PREFIX}${userId}`)
    if (!raw) {
      return { chatHighThinkingEnabled: false, rpHighThinkingEnabled: false }
    }
    const parsed = JSON.parse(raw) as Partial<HighThinkingLocalSettings>
    return {
      chatHighThinkingEnabled: parsed.chatHighThinkingEnabled === true,
      rpHighThinkingEnabled: parsed.rpHighThinkingEnabled === true,
    }
  } catch {
    return { chatHighThinkingEnabled: false, rpHighThinkingEnabled: false }
  }
}

const clearLegacyHighThinkingLocalSettings = (userId: string) => {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.removeItem(`${HIGH_THINKING_STORAGE_KEY_PREFIX}${userId}`)
  } catch {
    // ignore storage failures
  }
}

export const createDefaultSettings = (userId: string): UserSettings => ({
  userId,
  enabledModels: [defaultModel],
  defaultModel,
  compressionEnabled: true,
  compressionTriggerRatio: 0.65,
  compressionKeepRecentMessages: 20,
  compressionRefreshMessages: 12,
  chatSummaryMaxTokens: 1800,
  rpSummaryMaxTokens: 2800,
  summarizerModel: 'openai/gpt-4o-mini',
  memoryExtractModel: null,
  memoryMergeEnabled: true,
  memoryAutoExtractEnabled: false,
  memoryAutoExtractCooldownMinutes: 15,
  temperature: 0.7,
  topP: 0.9,
  frequencyPenalty: 0,
  maxTokens: 1024,
  systemPrompt: '',
  snackSystemOverlay: DEFAULT_SNACK_SYSTEM_OVERLAY,
  syzygyPostSystemPrompt: DEFAULT_SYZYGY_POST_PROMPT,
  syzygyReplySystemPrompt: DEFAULT_SYZYGY_REPLY_PROMPT,
  letterReplySystemPrompt: DEFAULT_LETTER_REPLY_PROMPT,
  bubbleChatModel: null,
  bubbleChatSystemPrompt: DEFAULT_BUBBLE_CHAT_PROMPT,
  bubbleChatMaxTokens: 200,
  bubbleChatTemperature: 0.8,
  loungeScenePrompt: DEFAULT_LOUNGE_SCENE_PROMPT,
  chatReasoningEnabled: true,
  rpReasoningEnabled: false,
  chatReasoningEffort: 'auto',
  rpReasoningEffort: 'auto',
  updatedAt: new Date().toISOString(),
})

const mapSettingsRow = (row: UserSettingsRow): UserSettings => ({
  userId: row.user_id,
  enabledModels: row.enabled_models ?? [defaultModel],
  defaultModel: row.default_model ?? defaultModel,
  compressionEnabled: row.compression_enabled ?? true,
  compressionTriggerRatio: row.compression_trigger_ratio ?? 0.65,
  compressionKeepRecentMessages: row.compression_keep_recent_messages ?? 20,
  compressionRefreshMessages: row.compression_refresh_messages ?? 12,
  chatSummaryMaxTokens: row.chat_summary_max_tokens ?? 1800,
  rpSummaryMaxTokens: row.rp_summary_max_tokens ?? 2800,
  summarizerModel: row.summarizer_model?.trim() ? row.summarizer_model : null,
  memoryExtractModel: row.memory_extract_model?.trim() ? row.memory_extract_model : null,
  memoryMergeEnabled: row.memory_merge_enabled ?? true,
  memoryAutoExtractEnabled: row.memory_auto_extract_enabled ?? false,
  memoryAutoExtractCooldownMinutes: row.memory_auto_extract_cooldown_minutes ?? 15,
  temperature: row.temperature ?? 0.7,
  topP: row.top_p ?? 0.9,
  frequencyPenalty: row.frequency_penalty ?? 0,
  maxTokens: row.max_tokens ?? 1024,
  systemPrompt: row.system_prompt ?? '',
  snackSystemOverlay: resolveSnackSystemOverlay(row.snack_system_prompt),
  syzygyPostSystemPrompt: resolveSyzygyPostPrompt(row.syzygy_post_system_prompt),
  syzygyReplySystemPrompt: resolveSyzygyReplyPrompt(row.syzygy_reply_system_prompt),
  letterReplySystemPrompt: resolveLetterReplyPrompt(row.letter_reply_system_prompt),
  bubbleChatModel: row.bubble_chat_model?.trim() ? row.bubble_chat_model : null,
  bubbleChatSystemPrompt: resolveBubbleChatPrompt(row.bubble_chat_system_prompt),
  bubbleChatMaxTokens: row.bubble_chat_max_tokens ?? 200,
  bubbleChatTemperature: row.bubble_chat_temperature ?? 0.8,
  loungeScenePrompt: resolveLoungeScenePrompt(row.lounge_scene_prompt),
  chatReasoningEnabled: row.chat_reasoning_enabled ?? row.enable_reasoning ?? true,
  rpReasoningEnabled: row.rp_reasoning_enabled ?? false,
  chatReasoningEffort: normalizeReasoningEffort(row.chat_reasoning_effort),
  rpReasoningEffort: normalizeReasoningEffort(row.rp_reasoning_effort),
  updatedAt: row.updated_at,
})

const migrateLegacyHighThinkingSettings = async (row: UserSettingsRow): Promise<UserSettingsRow> => {
  const legacy = readHighThinkingLocalSettings(row.user_id)
  const nextChatEffort: ReasoningEffort = legacy.chatHighThinkingEnabled
    ? 'high'
    : normalizeReasoningEffort(row.chat_reasoning_effort)
  const nextRpEffort: ReasoningEffort = legacy.rpHighThinkingEnabled
    ? 'high'
    : normalizeReasoningEffort(row.rp_reasoning_effort)

  if (!legacy.chatHighThinkingEnabled && !legacy.rpHighThinkingEnabled) {
    clearLegacyHighThinkingLocalSettings(row.user_id)
    return row
  }
  if (!supabase) {
    return {
      ...row,
      chat_reasoning_effort: nextChatEffort,
      rp_reasoning_effort: nextRpEffort,
    }
  }

  const { error } = await supabase
    .from('user_settings')
    .update({
      chat_reasoning_effort: nextChatEffort,
      rp_reasoning_effort: nextRpEffort,
    })
    .eq('user_id', row.user_id)

  if (error) {
    if (isMissingReasoningEffortColumn(error)) {
      return {
        ...row,
        chat_reasoning_effort: nextChatEffort,
        rp_reasoning_effort: nextRpEffort,
      }
    }
    throw error
  }

  clearLegacyHighThinkingLocalSettings(row.user_id)
  return {
    ...row,
    chat_reasoning_effort: nextChatEffort,
    rp_reasoning_effort: nextRpEffort,
  }
}

export const ensureUserSettings = async (userId: string): Promise<UserSettings> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  let { data, error } = await supabase
    .from('user_settings')
    .select(
      'user_id,enabled_models,default_model,memory_extract_model,compression_enabled,compression_trigger_ratio,compression_keep_recent_messages,compression_refresh_messages,chat_summary_max_tokens,rp_summary_max_tokens,summarizer_model,memory_merge_enabled,memory_auto_extract_enabled,memory_auto_extract_cooldown_minutes,temperature,top_p,frequency_penalty,max_tokens,system_prompt,snack_system_prompt,syzygy_post_system_prompt,syzygy_reply_system_prompt,letter_reply_system_prompt,enable_reasoning,chat_reasoning_enabled,rp_reasoning_enabled,chat_reasoning_effort,rp_reasoning_effort,bubble_chat_model,bubble_chat_system_prompt,bubble_chat_max_tokens,bubble_chat_temperature,lounge_scene_prompt,updated_at',
    )
    .eq('user_id', userId)
    .maybeSingle()
  if (error && isMissingSummaryBudgetColumns(error)) {
    const legacySummaryBudget = await supabase
      .from('user_settings')
      .select(
        'user_id,enabled_models,default_model,memory_extract_model,compression_enabled,compression_trigger_ratio,compression_keep_recent_messages,compression_refresh_messages,summarizer_model,memory_merge_enabled,memory_auto_extract_enabled,memory_auto_extract_cooldown_minutes,temperature,top_p,frequency_penalty,max_tokens,system_prompt,snack_system_prompt,syzygy_post_system_prompt,syzygy_reply_system_prompt,letter_reply_system_prompt,enable_reasoning,chat_reasoning_enabled,rp_reasoning_enabled,chat_reasoning_effort,rp_reasoning_effort,bubble_chat_model,bubble_chat_system_prompt,bubble_chat_max_tokens,bubble_chat_temperature,lounge_scene_prompt,updated_at',
      )
      .eq('user_id', userId)
      .maybeSingle()
    data = legacySummaryBudget.data
      ? ({ ...legacySummaryBudget.data, chat_summary_max_tokens: 1800, rp_summary_max_tokens: 2800 } as typeof data)
      : null
    error = legacySummaryBudget.error
  }
  if (error && isMissingCompressionRefreshColumn(error)) {
    const legacyRefresh = await supabase
      .from('user_settings')
      .select(
        'user_id,enabled_models,default_model,memory_extract_model,compression_enabled,compression_trigger_ratio,compression_keep_recent_messages,chat_summary_max_tokens,rp_summary_max_tokens,summarizer_model,memory_merge_enabled,memory_auto_extract_enabled,memory_auto_extract_cooldown_minutes,temperature,top_p,frequency_penalty,max_tokens,system_prompt,snack_system_prompt,syzygy_post_system_prompt,syzygy_reply_system_prompt,letter_reply_system_prompt,enable_reasoning,chat_reasoning_enabled,rp_reasoning_enabled,chat_reasoning_effort,rp_reasoning_effort,bubble_chat_model,bubble_chat_system_prompt,bubble_chat_max_tokens,bubble_chat_temperature,lounge_scene_prompt,updated_at',
      )
      .eq('user_id', userId)
      .maybeSingle()
    data = legacyRefresh.data
      ? ({ ...legacyRefresh.data, compression_refresh_messages: 12, chat_summary_max_tokens: 1800, rp_summary_max_tokens: 2800 } as typeof data)
      : null
    error = legacyRefresh.error
  }
  if (error && isMissingReasoningEffortColumn(error)) {
    const legacyReasoning = await supabase
      .from('user_settings')
      .select(
        'user_id,enabled_models,default_model,memory_extract_model,compression_enabled,compression_trigger_ratio,compression_keep_recent_messages,summarizer_model,memory_merge_enabled,memory_auto_extract_enabled,memory_auto_extract_cooldown_minutes,temperature,top_p,frequency_penalty,max_tokens,system_prompt,snack_system_prompt,syzygy_post_system_prompt,syzygy_reply_system_prompt,letter_reply_system_prompt,enable_reasoning,chat_reasoning_enabled,rp_reasoning_enabled,bubble_chat_model,bubble_chat_system_prompt,bubble_chat_max_tokens,bubble_chat_temperature,lounge_scene_prompt,updated_at',
      )
      .eq('user_id', userId)
      .maybeSingle()
    data = legacyReasoning.data
      ? ({ ...legacyReasoning.data, compression_refresh_messages: 12, chat_summary_max_tokens: 1800, rp_summary_max_tokens: 2800, chat_reasoning_effort: 'auto', rp_reasoning_effort: 'auto' } as typeof data)
      : null
    error = legacyReasoning.error
  }
  if (error && isMissingMemoryCooldownColumn(error)) {
    const legacyCooldown = await supabase
      .from('user_settings')
      .select(
        'user_id,enabled_models,default_model,memory_extract_model,compression_enabled,compression_trigger_ratio,compression_keep_recent_messages,summarizer_model,memory_merge_enabled,memory_auto_extract_enabled,temperature,top_p,frequency_penalty,max_tokens,system_prompt,snack_system_prompt,syzygy_post_system_prompt,syzygy_reply_system_prompt,letter_reply_system_prompt,enable_reasoning,chat_reasoning_enabled,rp_reasoning_enabled,bubble_chat_model,bubble_chat_system_prompt,bubble_chat_max_tokens,bubble_chat_temperature,lounge_scene_prompt,updated_at',
      )
      .eq('user_id', userId)
      .maybeSingle()
    data = legacyCooldown.data
      ? ({ ...legacyCooldown.data, compression_refresh_messages: 12, chat_summary_max_tokens: 1800, rp_summary_max_tokens: 2800, memory_auto_extract_cooldown_minutes: 15 } as typeof data)
      : null
    error = legacyCooldown.error
  }
  if (error && isMissingFrequencyPenaltyColumn(error)) {
    const legacy = await supabase
      .from('user_settings')
      .select(
        'user_id,enabled_models,default_model,memory_extract_model,compression_enabled,compression_trigger_ratio,compression_keep_recent_messages,summarizer_model,memory_merge_enabled,memory_auto_extract_enabled,temperature,top_p,max_tokens,system_prompt,snack_system_prompt,syzygy_post_system_prompt,syzygy_reply_system_prompt,letter_reply_system_prompt,enable_reasoning,chat_reasoning_enabled,rp_reasoning_enabled,bubble_chat_model,bubble_chat_system_prompt,bubble_chat_max_tokens,bubble_chat_temperature,lounge_scene_prompt,updated_at',
      )
      .eq('user_id', userId)
      .maybeSingle()
    data = legacy.data
      ? ({ ...legacy.data, compression_refresh_messages: 12, chat_summary_max_tokens: 1800, rp_summary_max_tokens: 2800, frequency_penalty: 0, memory_auto_extract_cooldown_minutes: 15 } as typeof data)
      : null
    error = legacy.error
  }
  if (error) {
    throw error
  }
  if (!data) {
    const defaults = createDefaultSettings(userId)
    const now = defaults.updatedAt
    const { data: inserted, error: insertError } = await supabase
      .from('user_settings')
      .insert({
        user_id: defaults.userId,
        enabled_models: defaults.enabledModels,
        default_model: defaults.defaultModel,
        memory_extract_model: defaults.memoryExtractModel,
        compression_enabled: defaults.compressionEnabled,
        compression_trigger_ratio: defaults.compressionTriggerRatio,
        compression_keep_recent_messages: defaults.compressionKeepRecentMessages,
        compression_refresh_messages: defaults.compressionRefreshMessages,
        chat_summary_max_tokens: defaults.chatSummaryMaxTokens,
        rp_summary_max_tokens: defaults.rpSummaryMaxTokens,
        summarizer_model: defaults.summarizerModel,
        memory_merge_enabled: defaults.memoryMergeEnabled,
        memory_auto_extract_enabled: defaults.memoryAutoExtractEnabled,
        memory_auto_extract_cooldown_minutes: defaults.memoryAutoExtractCooldownMinutes,
        temperature: defaults.temperature,
        top_p: defaults.topP,
        frequency_penalty: defaults.frequencyPenalty,
        max_tokens: defaults.maxTokens,
        system_prompt: defaults.systemPrompt,
        snack_system_prompt: defaults.snackSystemOverlay,
        syzygy_post_system_prompt: defaults.syzygyPostSystemPrompt,
        syzygy_reply_system_prompt: defaults.syzygyReplySystemPrompt,
        letter_reply_system_prompt: defaults.letterReplySystemPrompt,
        bubble_chat_model: defaults.bubbleChatModel,
        bubble_chat_system_prompt: defaults.bubbleChatSystemPrompt,
        bubble_chat_max_tokens: defaults.bubbleChatMaxTokens,
        bubble_chat_temperature: defaults.bubbleChatTemperature,
        lounge_scene_prompt: defaults.loungeScenePrompt,
        enable_reasoning: defaults.chatReasoningEnabled,
        chat_reasoning_enabled: defaults.chatReasoningEnabled,
        rp_reasoning_enabled: defaults.rpReasoningEnabled,
        chat_reasoning_effort: defaults.chatReasoningEffort,
        rp_reasoning_effort: defaults.rpReasoningEffort,
        updated_at: now,
      })
      .select(
        'user_id,enabled_models,default_model,memory_extract_model,compression_enabled,compression_trigger_ratio,compression_keep_recent_messages,summarizer_model,memory_merge_enabled,memory_auto_extract_enabled,memory_auto_extract_cooldown_minutes,temperature,top_p,frequency_penalty,max_tokens,system_prompt,snack_system_prompt,syzygy_post_system_prompt,syzygy_reply_system_prompt,letter_reply_system_prompt,enable_reasoning,chat_reasoning_enabled,rp_reasoning_enabled,chat_reasoning_effort,rp_reasoning_effort,bubble_chat_model,bubble_chat_system_prompt,bubble_chat_max_tokens,bubble_chat_temperature,lounge_scene_prompt,updated_at',
      )
      .single()
    if (insertError || !inserted) {
      throw insertError ?? new Error('初始化设置失败')
    }
    const migrated = await migrateLegacyHighThinkingSettings(inserted as UserSettingsRow)
    return mapSettingsRow(migrated)
  }
  const migrated = await migrateLegacyHighThinkingSettings(data as UserSettingsRow)
  return mapSettingsRow(migrated)
}

export const updateUserSettings = async (settings: UserSettings): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      enabled_models: settings.enabledModels,
      default_model: settings.defaultModel,
      memory_extract_model: settings.memoryExtractModel,
      compression_enabled: settings.compressionEnabled,
      compression_trigger_ratio: settings.compressionTriggerRatio,
      compression_keep_recent_messages: settings.compressionKeepRecentMessages,
      compression_refresh_messages: settings.compressionRefreshMessages,
      chat_summary_max_tokens: settings.chatSummaryMaxTokens,
      rp_summary_max_tokens: settings.rpSummaryMaxTokens,
      summarizer_model: settings.summarizerModel,
      memory_merge_enabled: settings.memoryMergeEnabled,
      memory_auto_extract_enabled: settings.memoryAutoExtractEnabled,
      memory_auto_extract_cooldown_minutes: settings.memoryAutoExtractCooldownMinutes,
      temperature: settings.temperature,
      top_p: settings.topP,
      frequency_penalty: settings.frequencyPenalty,
      max_tokens: settings.maxTokens,
      system_prompt: settings.systemPrompt,
      snack_system_prompt: settings.snackSystemOverlay,
      syzygy_post_system_prompt: settings.syzygyPostSystemPrompt,
      syzygy_reply_system_prompt: settings.syzygyReplySystemPrompt,
      letter_reply_system_prompt: settings.letterReplySystemPrompt,
      bubble_chat_model: settings.bubbleChatModel,
      bubble_chat_system_prompt: settings.bubbleChatSystemPrompt,
      bubble_chat_max_tokens: settings.bubbleChatMaxTokens,
      bubble_chat_temperature: settings.bubbleChatTemperature,
      lounge_scene_prompt: settings.loungeScenePrompt,
      enable_reasoning: settings.chatReasoningEnabled,
      chat_reasoning_enabled: settings.chatReasoningEnabled,
      rp_reasoning_enabled: settings.rpReasoningEnabled,
      chat_reasoning_effort: settings.chatReasoningEffort,
      rp_reasoning_effort: settings.rpReasoningEffort,
      updated_at: now,
    })
    .eq('user_id', settings.userId)
  const reasoningEffortColumnsMissing = Boolean(error && isMissingReasoningEffortColumn(error))
  if (error && (reasoningEffortColumnsMissing || isMissingMemoryCooldownColumn(error) || isMissingFrequencyPenaltyColumn(error) || isMissingCompressionRefreshColumn(error) || isMissingSummaryBudgetColumns(error))) {
    const { error: legacyError } = await supabase
      .from('user_settings')
      .update({
        enabled_models: settings.enabledModels,
        default_model: settings.defaultModel,
        memory_extract_model: settings.memoryExtractModel,
        compression_enabled: settings.compressionEnabled,
        compression_trigger_ratio: settings.compressionTriggerRatio,
        compression_keep_recent_messages: settings.compressionKeepRecentMessages,
        summarizer_model: settings.summarizerModel,
        memory_merge_enabled: settings.memoryMergeEnabled,
        memory_auto_extract_enabled: settings.memoryAutoExtractEnabled,
        temperature: settings.temperature,
        top_p: settings.topP,
        max_tokens: settings.maxTokens,
        system_prompt: settings.systemPrompt,
        snack_system_prompt: settings.snackSystemOverlay,
        syzygy_post_system_prompt: settings.syzygyPostSystemPrompt,
        syzygy_reply_system_prompt: settings.syzygyReplySystemPrompt,
        letter_reply_system_prompt: settings.letterReplySystemPrompt,
        bubble_chat_model: settings.bubbleChatModel,
        bubble_chat_system_prompt: settings.bubbleChatSystemPrompt,
        bubble_chat_max_tokens: settings.bubbleChatMaxTokens,
        bubble_chat_temperature: settings.bubbleChatTemperature,
        lounge_scene_prompt: settings.loungeScenePrompt,
        enable_reasoning: settings.chatReasoningEnabled,
        chat_reasoning_enabled: settings.chatReasoningEnabled,
        rp_reasoning_enabled: settings.rpReasoningEnabled,
        updated_at: now,
      })
      .eq('user_id', settings.userId)
    if (legacyError) throw legacyError
    // The legacy write omits effort columns. Do not report a saved High setting
    // unless the actual columns persist the selected values.
    const { data: savedEffort, error: effortError } = await supabase
      .from('user_settings')
      .update({ chat_reasoning_effort: settings.chatReasoningEffort, rp_reasoning_effort: settings.rpReasoningEffort })
      .eq('user_id', settings.userId)
      .select('chat_reasoning_effort,rp_reasoning_effort')
      .single()
    if (effortError || !savedEffort || savedEffort.chat_reasoning_effort !== settings.chatReasoningEffort
      || savedEffort.rp_reasoning_effort !== settings.rpReasoningEffort) {
      throw new Error('思考强度未保存到数据库，请检查数据库字段。')
    }
  } else if (error) {
    throw error
  }
  if (!error) {
    clearLegacyHighThinkingLocalSettings(settings.userId)
  }
}

export const saveSnackSystemPrompt = async (userId: string, value: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      snack_system_prompt: value,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const saveMemoryExtractModel = async (
  userId: string,
  modelId: string | null,
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      memory_extract_model: modelId,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const loadMemoryMergeEnabled = async (userId: string): Promise<boolean> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase
    .from('user_settings')
    .select('memory_merge_enabled')
    .eq('user_id', userId)
    .maybeSingle<{ memory_merge_enabled: boolean | null }>()
  if (error) {
    throw error
  }
  return data?.memory_merge_enabled ?? true
}

export const saveMemoryMergeEnabled = async (userId: string, enabled: boolean): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      memory_merge_enabled: enabled,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const saveMemoryAutoExtractEnabled = async (
  userId: string,
  enabled: boolean,
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      memory_auto_extract_enabled: enabled,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}


export const saveMemoryAutoExtractCooldownMinutes = async (
  userId: string,
  minutes: number,
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const normalized = Math.min(1440, Math.max(1, Math.round(minutes)))
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      memory_auto_extract_cooldown_minutes: normalized,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}


export const saveSyzygyPostSystemPrompt = async (userId: string, value: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      syzygy_post_system_prompt: value,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const saveSyzygyReplySystemPrompt = async (userId: string, value: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      syzygy_reply_system_prompt: value,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}


export const saveLetterReplySystemPrompt = async (userId: string, value: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      letter_reply_system_prompt: value,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const saveLoungeScenePrompt = async (userId: string, value: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      lounge_scene_prompt: value,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const saveBubbleChatSettings = async (
  userId: string,
  values: {
    bubbleChatModel: string | null
    bubbleChatSystemPrompt: string
    bubbleChatMaxTokens: number
    bubbleChatTemperature: number
  },
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_settings')
    .update({
      bubble_chat_model: values.bubbleChatModel,
      bubble_chat_system_prompt: values.bubbleChatSystemPrompt,
      bubble_chat_max_tokens: values.bubbleChatMaxTokens,
      bubble_chat_temperature: values.bubbleChatTemperature,
      updated_at: now,
    })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}
