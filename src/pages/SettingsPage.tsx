import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import ConfirmDialog from '../components/ConfirmDialog'
import EmbeddingSettingsPanel from '../components/EmbeddingSettingsPanel'
import WebSearchSettingsPanel from '../components/WebSearchSettingsPanel'
import WeReadSettingsPanel from '../components/WeReadSettingsPanel'
import ExternalMcpSettingsPanel from '../components/ExternalMcpSettingsPanel'
import PluginHostSettingsPanel from '../components/PluginHostSettingsPanel'
import DataUsageSettingsPanel from '../components/DataUsageSettingsPanel'
import AppUpdateSettingsPanel from '../components/AppUpdateSettingsPanel'
import TtsSettingsPanel from '../components/TtsSettingsPanel'
import RoleProviderQuickAdd from '../components/RoleProviderQuickAdd'
import WorkflowInstructionSettingsPanel from '../components/WorkflowInstructionSettingsPanel'
import type { ReasoningEffort, UserSettings } from '../types'
import { supabase, supabasePublicConfig } from '../supabase/client'
import {
  DEFAULT_SNACK_SYSTEM_OVERLAY,
  DEFAULT_SYZYGY_POST_PROMPT,
  DEFAULT_SYZYGY_REPLY_PROMPT,
  DEFAULT_LETTER_REPLY_PROMPT,
  DEFAULT_BUBBLE_CHAT_PROMPT,
  resolveSnackSystemOverlay,
  resolveSyzygyPostPrompt,
  resolveSyzygyReplyPrompt,
  resolveLetterReplyPrompt,
  resolveBubbleChatPrompt,
} from '../constants/aiOverlays'
import './SettingsPage.css'
import {
  disablePushOnCurrentDevice,
  enablePushOnCurrentDevice,
  getExistingPushSubscription,
  getPushSupportStatus,
  type NotificationPermissionState,
} from '../lib/pushNotifications'
import {
  createLlmProvider,
  deleteProviderAndModels,
  disableModelForProvider,
  enableModelForProvider,
  fetchEnabledModelsForProvider,
  fetchEnabledModelsWithProviders,
  fetchLlmProviders,
  fetchProviderDependencyReport,
  fetchProviderTrash,
  isValidProviderBaseUrl,
  purgeProviderTrash,
  restoreProviderFromTrash,
  stopUsingProvider,
  type LlmProvider,
  type ProviderDependencyReport,
  type ProviderTrashEntry,
  setActiveProvider,
  setProviderRelayShieldMode,
  setDefaultModelForProvider,
  updateModelMetadataForProvider,
  updateModelContextStrategy,
  updateLlmProvider,
  type EnabledModelRecord,
} from '../storage/llmProviders'
import {
  fetchImageGenerationSettings,
  saveImageGenerationSettings,
  normalizeImageProtocolOptions,
  type ImageProtocolPreference,
} from '../storage/imageGenerationSettings'
import { fetchModelRoleSetting, saveModelRoleSetting } from '../storage/modelRoleSettings'
import { describeError } from '../utils/errorDetails'

const REASONING_EFFORT_OPTIONS: Array<{ value: ReasoningEffort; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
  { value: 'xhigh', label: 'XHigh' },
]

type OpenRouterModel = {
  id: string
  name?: string
  context_length?: number | null
  capabilities?: Record<string, boolean>
}

const SETTINGS_CACHE_TTL_MS = 5 * 60 * 1000
const settingsProviderCache = new Map<string, { rows: LlmProvider[]; fetchedAt: number }>()
const settingsModelCatalogCache = new Map<string, { models: OpenRouterModel[]; fetchedAt: number }>()

const isFreshSettingsCache = (fetchedAt: number) => Date.now() - fetchedAt < SETTINGS_CACHE_TTL_MS
const invalidateSettingsProviderCache = (userId: string | null | undefined) => {
  if (userId) settingsProviderCache.delete(userId)
}

type VisionDiagnosticResult = {
  mode?: string
  ok?: boolean
  error?: string
  role?: { configured?: boolean; providerId?: string | null; modelId?: string | null }
  provider?: { loaded?: boolean; name?: string | null; baseUrl?: string | null; error?: string | null }
  model?: { enabled?: boolean; visionCapable?: boolean; capabilities?: Record<string, boolean> }
  asset?: { found?: boolean; id?: string | null; filename?: string | null; signedAndAttached?: boolean; delivery?: string | null; error?: string | null }
  upstream?: { attempted?: boolean; status?: number | null; protocol?: string | null; url?: string | null; error?: string | null; observationPreview?: string | null }
}

type ImageDiagnosticResult = {
  mode?: string
  ok?: boolean
  error?: string
  settings?: {
    enabled?: boolean
    providerId?: string | null
    modelId?: string | null
    protocol?: ImageProtocolPreference
    aspectRatio?: string
    source?: string
  }
  provider?: {
    loaded?: boolean
    name?: string | null
    baseUrl?: string | null
    error?: string | null
  }
  upstream?: {
    attempted?: boolean
    status?: number | null
    protocol?: string | null
    endpoint?: string | null
    contentType?: string | null
    mediaType?: string | null
    byteLength?: number | null
    parsed?: boolean
    parseKind?: string | null
    validationOnly?: boolean
    savedAsset?: boolean
    bodyPreview?: string | null
    error?: string | null
  }
}

type ProviderModelOption = {
  id: string
  modelId: string
  displayName: string
  capabilities: Record<string, boolean>
}

const mergeProviderModelOptions = (
  providerId: string,
  enabled: EnabledModelRecord[],
  catalog: OpenRouterModel[],
): ProviderModelOption[] => {
  if (!providerId) return []
  const byId = new Map<string, ProviderModelOption>()
  for (const model of enabled) {
    if (model.providerId !== providerId) continue
    byId.set(model.modelId, {
      id: `enabled:${model.id}`,
      modelId: model.modelId,
      displayName: model.displayName || model.modelId,
      capabilities: model.capabilities || {},
    })
  }
  for (const model of catalog) {
    const existing = byId.get(model.id)
    byId.set(model.id, {
      id: existing?.id ?? `catalog:${providerId}:${model.id}`,
      modelId: model.id,
      displayName: model.name || existing?.displayName || model.id,
      capabilities: { ...(existing?.capabilities || {}), ...(model.capabilities || {}) },
    })
  }
  return Array.from(byId.values())
}

type AutoLetterMode = 'off' | 'fixed' | 'random'

type AutoLetterConfigRow = {
  user_id: string
  enabled: boolean
  t2_mode: AutoLetterMode
  t2_interval_hours: number
  t2_daily_limit: number
  t2_random_probability: number
  active_hour_start: number
  active_hour_end: number
}

type SpecialDateRow = {
  id: string
  month: number
  day: number
  label: string
  enabled: boolean
}

type SpecialDateDraft = {
  id: string
  month: string
  day: string
  label: string
  enabled: boolean
  isNew?: boolean
}

type PushSubscriptionState = {
  supportStatus: ReturnType<typeof getPushSupportStatus>
  subscribed: boolean
  endpoint: string | null
  loading: boolean
  actionStatus: 'idle' | 'saving' | 'saved' | 'error'
  error: string | null
}

type SettingsPageProps = {
  user: User | null
  settings: UserSettings | null
  ready: boolean
  onSaveSettings: (nextSettings: UserSettings) => Promise<void>
  onSaveMemoryExtractModel: (modelId: string | null) => Promise<void>
  onSaveSnackSystemPrompt: (value: string) => Promise<void>
  onSaveSyzygyPostPrompt: (value: string) => Promise<void>
  onSaveSyzygyReplyPrompt: (value: string) => Promise<void>
  onSaveLetterReplyPrompt: (value: string) => Promise<void>
  onSaveBubbleChatSettings: (values: {
    bubbleChatModel: string | null
    bubbleChatSystemPrompt: string
    bubbleChatMaxTokens: number
    bubbleChatTemperature: number
  }) => Promise<void>
  displayMode: 'phone' | 'game'
  onDisplayModeChange: (mode: 'phone' | 'game') => void
}

const defaultModelId = 'openrouter/auto'
const MAX_OUTPUT_TOKENS_HARD_LIMIT = 262144

const providerInternalNameBase = (displayName: string, baseUrl: string) => {
  const displaySlug = displayName
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (displaySlug) return displaySlug

  try {
    const url = new URL(baseUrl.trim())
    const hostSlug = url.hostname
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
    if (hostSlug) return hostSlug
  } catch {
    // Base URL validation below will surface the real URL error.
  }

  return 'provider'
}

const uniqueProviderInternalName = (base: string, existingNames: Iterable<string>) => {
  const used = new Set(Array.from(existingNames, (name) => name.trim().toLowerCase()).filter(Boolean))
  const normalized = base.trim().toLowerCase() || 'provider'
  if (!used.has(normalized)) return normalized
  let suffix = 2
  while (used.has(`${normalized}_${suffix}`)) suffix += 1
  return `${normalized}_${suffix}`
}

const SETTINGS_LAST_SECTION_STORAGE_KEY = 'veyr.settings.last-section.v1'
const SETTINGS_SECTION_KEYS = [
  'display-mode',
  'auto-letter',
  'models',
  'function-media',
  'generation',
  'reasoning',
  'compression',
  'workflow-instructions',
  'fallback-prompt',
  'snack',
  'syzygy',
  'letter',
  'bubble-chat',
] as const

type SettingsSectionKey = (typeof SETTINGS_SECTION_KEYS)[number]

const readLastSettingsSection = (): SettingsSectionKey | null => {
  if (typeof window === 'undefined') return null
  const value = window.localStorage.getItem(SETTINGS_LAST_SECTION_STORAGE_KEY)
  return SETTINGS_SECTION_KEYS.includes(value as SettingsSectionKey)
    ? value as SettingsSectionKey
    : null
}

const rememberSettingsSection = (key: SettingsSectionKey) => {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(SETTINGS_LAST_SECTION_STORAGE_KEY, key)
}

const settingsSectionElementId = (key: SettingsSectionKey) => `settings-section-${key}`

const SettingsPage = ({
  user,
  settings,
  ready,
  onSaveSettings,
  onSaveMemoryExtractModel,
  onSaveSnackSystemPrompt,
  onSaveSyzygyPostPrompt,
  onSaveSyzygyReplyPrompt,
  onSaveLetterReplyPrompt,
  onSaveBubbleChatSettings,
  displayMode,
  onDisplayModeChange,
}: SettingsPageProps) => {
  const navigate = useNavigate()
  const [searchTerm, setSearchTerm] = useState('')
  const [catalog, setCatalog] = useState<OpenRouterModel[]>([])
  const [catalogStatus, setCatalogStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [pendingDisable, setPendingDisable] = useState<{ providerId: string; modelId: string } | null>(null)
  const [temperatureInput, setTemperatureInput] = useState('')
  const [topPInput, setTopPInput] = useState('')
  const [frequencyPenaltyInput, setFrequencyPenaltyInput] = useState('')
  const [maxTokensInput, setMaxTokensInput] = useState('')
  const [contextOverrideInput, setContextOverrideInput] = useState('')
  const [contextModeDraft, setContextModeDraft] = useState<'auto' | 'max' | 'custom'>('auto')
  const [contextSaveStatus, setContextSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [contextSaveError, setContextSaveError] = useState<string | null>(null)
  const [enabledModelLoadError, setEnabledModelLoadError] = useState<string | null>(null)
  const [enabledModelLoadPending, setEnabledModelLoadPending] = useState(false)
  const [compressionEnabled, setCompressionEnabled] = useState(true)
  const [compressionRatioInput, setCompressionRatioInput] = useState('0.65')
  const [compressionKeepRecentInput, setCompressionKeepRecentInput] = useState('20')
  const [compressionRefreshMessagesInput, setCompressionRefreshMessagesInput] = useState('12')
  const [chatSummaryMaxTokensInput, setChatSummaryMaxTokensInput] = useState('1800')
  const [rpSummaryMaxTokensInput, setRpSummaryMaxTokensInput] = useState('2800')
  const [draftSummarizerModel, setDraftSummarizerModel] = useState<string | null>(null)
  const [lastSettingsSection] = useState<SettingsSectionKey | null>(() => readLastSettingsSection())
  const [displayModeSectionExpanded, setDisplayModeSectionExpanded] = useState(() => lastSettingsSection === 'display-mode')
  const [modelSectionExpanded, setModelSectionExpanded] = useState(() => lastSettingsSection === 'models')
  const [functionModelSectionExpanded, setFunctionModelSectionExpanded] = useState(() => lastSettingsSection === 'function-media')
  const [generationSectionExpanded, setGenerationSectionExpanded] = useState(() => lastSettingsSection === 'generation')
  const [reasoningSectionExpanded, setReasoningSectionExpanded] = useState(() => lastSettingsSection === 'reasoning')
  const [compressionSectionExpanded, setCompressionSectionExpanded] = useState(() => lastSettingsSection === 'compression')
  const [workflowInstructionsSectionExpanded, setWorkflowInstructionsSectionExpanded] = useState(() => lastSettingsSection === 'workflow-instructions')
  const [systemPromptSectionExpanded, setSystemPromptSectionExpanded] = useState(() => lastSettingsSection === 'fallback-prompt')
  const [draftEnabledModels, setDraftEnabledModels] = useState<string[]>([])
  const [enabledModelRecords, setEnabledModelRecords] = useState<EnabledModelRecord[]>([])
  const [draftDefaultModel, setDraftDefaultModel] = useState(defaultModelId)
  const [draftChatReasoning, setDraftChatReasoning] = useState(true)
  const [draftRpReasoning, setDraftRpReasoning] = useState(false)
  const [draftChatReasoningEffort, setDraftChatReasoningEffort] = useState<ReasoningEffort>('auto')
  const [draftRpReasoningEffort, setDraftRpReasoningEffort] = useState<ReasoningEffort>('auto')
  const [draftMemoryExtractModel, setDraftMemoryExtractModel] = useState<string | null>(null)
  const [modelStatus, setModelStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [modelError, setModelError] = useState<string | null>(null)
  const [generationStatus, setGenerationStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [reasoningStatus, setReasoningStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [reasoningError, setReasoningError] = useState<string | null>(null)
  const [extractModelStatus, setExtractModelStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [extractModelError, setExtractModelError] = useState<string | null>(null)
  const [draftSystemPrompt, setDraftSystemPrompt] = useState('')
  const [systemPromptStatus, setSystemPromptStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [draftSnackSystemPrompt, setDraftSnackSystemPrompt] = useState('')
  const [snackOverlayStatus, setSnackOverlayStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [draftSyzygyPostPrompt, setDraftSyzygyPostPrompt] = useState(DEFAULT_SYZYGY_POST_PROMPT)
  const [draftSyzygyReplyPrompt, setDraftSyzygyReplyPrompt] = useState(DEFAULT_SYZYGY_REPLY_PROMPT)
  const [syzygyPostStatus, setSyzygyPostStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [syzygyReplyStatus, setSyzygyReplyStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [draftLetterReplyPrompt, setDraftLetterReplyPrompt] = useState(DEFAULT_LETTER_REPLY_PROMPT)
  const [letterReplyStatus, setLetterReplyStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [showUnsavedPromptDialog, setShowUnsavedPromptDialog] = useState(false)
  const [snackSectionExpanded, setSnackSectionExpanded] = useState(() => lastSettingsSection === 'snack')
  const [syzygySectionExpanded, setSyzygySectionExpanded] = useState(() => lastSettingsSection === 'syzygy')
  const [letterSectionExpanded, setLetterSectionExpanded] = useState(() => lastSettingsSection === 'letter')
  const [bubbleChatSectionExpanded, setBubbleChatSectionExpanded] = useState(() => lastSettingsSection === 'bubble-chat')
  const [autoLetterSectionExpanded, setAutoLetterSectionExpanded] = useState(() => lastSettingsSection === 'auto-letter')
  const restoredSettingsSectionRef = useRef(false)

  const toggleSettingsSection = useCallback((
    key: SettingsSectionKey,
    setter: Dispatch<SetStateAction<boolean>>,
  ) => {
    setter((current) => {
      const next = !current
      if (next) rememberSettingsSection(key)
      return next
    })
  }, [])

  const openSettingsSection = useCallback((key: SettingsSectionKey) => {
    switch (key) {
      case 'display-mode': setDisplayModeSectionExpanded(true); break
      case 'auto-letter': setAutoLetterSectionExpanded(true); break
      case 'models': setModelSectionExpanded(true); break
      case 'function-media': setFunctionModelSectionExpanded(true); break
      case 'generation': setGenerationSectionExpanded(true); break
      case 'reasoning': setReasoningSectionExpanded(true); break
      case 'compression': setCompressionSectionExpanded(true); break
      case 'workflow-instructions': setWorkflowInstructionsSectionExpanded(true); break
      case 'fallback-prompt': setSystemPromptSectionExpanded(true); break
      case 'snack': setSnackSectionExpanded(true); break
      case 'syzygy': setSyzygySectionExpanded(true); break
      case 'letter': setLetterSectionExpanded(true); break
      case 'bubble-chat': setBubbleChatSectionExpanded(true); break
    }
    rememberSettingsSection(key)
    window.requestAnimationFrame(() => {
      document.getElementById(settingsSectionElementId(key))?.scrollIntoView({
        block: 'start',
        behavior: 'auto',
      })
    })
  }, [])

  useEffect(() => {
    if (!ready || !settings || !lastSettingsSection || restoredSettingsSectionRef.current) return
    restoredSettingsSectionRef.current = true
    window.requestAnimationFrame(() => {
      document.getElementById(settingsSectionElementId(lastSettingsSection))?.scrollIntoView({
        block: 'start',
        behavior: 'auto',
      })
    })
  }, [lastSettingsSection, ready, settings])

  const [draftBubbleChatModel, setDraftBubbleChatModel] = useState<string | null>(null)
  const [draftBubbleChatPrompt, setDraftBubbleChatPrompt] = useState(DEFAULT_BUBBLE_CHAT_PROMPT)
  const [draftBubbleChatMaxTokensInput, setDraftBubbleChatMaxTokensInput] = useState('200')
  const [draftBubbleChatTemperatureInput, setDraftBubbleChatTemperatureInput] = useState('0.8')
  const [bubbleChatStatus, setBubbleChatStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [autoLetterLoading, setAutoLetterLoading] = useState(true)
  const [autoLetterLoadError, setAutoLetterLoadError] = useState<string | null>(null)
  const [autoLetterConfig, setAutoLetterConfig] = useState<AutoLetterConfigRow | null>(null)
  const [autoLetterStatus, setAutoLetterStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [autoLetterError, setAutoLetterError] = useState<string | null>(null)
  const [specialDateDrafts, setSpecialDateDrafts] = useState<SpecialDateDraft[]>([])
  const [specialDatesStatus, setSpecialDatesStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [specialDatesError, setSpecialDatesError] = useState<string | null>(null)
  const [pushState, setPushState] = useState<PushSubscriptionState>({
    supportStatus: getPushSupportStatus(),
    subscribed: false,
    endpoint: null,
    loading: false,
    actionStatus: 'idle',
    error: null,
  })
  const [providers, setProviders] = useState<LlmProvider[]>([])
  const [providerStatus, setProviderStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [providerError, setProviderError] = useState<string | null>(null)
  const [newProviderName, setNewProviderName] = useState('')
  const [newProviderDisplayName, setNewProviderDisplayName] = useState('')
  const [newProviderBaseUrl, setNewProviderBaseUrl] = useState('')
  const [newProviderApiKey, setNewProviderApiKey] = useState('')
  const [showNewProviderApiKey, setShowNewProviderApiKey] = useState(false)
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null)
  const [editProviderDisplayName, setEditProviderDisplayName] = useState('')
  const [editProviderBaseUrl, setEditProviderBaseUrl] = useState('')
  const [editProviderApiKey, setEditProviderApiKey] = useState('')
  const [showEditProviderApiKey, setShowEditProviderApiKey] = useState(false)
  const [pendingDeleteProviderId, setPendingDeleteProviderId] = useState<string | null>(null)
  const [pendingDetachProviderId, setPendingDetachProviderId] = useState<string | null>(null)
  const [pendingPurgeTrashId, setPendingPurgeTrashId] = useState<string | null>(null)
  const [providerDependencyReport, setProviderDependencyReport] = useState<ProviderDependencyReport | null>(null)
  const [providerDependencyLoading, setProviderDependencyLoading] = useState(false)
  const [providerTrash, setProviderTrash] = useState<ProviderTrashEntry[]>([])
  const [providerTrashLoading, setProviderTrashLoading] = useState(false)
  const [providerSafetyNotice, setProviderSafetyNotice] = useState<string | null>(null)
  const [allEnabledModels, setAllEnabledModels] = useState<EnabledModelRecord[]>([])
  const [roleProviderCatalogs, setRoleProviderCatalogs] = useState<Record<string, OpenRouterModel[]>>({})
  const [manualModelId, setManualModelId] = useState('')
  const [visionProviderId, setVisionProviderId] = useState('')
  const [visionModelId, setVisionModelId] = useState('')
  const [visionStatus, setVisionStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [visionDiagnosticStatus, setVisionDiagnosticStatus] = useState<'idle' | 'testing' | 'done' | 'error'>('idle')
  const [visionDiagnostic, setVisionDiagnostic] = useState<VisionDiagnosticResult | null>(null)
  const [visionError, setVisionError] = useState<string | null>(null)
  const [summarizerProviderId, setSummarizerProviderId] = useState('')
  const [memoryExtractProviderId, setMemoryExtractProviderId] = useState('')
  const [imageSettingsLoaded, setImageSettingsLoaded] = useState(false)
  const [imageSettingsOwner, setImageSettingsOwner] = useState<string | null>(null)
  const [imageSettingsRetry, setImageSettingsRetry] = useState(0)
  const needsImageSettings = functionModelSectionExpanded || generationSectionExpanded
  const imageSettingsUserId = user?.id ?? null
  const imageSettingsReady = imageSettingsLoaded && imageSettingsOwner === imageSettingsUserId
  const [imageEnabled, setImageEnabled] = useState(false)
  const [imageProviderId, setImageProviderId] = useState('')
  const [imageModelId, setImageModelId] = useState('')
  const [imageProtocol, setImageProtocol] = useState<ImageProtocolPreference>('auto')
  const [imageProtocolOptionsText, setImageProtocolOptionsText] = useState('{}')
  const [imageAspectRatio, setImageAspectRatio] = useState('1:1')
  const [imageAllowAutoTool, setImageAllowAutoTool] = useState(true)
  const [imageMaxReferences, setImageMaxReferences] = useState(3)
  const [imageSettingsStatus, setImageSettingsStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [imageSettingsError, setImageSettingsError] = useState<string | null>(null)
  const [imageDiagnosticStatus, setImageDiagnosticStatus] = useState<'idle' | 'testing' | 'done' | 'error'>('idle')
  const [imageDiagnostic, setImageDiagnostic] = useState<ImageDiagnosticResult | null>(null)
  const pendingProviderSafetyId = pendingDetachProviderId ?? pendingDeleteProviderId
  const pendingProviderSafety = useMemo(
    () => providers.find((provider) => provider.id === pendingProviderSafetyId) ?? null,
    [pendingProviderSafetyId, providers],
  )
  const pendingPurgeTrash = useMemo(
    () => providerTrash.find((entry) => entry.id === pendingPurgeTrashId) ?? null,
    [pendingPurgeTrashId, providerTrash],
  )
  const pendingProviderLocalUses = useMemo(() => {
    if (!pendingProviderSafetyId) return []
    const uses: string[] = []
    if (providers.some((provider) => provider.id === pendingProviderSafetyId && provider.active)) uses.push('当前聊天')
    if (visionProviderId === pendingProviderSafetyId) uses.push('识图')
    if (imageProviderId === pendingProviderSafetyId) uses.push('生图')
    if (summarizerProviderId === pendingProviderSafetyId) uses.push('摘要')
    if (memoryExtractProviderId === pendingProviderSafetyId) uses.push('记忆抽取')
    return uses
  }, [
    pendingProviderSafetyId,
    providers,
    visionProviderId,
    imageProviderId,
    summarizerProviderId,
    memoryExtractProviderId,
  ])
  const pendingProviderUses = useMemo(() => {
    const uses = [...pendingProviderLocalUses]
    if (providerDependencyReport?.embeddingProfiles) uses.push(`Embedding ×${providerDependencyReport.embeddingProfiles}`)
    if (providerDependencyReport?.enabledModels) uses.push(`已启用模型 ×${providerDependencyReport.enabledModels}`)
    return [...new Set(uses)]
  }, [pendingProviderLocalUses, providerDependencyReport])
  const [errors, setErrors] = useState<{ temperature?: string; topP?: string; frequencyPenalty?: string; maxTokens?: string; compressionRatio?: string; compressionKeepRecent?: string; compressionRefreshMessages?: string; chatSummaryMaxTokens?: string; rpSummaryMaxTokens?: string }>(
    {},
  )
  const pendingNavigationRef = useRef<null | (() => void)>(null)

  useEffect(() => {
    document.documentElement.classList.add('settings-page-active')
    document.body.classList.add('settings-page-active')
    document.body.classList.remove('chat-page-active')

    return () => {
      document.documentElement.classList.remove('settings-page-active')
      document.body.classList.remove('settings-page-active')
    }
  }, [])

  useEffect(() => {
    if (!settings) {
      return
    }
    const timer = window.setTimeout(() => {
      setTemperatureInput(settings.temperature.toString())
      setTopPInput(settings.topP.toString())
      setFrequencyPenaltyInput(settings.frequencyPenalty.toString())
      setMaxTokensInput(settings.maxTokens.toString())
      setCompressionEnabled(settings.compressionEnabled)
      setCompressionRatioInput(settings.compressionTriggerRatio.toString())
      setCompressionKeepRecentInput(settings.compressionKeepRecentMessages.toString())
      setCompressionRefreshMessagesInput(settings.compressionRefreshMessages.toString())
      setChatSummaryMaxTokensInput(settings.chatSummaryMaxTokens.toString())
      setRpSummaryMaxTokensInput(settings.rpSummaryMaxTokens.toString())
      setDraftSummarizerModel(settings.summarizerModel)
      setDraftMemoryExtractModel(settings.memoryExtractModel)
      setDraftChatReasoning(settings.chatReasoningEnabled)
      setDraftRpReasoning(settings.rpReasoningEnabled)
      setDraftChatReasoningEffort(settings.chatReasoningEffort)
      setDraftRpReasoningEffort(settings.rpReasoningEffort)
    }, 0)
    return () => {
      window.clearTimeout(timer)
    }
  }, [settings])

  useEffect(() => {
    if (!settings) {
      return
    }
    const timer = window.setTimeout(() => {
      setDraftSnackSystemPrompt(resolveSnackSystemOverlay(settings.snackSystemOverlay))
    }, 0)
    return () => {
      window.clearTimeout(timer)
    }
  }, [settings])

  useEffect(() => {
    if (!settings) {
      return
    }
    const timer = window.setTimeout(() => {
      setDraftSystemPrompt(settings.systemPrompt)
    }, 0)
    return () => {
      window.clearTimeout(timer)
    }
  }, [settings])

  useEffect(() => {
    if (!settings) {
      return
    }
    const timer = window.setTimeout(() => {
      setDraftSyzygyPostPrompt(resolveSyzygyPostPrompt(settings.syzygyPostSystemPrompt))
      setDraftSyzygyReplyPrompt(resolveSyzygyReplyPrompt(settings.syzygyReplySystemPrompt))
      setDraftLetterReplyPrompt(resolveLetterReplyPrompt(settings.letterReplySystemPrompt))
      setDraftBubbleChatModel(settings.bubbleChatModel)
      setDraftBubbleChatPrompt(resolveBubbleChatPrompt(settings.bubbleChatSystemPrompt))
      setDraftBubbleChatMaxTokensInput(settings.bubbleChatMaxTokens.toString())
      setDraftBubbleChatTemperatureInput(settings.bubbleChatTemperature.toString())
    }, 0)
    return () => {
      window.clearTimeout(timer)
    }
  }, [settings])

  useEffect(() => {
    if (!autoLetterSectionExpanded) {
      setAutoLetterLoading(false)
      return
    }
    if (!user || !supabase) {
      setAutoLetterLoading(false)
      setAutoLetterConfig(null)
      setSpecialDateDrafts([])
      return
    }
    const client = supabase
    let active = true

    const mapConfigRow = (row: Partial<AutoLetterConfigRow> | null | undefined): AutoLetterConfigRow => ({
      user_id: user.id,
      enabled: Boolean(row?.enabled),
      t2_mode:
        row?.t2_mode === 'fixed' || row?.t2_mode === 'random' || row?.t2_mode === 'off'
          ? row.t2_mode
          : 'off',
      t2_interval_hours:
        typeof row?.t2_interval_hours === 'number' && Number.isFinite(row.t2_interval_hours) && row.t2_interval_hours > 0
          ? Math.trunc(row.t2_interval_hours)
          : 24,
      t2_daily_limit:
        typeof row?.t2_daily_limit === 'number' && Number.isFinite(row.t2_daily_limit) && row.t2_daily_limit >= 0
          ? Math.trunc(row.t2_daily_limit)
          : 1,
      t2_random_probability:
        typeof row?.t2_random_probability === 'number' && Number.isFinite(row.t2_random_probability)
          ? Math.min(1, Math.max(0, row.t2_random_probability))
          : 0.5,
      active_hour_start:
        typeof row?.active_hour_start === 'number' && Number.isFinite(row.active_hour_start) && row.active_hour_start >= 0 && row.active_hour_start <= 23
          ? Math.trunc(row.active_hour_start)
          : 0,
      active_hour_end:
        typeof row?.active_hour_end === 'number' && Number.isFinite(row.active_hour_end) && row.active_hour_end >= 0 && row.active_hour_end <= 23
          ? Math.trunc(row.active_hour_end)
          : 23,
    })

    const mapSpecialDateDraft = (row: SpecialDateRow): SpecialDateDraft => ({
      id: row.id,
      month: row.month.toString(),
      day: row.day.toString(),
      label: row.label,
      enabled: row.enabled,
    })

    const readAutoLetterConfig = async () => {
      const selectColumns = 'user_id,enabled,t2_mode,t2_interval_hours,t2_daily_limit,t2_random_probability,active_hour_start,active_hour_end'
      const { data: existing, error: fetchError } = await client
        .from('auto_letter_config')
        .select(selectColumns)
        .eq('user_id', user.id)
        .maybeSingle()
      if (fetchError) {
        throw fetchError
      }
      return mapConfigRow(existing as Partial<AutoLetterConfigRow> | null)
    }

    const loadAutoLetterData = async () => {
      setAutoLetterLoading(true)
      setAutoLetterLoadError(null)
      try {
        const [configRow, specialDatesResult] = await Promise.all([
          readAutoLetterConfig(),
          client
            .from('special_dates')
            .select('id,month,day,label,enabled')
            .eq('user_id', user.id)
            .order('month', { ascending: true })
            .order('day', { ascending: true })
            .order('label', { ascending: true }),
        ])
        if (!active) {
          return
        }
        if (specialDatesResult.error) {
          throw specialDatesResult.error
        }
        setAutoLetterConfig(configRow)
        setSpecialDateDrafts(((specialDatesResult.data ?? []) as SpecialDateRow[]).map(mapSpecialDateDraft))
      } catch (error) {
        console.warn('加载 Auto Letter 设置失败', error)
        if (!active) {
          return
        }
        setAutoLetterLoadError('加载 Auto Letter 设置失败，请稍后重试。')
      } finally {
        if (active) {
          setAutoLetterLoading(false)
        }
      }
    }

    void loadAutoLetterData()
    return () => {
      active = false
    }
  }, [autoLetterSectionExpanded, user])

  useEffect(() => {
    if ((!syzygySectionExpanded && !letterSectionExpanded) || !user || !supabase) {
      return
    }
    const client = supabase
    let active = true
    const loadSyzygyPrompts = async () => {
      try {
        const { data, error } = await client
          .from('user_settings')
          .select('syzygy_post_system_prompt,syzygy_reply_system_prompt,letter_reply_system_prompt')
          .eq('user_id', user.id)
          .maybeSingle()
        if (!active || error) {
          return
        }
        setDraftSyzygyPostPrompt(resolveSyzygyPostPrompt(data?.syzygy_post_system_prompt))
        setDraftSyzygyReplyPrompt(resolveSyzygyReplyPrompt(data?.syzygy_reply_system_prompt))
        setDraftLetterReplyPrompt(resolveLetterReplyPrompt(data?.letter_reply_system_prompt))
      } catch {
        // ignore and keep local fallback
      }
    }
    void loadSyzygyPrompts()
    return () => {
      active = false
    }
  }, [letterSectionExpanded, syzygySectionExpanded, user])

  useEffect(() => {
    if ((!modelSectionExpanded && !functionModelSectionExpanded && !generationSectionExpanded) || !user) {
      return
    }
    let active = true
    const cachedProviders = settingsProviderCache.get(user.id)
    if (cachedProviders && isFreshSettingsCache(cachedProviders.fetchedAt)) {
      setProviders(cachedProviders.rows)
      return () => {
        active = false
      }
    }
    const loadProviders = async () => {
      try {
        const rows = await fetchLlmProviders(user.id)
        if (!active) {
          return
        }
        settingsProviderCache.set(user.id, { rows, fetchedAt: Date.now() })
        setProviders(rows)
      } catch (error) {
        if (!active) {
          return
        }
        console.warn('加载 Provider 失败', error)
        setProviderError('加载 Provider 失败')
      }
    }
    void loadProviders()
    return () => {
      active = false
    }
  }, [functionModelSectionExpanded, generationSectionExpanded, modelSectionExpanded, user])

  useEffect(() => {
    if (!modelSectionExpanded || !user) {
      setProviderTrash([])
      return
    }
    let active = true
    setProviderTrashLoading(true)
    void fetchProviderTrash(user.id)
      .then((rows) => {
        if (active) setProviderTrash(rows)
      })
      .catch((error) => {
        // Keep Settings usable while an additive migration is still propagating.
        console.warn('加载 Provider 回收站失败', error)
        if (active) setProviderTrash([])
      })
      .finally(() => {
        if (active) setProviderTrashLoading(false)
      })
    return () => {
      active = false
    }
  }, [modelSectionExpanded, user])

  useEffect(() => {
    if (!pendingProviderSafetyId) {
      setProviderDependencyReport(null)
      setProviderDependencyLoading(false)
      return
    }
    let active = true
    setProviderDependencyLoading(true)
    setProviderDependencyReport(null)
    void fetchProviderDependencyReport(pendingProviderSafetyId)
      .then((report) => {
        if (active) setProviderDependencyReport(report)
      })
      .catch((error) => {
        console.warn('读取 Provider 依赖失败', error)
      })
      .finally(() => {
        if (active) setProviderDependencyLoading(false)
      })
    return () => {
      active = false
    }
  }, [pendingProviderSafetyId])

  useEffect(() => {
    if ((!modelSectionExpanded && !functionModelSectionExpanded) || !user) return
    let active = true
    const loadRoleModels = async () => {
      try {
        const [models, vision, summarizer, memoryExtract] = await Promise.all([
          fetchEnabledModelsWithProviders(user.id),
          fetchModelRoleSetting(user.id, 'vision'),
          fetchModelRoleSetting(user.id, 'summarizer'),
          fetchModelRoleSetting(user.id, 'memory_extract'),
        ])
        if (!active) return
        setAllEnabledModels(models)
        setVisionProviderId(vision.providerId ?? '')
        setVisionModelId(vision.modelId)
        setSummarizerProviderId(summarizer.providerId ?? '')
        if (summarizer.modelId) setDraftSummarizerModel(summarizer.modelId)
        setMemoryExtractProviderId(memoryExtract.providerId ?? '')
        if (memoryExtract.modelId) setDraftMemoryExtractModel(memoryExtract.modelId)
        setVisionStatus('idle')
        setVisionError(null)
      } catch (error) {
        if (!active) return
        console.warn('加载模型角色设置失败', error)
        setVisionStatus('error')
        setVisionError('加载识图模型设置失败。')
      }
    }
    void loadRoleModels()
    return () => { active = false }
  }, [functionModelSectionExpanded, modelSectionExpanded, user])

  useEffect(() => {
    if (!needsImageSettings || !imageSettingsUserId) {
      setImageSettingsLoaded(false)
      return
    }
    let active = true
    setImageSettingsLoaded(false)
    setImageSettingsError(null)
    const loadImageSettings = async () => {
      try {
        const row = await fetchImageGenerationSettings(imageSettingsUserId, { force: true })
        if (!active) return
        setImageEnabled(row.enabled)
        setImageProviderId(row.providerId ?? '')
        setImageModelId(row.modelId)
        setImageProtocol(row.protocol)
        setImageProtocolOptionsText(JSON.stringify(row.protocolOptions, null, 2))
        setImageAspectRatio(row.defaultAspectRatio)
        setImageAllowAutoTool(row.allowAutoTool)
        setImageMaxReferences(row.maxReferenceImages)
        setImageSettingsOwner(imageSettingsUserId)
        setImageSettingsLoaded(true)
        setImageSettingsStatus('idle')
        setImageSettingsError(null)
      } catch (error) {
        if (!active) return
        console.warn('加载生图设置失败', error)
        setImageSettingsStatus('error')
        setImageSettingsError('加载生图设置失败。')
      }
    }
    void loadImageSettings()
    return () => { active = false }
  }, [needsImageSettings, imageSettingsRetry, imageSettingsUserId])

  // The compact image editor in Generation Settings must also receive enabled
  // models. Other role settings retain their existing lazy-load boundary.
  useEffect(() => {
    if (!generationSectionExpanded || modelSectionExpanded || functionModelSectionExpanded || !user) return
    let active = true
    void fetchEnabledModelsWithProviders(user.id).then(rows => {
      if (active) setAllEnabledModels(rows)
    }).catch(error => console.warn('读取生图模型列表失败，可继续使用已保存模型 ID', error))
    return () => { active = false }
  }, [generationSectionExpanded, modelSectionExpanded, functionModelSectionExpanded, user])

  useEffect(() => {
    const client = supabase
    if ((!modelSectionExpanded && !functionModelSectionExpanded && !generationSectionExpanded) || !user || !client) {
      setRoleProviderCatalogs({})
      return
    }
    const providerIds = Array.from(new Set(
      [imageProviderId, ...(modelSectionExpanded || functionModelSectionExpanded ? [visionProviderId, summarizerProviderId, memoryExtractProviderId] : [])].filter(Boolean),
    ))
    if (providerIds.length === 0) return

    let active = true
    const cachedEntries = providerIds.flatMap((providerId) => {
      const cached = settingsModelCatalogCache.get(providerId)
      return cached && isFreshSettingsCache(cached.fetchedAt) ? [[providerId, cached.models] as const] : []
    })
    if (cachedEntries.length) {
      setRoleProviderCatalogs((current) => {
        const next = { ...current }
        for (const [providerId, models] of cachedEntries) next[providerId] = models
        return next
      })
    }
    const providerIdsToLoad = providerIds.filter((providerId) => {
      const cached = settingsModelCatalogCache.get(providerId)
      return !cached || !isFreshSettingsCache(cached.fetchedAt)
    })
    if (providerIdsToLoad.length === 0) {
      return () => { active = false }
    }

    void Promise.all(providerIdsToLoad.map(async (providerId) => {
      try {
        const { data, error } = await client.functions.invoke('openrouter-models', { body: { provider_id: providerId } })
        if (error) throw error
        const models = (data?.models ?? []) as OpenRouterModel[]
        settingsModelCatalogCache.set(providerId, { models, fetchedAt: Date.now() })
        return [providerId, models] as const
      } catch (error) {
        console.warn('读取角色 Provider 模型目录失败', providerId, error)
        return [providerId, null] as const
      }
    })).then((results) => {
      if (!active) return
      setRoleProviderCatalogs((current) => {
        const next = { ...current }
        for (const [providerId, models] of results) {
          if (models) next[providerId] = models
        }
        return next
      })
    })

    return () => { active = false }
  }, [functionModelSectionExpanded, generationSectionExpanded, imageProviderId, memoryExtractProviderId, modelSectionExpanded, summarizerProviderId, user, visionProviderId])

  const activeProvider = useMemo(
    () => providers.find((item) => item.active) ?? null,
    [providers],
  )

  const imageProviders = providers

  const visionProviderModels = useMemo(
    () => mergeProviderModelOptions(
      visionProviderId,
      allEnabledModels,
      roleProviderCatalogs[visionProviderId] ?? [],
    ),
    [allEnabledModels, roleProviderCatalogs, visionProviderId],
  )

  const summarizerProviderModels = useMemo(
    () => mergeProviderModelOptions(
      summarizerProviderId,
      allEnabledModels,
      roleProviderCatalogs[summarizerProviderId] ?? [],
    ),
    [allEnabledModels, roleProviderCatalogs, summarizerProviderId],
  )

  const memoryExtractProviderModels = useMemo(
    () => mergeProviderModelOptions(
      memoryExtractProviderId,
      allEnabledModels,
      roleProviderCatalogs[memoryExtractProviderId] ?? [],
    ),
    [allEnabledModels, roleProviderCatalogs, memoryExtractProviderId],
  )

  const imageProviderModels = useMemo(
    () => mergeProviderModelOptions(
      imageProviderId,
      allEnabledModels,
      roleProviderCatalogs[imageProviderId] ?? [],
    ),
    [allEnabledModels, roleProviderCatalogs, imageProviderId],
  )

  const activeModelProviderId = activeProvider?.id ?? null
  const modelSettingsUserId = user?.id ?? null
  const needsEnabledModelSettings = modelSectionExpanded || generationSectionExpanded

  // Generation settings must work even if the Model accordion was never opened.
  // Read the saved model rows independently of the upstream /models catalog.
  useEffect(() => {
    if (!needsEnabledModelSettings || !modelSettingsUserId || !activeModelProviderId) return
    let active = true
    setEnabledModelLoadPending(true)
    setEnabledModelLoadError(null)
    void fetchEnabledModelsForProvider(modelSettingsUserId, activeModelProviderId)
      .then((enabledRows) => {
        if (!active) return
        setDraftEnabledModels(enabledRows.map((row) => row.modelId))
        setEnabledModelRecords(enabledRows)
        setDraftDefaultModel(enabledRows.find((row) => row.isDefault)?.modelId ?? enabledRows[0]?.modelId ?? defaultModelId)
      })
      .catch(async (error) => {
        const detail = await describeError(error, '已启用模型状态读取失败')
        if (!active) return
        setEnabledModelLoadError(detail)
        console.warn('读取已启用模型失败', error)
      })
      .finally(() => { if (active) setEnabledModelLoadPending(false) })
    return () => { active = false }
  }, [activeModelProviderId, modelSettingsUserId, needsEnabledModelSettings])

  // Provider catalog is only needed in the Model accordion. A slow or absent
  // catalog endpoint must never lock the separately persisted context editor.
  useEffect(() => {
    const client = supabase
    if (!modelSectionExpanded || !modelSettingsUserId || !client || !activeModelProviderId) return
    let active = true
    const cached = settingsModelCatalogCache.get(activeModelProviderId)
    if (cached && isFreshSettingsCache(cached.fetchedAt)) {
      setCatalog(cached.models)
      setCatalogStatus('idle')
      setCatalogError(null)
      return
    }
    const timer = window.setTimeout(() => {
      if (!active) return
      setCatalogStatus('loading')
      setCatalogError(null)
    }, 0)
    const loadCatalog = async () => {
      try {
        const { data, error } = await client.functions.invoke('openrouter-models', { body: { provider_id: activeModelProviderId } })
        if (error) throw error
        const models = (data?.models ?? []) as OpenRouterModel[]
        settingsModelCatalogCache.set(activeModelProviderId, { models, fetchedAt: Date.now() })
        if (!active) return
        window.clearTimeout(timer)
        setCatalog(models)
        setCatalogStatus('idle')
        setCatalogError(null)
      } catch (error) {
        const detail = await describeError(error, '模型目录加载失败')
        if (!active) return
        window.clearTimeout(timer)
        setCatalog([])
        setCatalogStatus('error')
        setCatalogError(detail)
      }
    }
    void loadCatalog()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [activeModelProviderId, modelSectionExpanded, modelSettingsUserId])

  const catalogMap = useMemo(() => {
    return new Map(catalog.map((model) => [model.id, model.name ?? model.id]))
  }, [catalog])

  const filteredCatalog = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    if (!term) {
      return catalog
    }
    return catalog.filter((model) => {
      const name = model.name?.toLowerCase() ?? ''
      return model.id.toLowerCase().includes(term) || name.includes(term)
    })
  }, [catalog, searchTerm])

  const visibleCatalog = useMemo(() => {
    const term = searchTerm.trim()
    return filteredCatalog.slice(0, term ? 30 : 24)
  }, [filteredCatalog, searchTerm])

  const buildNextSettings = useCallback((overrides: Partial<UserSettings> = {}) => {
    if (!settings) {
      return null
    }
    return {
      ...settings,
      ...overrides,
      updatedAt: new Date().toISOString(),
    }
  }, [settings])

  const parsedTemperature = Number(temperatureInput)
  const parsedTopP = Number(topPInput)
  const parsedFrequencyPenalty = Number(frequencyPenaltyInput)
  const parsedMaxTokens = Number.parseInt(maxTokensInput, 10)
  const parsedCompressionRatio = Number(compressionRatioInput)
  const parsedCompressionKeepRecent = Number.parseInt(compressionKeepRecentInput, 10)
  const parsedCompressionRefreshMessages = Number.parseInt(compressionRefreshMessagesInput, 10)
  const parsedChatSummaryMaxTokens = Number.parseInt(chatSummaryMaxTokensInput, 10)
  const parsedRpSummaryMaxTokens = Number.parseInt(rpSummaryMaxTokensInput, 10)
  const temperatureValid = !Number.isNaN(parsedTemperature) && parsedTemperature >= 0 && parsedTemperature <= 2
  const topPValid = !Number.isNaN(parsedTopP) && parsedTopP >= 0 && parsedTopP <= 1
  const frequencyPenaltyValid = !Number.isNaN(parsedFrequencyPenalty) && parsedFrequencyPenalty >= -2 && parsedFrequencyPenalty <= 2
  const maxTokensValid = !Number.isNaN(parsedMaxTokens) && parsedMaxTokens >= 32 && parsedMaxTokens <= MAX_OUTPUT_TOKENS_HARD_LIMIT
  const compressionRatioValid = !Number.isNaN(parsedCompressionRatio) && parsedCompressionRatio >= 0.1 && parsedCompressionRatio <= 0.95
  const compressionKeepRecentValid = !Number.isNaN(parsedCompressionKeepRecent) && parsedCompressionKeepRecent >= 1 && parsedCompressionKeepRecent <= 200
  const compressionRefreshMessagesValid = !Number.isNaN(parsedCompressionRefreshMessages) && parsedCompressionRefreshMessages >= 0 && parsedCompressionRefreshMessages <= 200
  const chatSummaryMaxTokensValid = !Number.isNaN(parsedChatSummaryMaxTokens) && parsedChatSummaryMaxTokens >= 128 && parsedChatSummaryMaxTokens <= MAX_OUTPUT_TOKENS_HARD_LIMIT
  const rpSummaryMaxTokensValid = !Number.isNaN(parsedRpSummaryMaxTokens) && parsedRpSummaryMaxTokens >= 128 && parsedRpSummaryMaxTokens <= MAX_OUTPUT_TOKENS_HARD_LIMIT
  const generationDraftValid = temperatureValid && topPValid && frequencyPenaltyValid && maxTokensValid && compressionRatioValid && compressionKeepRecentValid && compressionRefreshMessagesValid && chatSummaryMaxTokensValid && rpSummaryMaxTokensValid

  const hasUnsavedModelSettings = false

  const hasUnsavedGeneration = settings
    ? settings.temperature !== parsedTemperature ||
      settings.topP !== parsedTopP ||
      settings.frequencyPenalty !== parsedFrequencyPenalty ||
      settings.maxTokens !== parsedMaxTokens ||
      settings.compressionEnabled !== compressionEnabled ||
      settings.compressionTriggerRatio !== parsedCompressionRatio ||
      settings.compressionKeepRecentMessages !== parsedCompressionKeepRecent ||
      settings.compressionRefreshMessages !== parsedCompressionRefreshMessages ||
      settings.chatSummaryMaxTokens !== parsedChatSummaryMaxTokens ||
      settings.rpSummaryMaxTokens !== parsedRpSummaryMaxTokens ||
      (settings.summarizerModel ?? '') !== (draftSummarizerModel ?? '') ||
      settings.chatReasoningEnabled !== draftChatReasoning ||
      settings.rpReasoningEnabled !== draftRpReasoning ||
      settings.chatReasoningEffort !== draftChatReasoningEffort ||
      settings.rpReasoningEffort !== draftRpReasoningEffort
    : false
  const hasUnsavedReasoning = settings
    ? settings.chatReasoningEnabled !== draftChatReasoning ||
      settings.rpReasoningEnabled !== draftRpReasoning ||
      settings.chatReasoningEffort !== draftChatReasoningEffort ||
      settings.rpReasoningEffort !== draftRpReasoningEffort
    : false
  const hasUnsavedSystemPrompt = settings ? draftSystemPrompt !== settings.systemPrompt : false
  const hasUnsavedSnackOverlay = settings
    ? draftSnackSystemPrompt !== resolveSnackSystemOverlay(settings.snackSystemOverlay)
    : false
  const hasUnsavedSyzygyPostPrompt = settings
    ? draftSyzygyPostPrompt !== resolveSyzygyPostPrompt(settings.syzygyPostSystemPrompt)
    : false
  const hasUnsavedSyzygyReplyPrompt = settings
    ? draftSyzygyReplyPrompt !== resolveSyzygyReplyPrompt(settings.syzygyReplySystemPrompt)
    : false
  const hasUnsavedLetterReplyPrompt = settings
    ? draftLetterReplyPrompt !== resolveLetterReplyPrompt(settings.letterReplySystemPrompt)
    : false
  const parsedBubbleChatMaxTokens = Number.parseInt(draftBubbleChatMaxTokensInput, 10)
  const parsedBubbleChatTemperature = Number(draftBubbleChatTemperatureInput)
  const bubbleChatMaxTokensValid = !Number.isNaN(parsedBubbleChatMaxTokens) && parsedBubbleChatMaxTokens >= 32 && parsedBubbleChatMaxTokens <= 1000
  const bubbleChatTemperatureValid = !Number.isNaN(parsedBubbleChatTemperature) && parsedBubbleChatTemperature >= 0 && parsedBubbleChatTemperature <= 2
  const bubbleChatDraftValid = bubbleChatMaxTokensValid && bubbleChatTemperatureValid
  const hasUnsavedBubbleChat = settings
    ? (settings.bubbleChatModel ?? '') !== (draftBubbleChatModel ?? '') ||
      resolveBubbleChatPrompt(settings.bubbleChatSystemPrompt) !== draftBubbleChatPrompt ||
      settings.bubbleChatMaxTokens !== parsedBubbleChatMaxTokens ||
      settings.bubbleChatTemperature !== parsedBubbleChatTemperature
    : false
  const hasUnsavedExtractModel =
    (settings?.memoryExtractModel ?? '') !== (draftMemoryExtractModel ?? '')
  const hasUnsavedPrompt =
    hasUnsavedSystemPrompt ||
    hasUnsavedSnackOverlay ||
    hasUnsavedSyzygyPostPrompt ||
    hasUnsavedSyzygyReplyPrompt ||
    hasUnsavedLetterReplyPrompt ||
    hasUnsavedBubbleChat ||
    hasUnsavedExtractModel ||
    hasUnsavedModelSettings ||
    hasUnsavedGeneration

  useEffect(() => {
    if (!hasUnsavedPrompt) {
      return
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [hasUnsavedPrompt])

  const handleDisableModel = async () => {
    if (!user || !activeProvider || !pendingDisable || modelStatus === 'saving') {
      return
    }
    const { providerId, modelId } = pendingDisable
    if (providerId !== activeProvider.id) {
      setPendingDisable(null)
      setModelStatus('error')
      setModelError('聊天服务已切换，请重新选择要停用的模型。')
      return
    }
    setModelStatus('saving')
    setModelError(null)
    try {
      await disableModelForProvider(user.id, providerId, modelId)
      let rows = await fetchEnabledModelsForProvider(user.id, providerId)
      if (rows.some(row => row.modelId === modelId)) throw new Error('停用未生效，模型仍在已启用列表中。')
      if (rows.length && !rows.some(row => row.isDefault)) {
        await setDefaultModelForProvider(user.id, providerId, rows[0].modelId)
        rows = await fetchEnabledModelsForProvider(user.id, providerId)
      }
      setDraftEnabledModels(rows.map(row => row.modelId))
      setEnabledModelRecords(rows)
      setDraftDefaultModel(rows.find(row => row.isDefault)?.modelId ?? rows[0]?.modelId ?? defaultModelId)
      setModelStatus('saved')
    } catch (error) {
      console.warn('停用模型失败', error)
      setModelStatus('error')
      setModelError(await describeError(error, '停用模型失败'))
    } finally {
      setPendingDisable(null)
    }
  }

  const handleEnableModel = async (modelId: string, modelName: string, setDefault: boolean) => {
    if (!user || !activeProvider) {
      return
    }
    setModelStatus('saving')
    setModelError(null)
    try {
      const catalogModel = catalog.find((item) => item.id === modelId)
      await enableModelForProvider(user.id, activeProvider.id, modelId, modelName || modelId, {
        capabilities: catalogModel?.capabilities,
        contextLength: catalogModel?.context_length ?? null,
      })
      const nextDefault = setDefault ? modelId : draftDefaultModel || modelId
      if (setDefault || !draftDefaultModel) {
        await setDefaultModelForProvider(user.id, activeProvider.id, nextDefault)
      }
      const enabledRows = await fetchEnabledModelsForProvider(user.id, activeProvider.id)
      setDraftEnabledModels(enabledRows.map((row) => row.modelId))
      setEnabledModelRecords(enabledRows)
      setDraftDefaultModel(enabledRows.find((row) => row.isDefault)?.modelId ?? enabledRows[0]?.modelId ?? nextDefault)
      setModelStatus('saved')
    } catch (error) {
      console.warn('启用模型失败', error)
      setModelStatus('error')
      setModelError(await describeError(error, '启用模型失败'))
    }
  }

  const handleSetDefault = async (modelId: string) => {
    if (!user || !activeProvider || modelStatus === 'saving') {
      return
    }
    setModelStatus('saving')
    setModelError(null)
    try {
      if (!draftEnabledModels.includes(modelId)) {
        const catalogModel = catalog.find((item) => item.id === modelId)
        await enableModelForProvider(user.id, activeProvider.id, modelId, catalogModel?.name ?? modelId, {
          capabilities: catalogModel?.capabilities,
          contextLength: catalogModel?.context_length ?? null,
        })
      }
      await setDefaultModelForProvider(user.id, activeProvider.id, modelId)
      const enabledRows = await fetchEnabledModelsForProvider(user.id, activeProvider.id)
      setDraftEnabledModels(enabledRows.map((row) => row.modelId))
      setEnabledModelRecords(enabledRows)
      setDraftDefaultModel(modelId)
      setModelStatus('saved')
    } catch (error) {
      console.warn('设置默认模型失败', error)
      setModelStatus('error')
      setModelError(await describeError(error, '设置默认模型失败'))
    }
  }

  const handleEnableManualModel = async () => {
    if (!user || !activeProvider) return
    const modelId = manualModelId.trim()
    if (!modelId) { setModelStatus('error'); setModelError('请填写模型 ID。'); return }
    setModelStatus('saving'); setModelError(null)
    try {
      await enableModelForProvider(user.id, activeProvider.id, modelId, modelId, { capabilities: { text: true } })
      if (!draftDefaultModel) {
        await setDefaultModelForProvider(user.id, activeProvider.id, modelId)
      }
      const rows = await fetchEnabledModelsForProvider(user.id, activeProvider.id)
      setDraftEnabledModels(rows.map((row) => row.modelId))
      setEnabledModelRecords(rows)
      setDraftDefaultModel(rows.find((row) => row.isDefault)?.modelId ?? modelId)
      // Keep the successfully enabled model visible. Clearing this field made a
      // successful save look like the model had disappeared.
      setManualModelId(modelId)
      setModelStatus('saved')
    } catch (error) {
      setModelStatus('error')
      setModelError(await describeError(error, '手动启用模型失败'))
    }
  }

  const handleSaveModelSettings = async () => {
    if (!user || !activeProvider) {
      return
    }
    setModelStatus('saving')
    setModelError(null)
    try {
      const enabledRows = await fetchEnabledModelsForProvider(user.id, activeProvider.id)
      setDraftEnabledModels(enabledRows.map((row) => row.modelId))
      setEnabledModelRecords(enabledRows)
      setDraftDefaultModel(enabledRows.find((row) => row.isDefault)?.modelId ?? enabledRows[0]?.modelId ?? defaultModelId)
      setModelStatus('saved')
    } catch (error) {
      console.warn('刷新模型库失败', error)
      setModelStatus('error')
      setModelError(await describeError(error, '刷新已启用模型失败'))
    }
  }

  const handleCreateProvider = async () => {
    if (!user) return
    const displayName = newProviderDisplayName.trim()
    const baseUrl = newProviderBaseUrl.trim()
    const apiKey = newProviderApiKey.trim()
    const explicitName = newProviderName.trim()
    const derivedName = providerInternalNameBase(displayName, baseUrl)
    const name = explicitName || uniqueProviderInternalName(derivedName, providers.map((provider) => provider.name))
    if (!displayName || !baseUrl || !apiKey) {
      setProviderStatus('error')
      setProviderError('请填写服务名称、API 地址和 API Key。')
      return
    }
    if (!isValidProviderBaseUrl(baseUrl)) {
      setProviderStatus('error')
      setProviderError('API 地址必须是公开可访问的 HTTPS 地址。')
      return
    }
    setProviderStatus('saving')
    setProviderError(null)
    try {
      const created = await createLlmProvider(user.id, { name, displayName, baseUrl, apiKey })
      invalidateSettingsProviderCache(user.id)
      setProviders((current) => [...current, created])
      setNewProviderName('')
      setNewProviderDisplayName('')
      setNewProviderBaseUrl('')
      setNewProviderApiKey('')
      setProviderStatus('saved')
      const rows = await fetchEnabledModelsWithProviders(user.id)
      setAllEnabledModels(rows)
    } catch (error) {
      console.warn('新建 Provider 失败', error)
      setProviderStatus('error')
      setProviderError(await describeError(error, '新建 Provider 失败'))
    }
  }

  const beginEditProvider = (provider: LlmProvider) => {
    setEditingProviderId(provider.id)
    setEditProviderDisplayName(provider.displayName)
    setEditProviderBaseUrl(provider.baseUrl)
    setEditProviderApiKey(provider.apiKey)
    setShowEditProviderApiKey(false)
    setProviderStatus('idle')
    setProviderError(null)
  }

  const handleSaveProviderEdit = async () => {
    if (!user || !editingProviderId) return
    setProviderStatus('saving')
    setProviderError(null)
    try {
      const updated = await updateLlmProvider(user.id, editingProviderId, {
        displayName: editProviderDisplayName,
        baseUrl: editProviderBaseUrl,
        apiKey: editProviderApiKey,
      })
      invalidateSettingsProviderCache(user.id)
      settingsModelCatalogCache.delete(editingProviderId)
      setProviders((current) => current.map((item) => item.id === updated.id ? updated : item))
      setEditingProviderId(null)
      setProviderStatus('saved')
    } catch (error) {
      setProviderStatus('error')
      setProviderError(await describeError(error, '保存 Provider 失败'))
    }
  }

  const handleToggleProviderActive = async (providerId: string) => {
    if (!user) {
      return
    }
    setProviderStatus('saving')
    setProviderError(null)
    try {
      await setActiveProvider(user.id, providerId)
      invalidateSettingsProviderCache(user.id)
      setProviders((current) => current.map((item) => ({ ...item, active: item.id === providerId })))
      setProviderStatus('saved')
    } catch (error) {
      console.warn('切换 Provider 失败', error)
      setProviderStatus('error')
      setProviderError(await describeError(error, '切换 Provider 失败'))
    }
  }

  const handleToggleRelayShield = async (provider: LlmProvider) => {
    if (!user) return
    setProviderStatus('saving')
    setProviderError(null)
    try {
      const updated = await setProviderRelayShieldMode(
        user.id,
        provider.id,
        provider.relayShieldMode === 'lite' ? 'off' : 'lite',
      )
      invalidateSettingsProviderCache(user.id)
      setProviders((current) => current.map((item) => item.id === updated.id ? updated : item))
      setProviderStatus('saved')
    } catch (error) {
      console.warn('切换 Relay Shield 失败', error)
      setProviderStatus('error')
      setProviderError(await describeError(error, '切换中转抗注入失败'))
    }
  }

  const refreshProviderSafetyUi = async () => {
    if (!user) return
    invalidateSettingsProviderCache(user.id)
    settingsModelCatalogCache.clear()
    const [providersResult, modelsResult, trashResult, visionResult, summarizerResult, memoryResult, imageResult] =
      await Promise.allSettled([
        fetchLlmProviders(user.id),
        fetchEnabledModelsWithProviders(user.id),
        fetchProviderTrash(user.id),
        fetchModelRoleSetting(user.id, 'vision'),
        fetchModelRoleSetting(user.id, 'summarizer'),
        fetchModelRoleSetting(user.id, 'memory_extract'),
        fetchImageGenerationSettings(user.id, { force: true }),
      ])

    if (providersResult.status === 'fulfilled') {
      settingsProviderCache.set(user.id, { rows: providersResult.value, fetchedAt: Date.now() })
      setProviders(providersResult.value)
    }
    if (modelsResult.status === 'fulfilled') setAllEnabledModels(modelsResult.value)
    if (trashResult.status === 'fulfilled') setProviderTrash(trashResult.value)
    if (visionResult.status === 'fulfilled') {
      setVisionProviderId(visionResult.value.providerId ?? '')
      setVisionModelId(visionResult.value.modelId)
    }
    if (summarizerResult.status === 'fulfilled') {
      setSummarizerProviderId(summarizerResult.value.providerId ?? '')
      if (summarizerResult.value.modelId) setDraftSummarizerModel(summarizerResult.value.modelId)
    }
    if (memoryResult.status === 'fulfilled') {
      setMemoryExtractProviderId(memoryResult.value.providerId ?? '')
      if (memoryResult.value.modelId) setDraftMemoryExtractModel(memoryResult.value.modelId)
    }
    if (imageResult.status === 'fulfilled') {
      const row = imageResult.value
      setImageEnabled(row.enabled)
      setImageProviderId(row.providerId ?? '')
      setImageModelId(row.modelId)
      setImageProtocol(row.protocol)
      setImageProtocolOptionsText(JSON.stringify(row.protocolOptions, null, 2))
      setImageAspectRatio(row.defaultAspectRatio)
      setImageAllowAutoTool(row.allowAutoTool)
      setImageMaxReferences(row.maxReferenceImages)
    }
  }

  const handleStopUsingProvider = async () => {
    if (!user || !pendingDetachProviderId) return
    const providerId = pendingDetachProviderId
    setProviderStatus('saving')
    setProviderError(null)
    setProviderSafetyNotice(null)
    try {
      await stopUsingProvider(providerId)
      await refreshProviderSafetyUi()
      setPendingDetachProviderId(null)
      setProviderDependencyReport(null)
      setProviderSafetyNotice('已停止使用这个 Provider。Provider、API Key 和已登记模型仍保留，可以随时重新选择。')
      setProviderStatus('saved')
    } catch (error) {
      console.warn('停止使用 Provider 失败', error)
      setProviderStatus('error')
      setProviderError(await describeError(error, '停止使用 Provider 失败'))
    }
  }

  const handleDeleteProvider = async () => {
    if (!user || !pendingDeleteProviderId) return
    const providerId = pendingDeleteProviderId
    setProviderStatus('saving')
    setProviderError(null)
    setProviderSafetyNotice(null)
    try {
      await deleteProviderAndModels(user.id, providerId)
      await refreshProviderSafetyUi()
      if (editingProviderId === providerId) setEditingProviderId(null)
      setPendingDeleteProviderId(null)
      setProviderDependencyReport(null)
      setProviderSafetyNotice('已移到 Provider 回收站。Provider、API Key、模型和可恢复绑定都保存在回收快照中。')
      setProviderStatus('saved')
    } catch (error) {
      console.warn('移动 Provider 到回收站失败', error)
      setProviderStatus('error')
      setProviderError(await describeError(error, '移动 Provider 到回收站失败'))
    }
  }

  const handleRestoreProvider = async (trashId: string) => {
    if (!user) return
    setProviderStatus('saving')
    setProviderError(null)
    setProviderSafetyNotice(null)
    try {
      const restored = await restoreProviderFromTrash(user.id, trashId)
      await refreshProviderSafetyUi()
      setProviderSafetyNotice(`已恢复「${restored.displayName}」及其 API Key、模型和仍可安全恢复的绑定。`)
      setProviderStatus('saved')
    } catch (error) {
      console.warn('恢复 Provider 失败', error)
      setProviderStatus('error')
      setProviderError(await describeError(error, '恢复 Provider 失败'))
    }
  }

  const handlePurgeProviderTrash = async () => {
    if (!pendingPurgeTrashId) return
    setProviderStatus('saving')
    setProviderError(null)
    try {
      await purgeProviderTrash(pendingPurgeTrashId)
      setProviderTrash((current) => current.filter((entry) => entry.id !== pendingPurgeTrashId))
      setPendingPurgeTrashId(null)
      setProviderSafetyNotice('回收快照已永久清除。')
      setProviderStatus('saved')
    } catch (error) {
      console.warn('永久清除 Provider 回收快照失败', error)
      setProviderStatus('error')
      setProviderError(await describeError(error, '永久清除 Provider 失败'))
    }
  }

  const parseImageProtocolOptionsDraft = () => {
    const raw = imageProtocolOptionsText.trim()
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return normalizeImageProtocolOptions(parsed)
  }

  const handleSaveImageSettings = async () => {
    if (!user || !imageSettingsReady || imageSettingsStatus === 'saving') return
    if (imageEnabled && (!imageProviderId || !imageModelId.trim())) {
      setImageSettingsStatus('error')
      setImageSettingsError('开启生图时需要选择 Provider 并填写生图模型 ID。')
      return
    }
    setImageSettingsStatus('saving')
    setImageSettingsError(null)
    try {
      const protocolOptions = parseImageProtocolOptionsDraft()
      await saveImageGenerationSettings(user.id, {
        enabled: imageEnabled,
        providerId: imageProviderId || null,
        modelId: imageModelId.trim(),
        protocol: imageProtocol,
        protocolOptions,
        defaultAspectRatio: imageAspectRatio,
        allowAutoTool: imageAllowAutoTool,
        maxReferenceImages: imageMaxReferences,
      })
      setImageSettingsStatus('saved')
    } catch (error) {
      console.warn('保存生图设置失败', error)
      setImageSettingsStatus('error')
      setImageSettingsError(await describeError(error, '保存生图设置失败'))
    }
  }

  const handleTestImageConnection = async () => {
    if (!imageSettingsReady) return
    const client = supabase
    if (!client || !supabasePublicConfig) {
      setImageDiagnosticStatus('error')
      setImageDiagnostic({ ok: false, error: 'Supabase 客户端未配置。' })
      return
    }
    if (!imageProviderId || !imageModelId.trim()) {
      setImageDiagnosticStatus('error')
      setImageDiagnostic({ ok: false, error: '请选择生图 Provider，并选择或手动填写模型 ID。' })
      return
    }

    setImageDiagnosticStatus('testing')
    setImageDiagnostic(null)
    try {
      const protocolOptions = parseImageProtocolOptionsDraft()
      const { data: sessionData, error: sessionError } = await client.auth.getSession()
      if (sessionError) throw sessionError
      const accessToken = sessionData.session?.access_token
      if (!accessToken) throw new Error('登录状态异常，请重新登录')

      const response = await fetch(`${supabasePublicConfig.url}/functions/v1/openrouter-chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          apikey: supabasePublicConfig.publishableKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: 'image_diagnostic',
          messages: [],
          stream: false,
          extra: {
            imageProviderId,
            imageModelId: imageModelId.trim(),
            imageProtocol,
            imageProtocolOptions: protocolOptions,
            imageAspectRatio,
          },
        }),
      })

      const bodyText = await response.text()
      let payload: ImageDiagnosticResult | null = null
      if (bodyText.trim()) {
        try {
          payload = JSON.parse(bodyText) as ImageDiagnosticResult
        } catch {
          // Preserve the HTTP-level diagnostic below for intermediary HTML/text responses.
        }
      }

      if (!response.ok) {
        throw new Error(payload?.error?.trim() || `生图诊断请求失败（HTTP ${response.status}）`)
      }

      setImageDiagnostic(payload ?? { ok: false, error: '诊断没有返回数据。' })
      setImageDiagnosticStatus('done')
    } catch (error) {
      setImageDiagnosticStatus('error')
      setImageDiagnostic({ ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }


  const handleTemperatureChange = (value: string) => {
    setTemperatureInput(value)
    const parsed = Number(value)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, temperature: '请输入数字' }))
      return
    }
    if (parsed < 0 || parsed > 2) {
      setErrors((prev) => ({ ...prev, temperature: '温度需在 0 到 2 之间' }))
      return
    }
    setErrors((prev) => ({ ...prev, temperature: undefined }))
    setGenerationStatus('idle')
  }

  const handleTopPChange = (value: string) => {
    setTopPInput(value)
    const parsed = Number(value)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, topP: '请输入数字' }))
      return
    }
    if (parsed < 0 || parsed > 1) {
      setErrors((prev) => ({ ...prev, topP: 'Top P 需在 0 到 1 之间' }))
      return
    }
    setErrors((prev) => ({ ...prev, topP: undefined }))
    setGenerationStatus('idle')
  }

  const handleFrequencyPenaltyChange = (value: string) => {
    setFrequencyPenaltyInput(value)
    const parsed = Number(value)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, frequencyPenalty: '请输入数字' }))
      return
    }
    if (parsed < -2 || parsed > 2) {
      setErrors((prev) => ({ ...prev, frequencyPenalty: '频率惩罚需在 -2 到 2 之间' }))
      return
    }
    setErrors((prev) => ({ ...prev, frequencyPenalty: undefined }))
    setGenerationStatus('idle')
  }

  const handleMaxTokensChange = (value: string) => {
    setMaxTokensInput(value)
    const parsed = Number.parseInt(value, 10)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, maxTokens: '请输入整数' }))
      return
    }
    if (parsed < 32 || parsed > MAX_OUTPUT_TOKENS_HARD_LIMIT) {
      setErrors((prev) => ({ ...prev, maxTokens: `最大输出 token 需在 32 到 ${MAX_OUTPUT_TOKENS_HARD_LIMIT} 之间` }))
      return
    }
    setErrors((prev) => ({ ...prev, maxTokens: undefined }))
    setGenerationStatus('idle')
  }

  const handleChatReasoningToggle = (enabled: boolean) => {
    setDraftChatReasoning(enabled)
    setGenerationStatus('idle')
    setReasoningStatus('idle')
  }

  const handleRpReasoningToggle = (enabled: boolean) => {
    setDraftRpReasoning(enabled)
    setGenerationStatus('idle')
    setReasoningStatus('idle')
  }

  const handleChatReasoningEffortChange = (effort: ReasoningEffort) => {
    setDraftChatReasoningEffort(effort)
    if (effort !== 'auto') setDraftChatReasoning(true)
    setGenerationStatus('idle')
    setReasoningStatus('idle')
  }

  const handleRpReasoningEffortChange = (effort: ReasoningEffort) => {
    setDraftRpReasoningEffort(effort)
    setGenerationStatus('idle')
    setReasoningStatus('idle')
  }

  const handleCompressionRatioChange = (value: string) => {
    setCompressionRatioInput(value)
    const parsed = Number(value)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, compressionRatio: '请输入数字' }))
      return
    }
    if (parsed < 0.1 || parsed > 0.95) {
      setErrors((prev) => ({ ...prev, compressionRatio: '触发比例需在 0.1 到 0.95 之间' }))
      return
    }
    setErrors((prev) => ({ ...prev, compressionRatio: undefined }))
    setGenerationStatus('idle')
  }

  const handleCompressionKeepRecentChange = (value: string) => {
    setCompressionKeepRecentInput(value)
    const parsed = Number.parseInt(value, 10)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, compressionKeepRecent: '请输入整数' }))
      return
    }
    if (parsed < 1 || parsed > 200) {
      setErrors((prev) => ({ ...prev, compressionKeepRecent: '保留消息数需在 1 到 200 之间' }))
      return
    }
    setErrors((prev) => ({ ...prev, compressionKeepRecent: undefined }))
    setGenerationStatus('idle')
  }

  const handleCompressionRefreshMessagesChange = (value: string) => {
    setCompressionRefreshMessagesInput(value)
    const parsed = Number.parseInt(value, 10)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, compressionRefreshMessages: '请输入整数' }))
      return
    }
    if (parsed < 0 || parsed > 200) {
      setErrors((prev) => ({ ...prev, compressionRefreshMessages: '摘要刷新间隔需在 0 到 200 之间' }))
      return
    }
    setErrors((prev) => ({ ...prev, compressionRefreshMessages: undefined }))
    setGenerationStatus('idle')
  }

  const handleChatSummaryMaxTokensChange = (value: string) => {
    setChatSummaryMaxTokensInput(value)
    const parsed = Number.parseInt(value, 10)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, chatSummaryMaxTokens: '请输入整数' }))
      return
    }
    if (parsed < 128 || parsed > MAX_OUTPUT_TOKENS_HARD_LIMIT) {
      setErrors((prev) => ({ ...prev, chatSummaryMaxTokens: `Chat 摘要输出上限需在 128 到 ${MAX_OUTPUT_TOKENS_HARD_LIMIT} 之间` }))
      return
    }
    setErrors((prev) => ({ ...prev, chatSummaryMaxTokens: undefined }))
    setGenerationStatus('idle')
  }

  const handleRpSummaryMaxTokensChange = (value: string) => {
    setRpSummaryMaxTokensInput(value)
    const parsed = Number.parseInt(value, 10)
    if (Number.isNaN(parsed)) {
      setErrors((prev) => ({ ...prev, rpSummaryMaxTokens: '请输入整数' }))
      return
    }
    if (parsed < 128 || parsed > MAX_OUTPUT_TOKENS_HARD_LIMIT) {
      setErrors((prev) => ({ ...prev, rpSummaryMaxTokens: `RP 摘要输出上限需在 128 到 ${MAX_OUTPUT_TOKENS_HARD_LIMIT} 之间` }))
      return
    }
    setErrors((prev) => ({ ...prev, rpSummaryMaxTokens: undefined }))
    setGenerationStatus('idle')
  }

  const ensureRoleModelEnabled = async (providerId: string, modelId: string, capabilities: Record<string, boolean>) => {
    if (!user) return
    const normalized = modelId.trim()
    if (!normalized) return
    const existing = allEnabledModels.find((row) => row.providerId === providerId && row.modelId === normalized)
    if (!existing) {
      await enableModelForProvider(user.id, providerId, normalized, normalized, { capabilities })
    } else {
      const mergedCapabilities = { ...existing.capabilities, ...capabilities }
      const changed = Object.entries(capabilities).some(([key, value]) => existing.capabilities[key] !== value)
      if (changed) {
        await updateModelMetadataForProvider(user.id, providerId, normalized, { capabilities: mergedCapabilities })
      }
    }
    setAllEnabledModels(await fetchEnabledModelsWithProviders(user.id))
  }

  const handleSaveExtractModel = async () => {
    if (!user || !memoryExtractProviderId || !draftMemoryExtractModel?.trim()) {
      setExtractModelStatus('error')
      setExtractModelError('请选择记忆抽取 Provider，并选择或手动填写模型 ID。')
      return
    }
    setExtractModelStatus('saving')
    setExtractModelError(null)
    try {
      const modelId = draftMemoryExtractModel.trim()
      await ensureRoleModelEnabled(memoryExtractProviderId, modelId, { text: true })
      await saveModelRoleSetting(user.id, { role: 'memory_extract', providerId: memoryExtractProviderId, modelId })
      await onSaveMemoryExtractModel(modelId)
      setExtractModelStatus('saved')
    } catch (error) {
      console.warn('保存记忆抽取模型失败', error)
      setExtractModelStatus('error')
      setExtractModelError(error instanceof Error ? error.message : '保存失败，请稍后重试。')
    }
  }

  const handleSaveVisionModel = async () => {
    if (!user) return
    if (!visionProviderId || !visionModelId.trim()) {
      setVisionStatus('error')
      setVisionError('请选择识图 Provider，并选择或手动填写模型 ID。')
      return
    }
    setVisionStatus('saving')
    setVisionError(null)
    try {
      const modelId = visionModelId.trim()
      await ensureRoleModelEnabled(visionProviderId, modelId, { text: true, vision: true, image_input: true })
      await saveModelRoleSetting(user.id, { role: 'vision', providerId: visionProviderId, modelId })
      setVisionStatus('saved')
    } catch (error) {
      setVisionStatus('error')
      setVisionError(error instanceof Error ? error.message : '保存识图模型失败。')
    }
  }

  const handleTestVisionConnection = async () => {
    const client = supabase
    if (!client || !supabasePublicConfig) {
      setVisionDiagnosticStatus('error')
      setVisionDiagnostic({ ok: false, error: 'Supabase 客户端未配置。' })
      return
    }
    setVisionDiagnosticStatus('testing')
    setVisionDiagnostic(null)
    try {
      const { data: sessionData, error: sessionError } = await client.auth.getSession()
      if (sessionError) throw sessionError
      const accessToken = sessionData.session?.access_token
      if (!accessToken) throw new Error('登录状态异常，请重新登录')

      const response = await fetch(`${supabasePublicConfig.url}/functions/v1/openrouter-chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          apikey: supabasePublicConfig.publishableKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: 'vision_diagnostic',
          messages: [],
          stream: false,
        }),
      })

      const bodyText = await response.text()
      let payload: VisionDiagnosticResult | null = null
      if (bodyText.trim()) {
        try {
          payload = JSON.parse(bodyText) as VisionDiagnosticResult
        } catch {
          // Preserve HTTP diagnostics below when an intermediary returns non-JSON.
        }
      }

      if (!response.ok) {
        const serverMessage = payload?.error?.trim()
        throw new Error(serverMessage || `识图诊断请求失败（HTTP ${response.status}）`)
      }

      setVisionDiagnostic(payload ?? { ok: false, error: '诊断没有返回数据。' })
      setVisionDiagnosticStatus('done')
    } catch (error) {
      setVisionDiagnosticStatus('error')
      setVisionDiagnostic({ ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }


  const handleSaveSummarizerModel = async () => {
    if (!user || !summarizerProviderId || !draftSummarizerModel?.trim()) {
      setGenerationStatus('error')
      setGenerationError('请选择摘要 Provider，并选择或手动填写模型 ID。')
      return
    }
    setGenerationStatus('saving')
    setGenerationError(null)
    try {
      const modelId = draftSummarizerModel.trim()
      await ensureRoleModelEnabled(summarizerProviderId, modelId, { text: true })
      await saveModelRoleSetting(user.id, { role: 'summarizer', providerId: summarizerProviderId, modelId })
      if (settings) {
        const nextSettings = buildNextSettings({ summarizerModel: modelId })
        if (nextSettings) await onSaveSettings(nextSettings)
      }
      setGenerationStatus('saved')
    } catch (error) {
      setGenerationStatus('error')
      setGenerationError(error instanceof Error ? error.message : '保存摘要模型失败。')
    }
  }

  const handleSaveReasoningSettings = async () => {
    if (!settings || !hasUnsavedReasoning) {
      return
    }
    const nextSettings = buildNextSettings({
      chatReasoningEnabled: draftChatReasoning,
      rpReasoningEnabled: draftRpReasoning,
      chatReasoningEffort: draftChatReasoningEffort,
      rpReasoningEffort: draftRpReasoningEffort,
    })
    if (!nextSettings) {
      return
    }
    setReasoningStatus('saving')
    setReasoningError(null)
    try {
      await onSaveSettings(nextSettings)
      setReasoningStatus('saved')
    } catch (error) {
      console.warn('保存思考设置失败', error)
      setReasoningStatus('error')
      setReasoningError('保存失败，请稍后重试。')
    }
  }

  const handleSaveGenerationSettings = async () => {
    if (!settings || !generationDraftValid || !hasUnsavedGeneration) {
      return
    }
    const nextSettings = buildNextSettings({
      temperature: parsedTemperature,
      topP: parsedTopP,
      frequencyPenalty: parsedFrequencyPenalty,
      maxTokens: parsedMaxTokens,
      compressionEnabled,
      compressionTriggerRatio: parsedCompressionRatio,
      compressionKeepRecentMessages: parsedCompressionKeepRecent,
      compressionRefreshMessages: parsedCompressionRefreshMessages,
      chatSummaryMaxTokens: parsedChatSummaryMaxTokens,
      rpSummaryMaxTokens: parsedRpSummaryMaxTokens,
      summarizerModel: draftSummarizerModel,
      chatReasoningEnabled: draftChatReasoning,
      rpReasoningEnabled: draftRpReasoning,
      chatReasoningEffort: draftChatReasoningEffort,
      rpReasoningEffort: draftRpReasoningEffort,
    })
    if (!nextSettings) {
      return
    }
    setGenerationStatus('saving')
    setGenerationError(null)
    try {
      await onSaveSettings(nextSettings)
      setGenerationStatus('saved')
    } catch (error) {
      console.warn('保存生成参数失败', error)
      setGenerationStatus('error')
      setGenerationError('保存失败，请稍后重试。')
    }
  }

  const handleSystemPromptChange = (value: string) => {
    setDraftSystemPrompt(value)
    if (systemPromptStatus !== 'idle') {
      setSystemPromptStatus('idle')
    }
  }

  const handleSaveSystemPrompt = async () => {
    if (!settings || !hasUnsavedSystemPrompt) {
      return
    }
    const nextPrompt = draftSystemPrompt
    const nextSettings = buildNextSettings({ systemPrompt: nextPrompt })
    if (!nextSettings) {
      return
    }
    setSystemPromptStatus('saving')
    try {
      await onSaveSettings(nextSettings)
      setSystemPromptStatus('saved')
    } catch (error) {
      console.warn('保存系统提示词失败', error)
      setSystemPromptStatus('error')
    }
  }

  const handleSnackOverlayChange = (value: string) => {
    setDraftSnackSystemPrompt(value)
    if (snackOverlayStatus !== 'idle') {
      setSnackOverlayStatus('idle')
    }
  }

  const handleSaveSnackOverlay = async () => {
    if (!settings || !hasUnsavedSnackOverlay) {
      return
    }
    const nextOverlay = resolveSnackSystemOverlay(draftSnackSystemPrompt)
    setDraftSnackSystemPrompt(nextOverlay)
    setSnackOverlayStatus('saving')
    try {
      await onSaveSnackSystemPrompt(nextOverlay)
      setSnackOverlayStatus('saved')
    } catch (error) {
      console.warn('保存零食风格覆盖失败', error)
      setSnackOverlayStatus('error')
    }
  }

  const handleResetSnackOverlay = () => {
    setDraftSnackSystemPrompt(DEFAULT_SNACK_SYSTEM_OVERLAY)
    setSnackOverlayStatus('idle')
  }


  const handleSyzygyPostPromptChange = (value: string) => {
    setDraftSyzygyPostPrompt(value)
    if (syzygyPostStatus !== 'idle') {
      setSyzygyPostStatus('idle')
    }
  }

  const handleSyzygyReplyPromptChange = (value: string) => {
    setDraftSyzygyReplyPrompt(value)
    if (syzygyReplyStatus !== 'idle') {
      setSyzygyReplyStatus('idle')
    }
  }

  const handleSaveSyzygyPostPrompt = async () => {
    if (!settings || !hasUnsavedSyzygyPostPrompt) {
      return
    }
    const nextPrompt = resolveSyzygyPostPrompt(draftSyzygyPostPrompt)
    setDraftSyzygyPostPrompt(nextPrompt)
    setSyzygyPostStatus('saving')
    try {
      await onSaveSyzygyPostPrompt(nextPrompt)
      setSyzygyPostStatus('saved')
    } catch (error) {
      console.warn('保存 Veyr 动态提示词失败', error)
      setSyzygyPostStatus('error')
    }
  }

  const handleSaveSyzygyReplyPrompt = async () => {
    if (!settings || !hasUnsavedSyzygyReplyPrompt) {
      return
    }
    const nextPrompt = resolveSyzygyReplyPrompt(draftSyzygyReplyPrompt)
    setDraftSyzygyReplyPrompt(nextPrompt)
    setSyzygyReplyStatus('saving')
    try {
      await onSaveSyzygyReplyPrompt(nextPrompt)
      setSyzygyReplyStatus('saved')
    } catch (error) {
      console.warn('保存 Veyr 回复提示词失败', error)
      setSyzygyReplyStatus('error')
    }
  }

  const handleResetSyzygyPostPrompt = () => {
    setDraftSyzygyPostPrompt(DEFAULT_SYZYGY_POST_PROMPT)
    setSyzygyPostStatus('idle')
  }

  const handleResetSyzygyReplyPrompt = () => {
    setDraftSyzygyReplyPrompt(DEFAULT_SYZYGY_REPLY_PROMPT)
    setSyzygyReplyStatus('idle')
  }

  const handleLetterReplyPromptChange = (value: string) => {
    setDraftLetterReplyPrompt(value)
    if (letterReplyStatus !== 'idle') {
      setLetterReplyStatus('idle')
    }
  }

  const handleSaveLetterReplyPrompt = async () => {
    if (!settings || !hasUnsavedLetterReplyPrompt) {
      return
    }
    const nextPrompt = resolveLetterReplyPrompt(draftLetterReplyPrompt)
    setDraftLetterReplyPrompt(nextPrompt)
    setLetterReplyStatus('saving')
    try {
      await onSaveLetterReplyPrompt(nextPrompt)
      setLetterReplyStatus('saved')
    } catch (error) {
      console.warn('保存来信回复提示词失败', error)
      setLetterReplyStatus('error')
    }
  }

  const handleResetLetterReplyPrompt = () => {
    setDraftLetterReplyPrompt(DEFAULT_LETTER_REPLY_PROMPT)
    setLetterReplyStatus('idle')
  }

  const handleSaveBubbleChatSettings = async () => {
    if (!settings || !hasUnsavedBubbleChat || !bubbleChatDraftValid) {
      return
    }
    setBubbleChatStatus('saving')
    try {
      await onSaveBubbleChatSettings({
        bubbleChatModel: draftBubbleChatModel,
        bubbleChatSystemPrompt: resolveBubbleChatPrompt(draftBubbleChatPrompt),
        bubbleChatMaxTokens: parsedBubbleChatMaxTokens,
        bubbleChatTemperature: parsedBubbleChatTemperature,
      })
      setBubbleChatStatus('saved')
    } catch (error) {
      console.warn('保存气泡聊天设置失败', error)
      setBubbleChatStatus('error')
    }
  }

  const handleResetBubbleChatPrompt = () => {
    setDraftBubbleChatPrompt(DEFAULT_BUBBLE_CHAT_PROMPT)
    setBubbleChatStatus('idle')
  }

  const requestNavigation = (action: () => void) => {
    if (!hasUnsavedPrompt) {
      action()
      return
    }
    pendingNavigationRef.current = action
    setShowUnsavedPromptDialog(true)
  }

  const handleStayOnPage = () => {
    pendingNavigationRef.current = null
    setShowUnsavedPromptDialog(false)
  }

  const handleLeaveWithoutSave = () => {
    if (settings) {
      setTemperatureInput(settings.temperature.toString())
      setTopPInput(settings.topP.toString())
      setFrequencyPenaltyInput(settings.frequencyPenalty.toString())
      setMaxTokensInput(settings.maxTokens.toString())
      setDraftMemoryExtractModel(settings.memoryExtractModel)
      setDraftChatReasoning(settings.chatReasoningEnabled)
      setDraftRpReasoning(settings.rpReasoningEnabled)
      setDraftChatReasoningEffort(settings.chatReasoningEffort)
      setDraftRpReasoningEffort(settings.rpReasoningEffort)
      setModelStatus('idle')
      setModelError(null)
      setDraftSystemPrompt(settings.systemPrompt)
      setDraftSnackSystemPrompt(resolveSnackSystemOverlay(settings.snackSystemOverlay))
      setGenerationStatus('idle')
      setGenerationError(null)
      setSystemPromptStatus('idle')
      setSnackOverlayStatus('idle')
      setDraftSyzygyPostPrompt(resolveSyzygyPostPrompt(settings.syzygyPostSystemPrompt))
      setDraftSyzygyReplyPrompt(resolveSyzygyReplyPrompt(settings.syzygyReplySystemPrompt))
      setDraftLetterReplyPrompt(resolveLetterReplyPrompt(settings.letterReplySystemPrompt))
      setSyzygyPostStatus('idle')
      setSyzygyReplyStatus('idle')
      setLetterReplyStatus('idle')
      setDraftBubbleChatModel(settings.bubbleChatModel)
      setDraftBubbleChatPrompt(resolveBubbleChatPrompt(settings.bubbleChatSystemPrompt))
      setDraftBubbleChatMaxTokensInput(settings.bubbleChatMaxTokens.toString())
      setDraftBubbleChatTemperatureInput(settings.bubbleChatTemperature.toString())
      setBubbleChatStatus('idle')
    }
    setShowUnsavedPromptDialog(false)
    const pendingAction = pendingNavigationRef.current
    pendingNavigationRef.current = null
    pendingAction?.()
  }

  const handleSaveAndLeave = () => {
    if (hasUnsavedSystemPrompt) {
      void handleSaveSystemPrompt()
    }
    if (hasUnsavedSnackOverlay) {
      void handleSaveSnackOverlay()
    }
    if (hasUnsavedGeneration) {
      void handleSaveGenerationSettings()
    }
    if (hasUnsavedModelSettings) {
      void handleSaveModelSettings()
    }
    if (hasUnsavedExtractModel) {
      void handleSaveExtractModel()
    }
    if (hasUnsavedSyzygyPostPrompt) {
      void handleSaveSyzygyPostPrompt()
    }
    if (hasUnsavedSyzygyReplyPrompt) {
      void handleSaveSyzygyReplyPrompt()
    }
    if (hasUnsavedLetterReplyPrompt) {
      void handleSaveLetterReplyPrompt()
    }
    if (hasUnsavedBubbleChat) {
      void handleSaveBubbleChatSettings()
    }
    setShowUnsavedPromptDialog(false)
    const pendingAction = pendingNavigationRef.current
    pendingNavigationRef.current = null
    pendingAction?.()
  }

  const selectedModelId = draftEnabledModels.includes(draftDefaultModel)
    ? draftDefaultModel
    : draftEnabledModels.includes(defaultModelId)
      ? defaultModelId
      : draftEnabledModels[0] ?? draftDefaultModel ?? defaultModelId

  const selectedModelRecord = enabledModelRecords.find((row) => row.providerId === activeProvider?.id && row.userId === user?.id && row.modelId === selectedModelId) ?? null

  useEffect(() => {
    setContextSaveStatus('idle')
    setContextSaveError(null)
  }, [activeProvider?.id, selectedModelRecord?.id])

  useEffect(() => {
    setContextModeDraft(selectedModelRecord?.contextMode ?? 'auto')
    const value = selectedModelRecord?.contextMode === 'max'
      ? selectedModelRecord.knownMaxContextLength
      : selectedModelRecord?.contextMode === 'custom'
        ? selectedModelRecord.customContextLength
        : selectedModelRecord?.reportedContextLength
    setContextOverrideInput(value ? String(value) : '')
  }, [
    activeProvider?.id,
    selectedModelRecord?.modelId,
    selectedModelRecord?.contextMode,
    selectedModelRecord?.knownMaxContextLength,
    selectedModelRecord?.customContextLength,
    selectedModelRecord?.reportedContextLength,
  ])

  const selectContextStrategy = (mode: 'auto' | 'max' | 'custom') => {
    if (!selectedModelRecord || mode === contextModeDraft) return
    setContextModeDraft(mode)
    setContextSaveStatus('idle')
    setContextSaveError(null)
    const value = mode === 'max'
      ? selectedModelRecord.knownMaxContextLength ?? selectedModelRecord.reportedContextLength
      : mode === 'custom'
        ? selectedModelRecord.customContextLength ?? selectedModelRecord.knownMaxContextLength ?? selectedModelRecord.reportedContextLength
        : selectedModelRecord.reportedContextLength
    setContextOverrideInput(value == null ? '' : String(value))
  }

  const handleSaveContextStrategy = async (mode: 'auto' | 'max' | 'custom') => {
    if (!user || !activeProvider || !selectedModelRecord) return
    const parsed = Number(contextOverrideInput)
    const parsedOverride = Number.isSafeInteger(parsed) && parsed >= 1024 && parsed <= 2147483647 ? parsed : null
    const resolvedValue = mode === 'auto' ? null : parsedOverride
    if (mode !== 'auto' && !resolvedValue) {
      setContextSaveStatus('error')
      setContextSaveError(
        mode === 'max'
          ? '这个模型还没有可用的上下文窗口数值；请填入已知上限后再选 Max。'
          : '自定义上下文至少填写 1024 tokens。',
      )
      return
    }
    setContextSaveStatus('saving')
    setContextSaveError(null)
    try {
      const saved = await updateModelContextStrategy(user.id, activeProvider.id, selectedModelRecord.modelId, {
        mode,
        value: resolvedValue,
        reportedContextLength: selectedModelRecord.reportedContextLength,
      })
      const sameRow = (row: EnabledModelRecord) => row.id === saved.id && row.providerId === saved.providerId && row.userId === saved.userId
      setEnabledModelRecords((current) => current.map((row) => sameRow(row) ? saved : row))
      setAllEnabledModels((current) => current.map((row) => sameRow(row) ? saved : row))
      setContextSaveStatus('saved')
    } catch (error) {
      console.warn('保存模型上下文策略失败', error)
      setContextSaveStatus('error')
      setContextSaveError(await describeError(error, '上下文策略保存失败'))
    }
  }

  const selectedVisionEnabled = Boolean(
    selectedModelRecord?.capabilities.vision ||
    selectedModelRecord?.capabilities.image_input ||
    selectedModelRecord?.capabilities.multimodal,
  )
  // Legacy/manual models predate parameter capability metadata. Preserve their
  // old temperature/top_p behavior; the new frequency penalty remains opt-in.
  const selectedTemperatureEnabled = selectedModelRecord?.capabilities.temperature !== false
  const selectedTopPEnabled = selectedModelRecord?.capabilities.top_p !== false
  const selectedFrequencyPenaltyEnabled = selectedModelRecord?.capabilities.frequency_penalty === true

  const handleToggleSelectedGenerationParameter = async (
    capability: 'temperature' | 'top_p' | 'frequency_penalty',
    enabled: boolean,
  ) => {
    if (!user || !activeProvider || !selectedModelRecord) return
    setModelStatus('saving')
    setModelError(null)
    try {
      const capabilities = {
        ...selectedModelRecord.capabilities,
        text: true,
        [capability]: enabled,
      }
      await updateModelMetadataForProvider(user.id, activeProvider.id, selectedModelRecord.modelId, { capabilities })
      setEnabledModelRecords((rows) => rows.map((row) =>
        row.modelId === selectedModelRecord.modelId ? { ...row, capabilities } : row,
      ))
      setModelStatus('saved')
    } catch (error) {
      console.warn('更新模型生成参数能力失败', error)
      setModelStatus('error')
      setModelError('生成参数开关更新失败。')
    }
  }

  const handleToggleSelectedVision = async () => {
    if (!user || !activeProvider || !selectedModelRecord) return
    setModelStatus('saving')
    setModelError(null)
    try {
      const capabilities = {
        ...selectedModelRecord.capabilities,
        text: true,
        vision: !selectedVisionEnabled,
        image_input: !selectedVisionEnabled,
      }
      await updateModelMetadataForProvider(user.id, activeProvider.id, selectedModelRecord.modelId, { capabilities })
      setEnabledModelRecords((rows) => rows.map((row) =>
        row.modelId === selectedModelRecord.modelId ? { ...row, capabilities } : row,
      ))
      setModelStatus('saved')
    } catch (error) {
      console.warn('更新模型视觉能力失败', error)
      setModelStatus('error')
      setModelError('视觉能力更新失败。')
    }
  }

  const permissionLabel = (permission: NotificationPermissionState) => {
    switch (permission) {
      case 'granted':
        return '已允许'
      case 'denied':
        return '已拒绝'
      case 'default':
        return '未请求'
      default:
        return '不支持'
    }
  }

  const supportLabel = pushState.supportStatus.supported ? '支持' : '不支持'
  const permissionDenied = pushState.supportStatus.permission === 'denied'
  const pushSummary = pushState.loading
    ? '检查中…'
    : pushState.subscribed
      ? '当前设备已启用'
      : permissionDenied
        ? '权限已拒绝'
        : '当前设备未启用'

  const displayModeLabel = displayMode === 'phone' ? 'Phone Mode' : 'Game Mode'
  const autoLetterMode = autoLetterConfig?.t2_mode ?? 'off'
  const autoLetterSummary = autoLetterLoading
    ? '加载中…'
    : autoLetterConfig?.enabled
      ? autoLetterMode === 'fixed'
        ? `已开启 · 固定 ${autoLetterConfig.t2_interval_hours}h`
        : autoLetterMode === 'random'
          ? `已开启 · 随机 ${autoLetterConfig.t2_daily_limit}/天`
          : '已开启 · T2 关闭'
      : '未开启'
  const parsedAutoLetterIntervalHours = Number.parseInt(autoLetterConfig?.t2_interval_hours?.toString() ?? '', 10)
  const parsedAutoLetterDailyLimit = Number.parseInt(autoLetterConfig?.t2_daily_limit?.toString() ?? '', 10)
  const parsedAutoLetterProbability = Number(autoLetterConfig?.t2_random_probability ?? 0)
  const parsedActiveHourStart = Number.parseInt(autoLetterConfig?.active_hour_start?.toString() ?? '', 10)
  const parsedActiveHourEnd = Number.parseInt(autoLetterConfig?.active_hour_end?.toString() ?? '', 10)
  const autoLetterIntervalValid = Number.isInteger(parsedAutoLetterIntervalHours) && parsedAutoLetterIntervalHours > 0
  const autoLetterDailyLimitValid = Number.isInteger(parsedAutoLetterDailyLimit) && parsedAutoLetterDailyLimit >= 0
  const autoLetterProbabilityValid = !Number.isNaN(parsedAutoLetterProbability) && parsedAutoLetterProbability >= 0 && parsedAutoLetterProbability <= 1
  const activeHourStartValid = Number.isInteger(parsedActiveHourStart) && parsedActiveHourStart >= 0 && parsedActiveHourStart <= 23
  const activeHourEndValid = Number.isInteger(parsedActiveHourEnd) && parsedActiveHourEnd >= 0 && parsedActiveHourEnd <= 23

  const refreshPushState = useCallback(async () => {
    const supportStatus = getPushSupportStatus()
    if (!user || !supportStatus.supported) {
      setPushState((current) => ({
        ...current,
        supportStatus,
        subscribed: false,
        endpoint: null,
        loading: false,
        actionStatus: current.actionStatus === 'saving' ? 'idle' : current.actionStatus,
      }))
      return
    }

    setPushState((current) => ({ ...current, supportStatus, loading: true, error: null }))
    try {
      const subscription = await getExistingPushSubscription()
      setPushState((current) => ({
        ...current,
        supportStatus: getPushSupportStatus(),
        subscribed: Boolean(subscription),
        endpoint: subscription?.endpoint ?? null,
        loading: false,
      }))
    } catch (error) {
      console.warn('读取推送订阅状态失败', error)
      setPushState((current) => ({
        ...current,
        supportStatus: getPushSupportStatus(),
        subscribed: false,
        endpoint: null,
        loading: false,
        actionStatus: 'error',
        error: '无法读取当前设备的推送状态，请稍后重试。',
      }))
    }
  }, [user])

  useEffect(() => {
    if (!autoLetterSectionExpanded) {
      return
    }

    void refreshPushState()

    const handleVisibilityOrFocus = () => {
      void refreshPushState()
    }

    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [autoLetterSectionExpanded, refreshPushState])

  const handleEnablePush = async () => {
    if (!user) {
      return
    }
    setPushState((current) => ({ ...current, actionStatus: 'saving', error: null }))
    try {
      await enablePushOnCurrentDevice(user.id)
      setPushState((current) => ({ ...current, actionStatus: 'saved' }))
      await refreshPushState()
    } catch (error) {
      console.warn('启用推送通知失败', error)
      const message = error instanceof Error ? error.message : '启用推送通知失败，请稍后重试。'
      setPushState((current) => ({
        ...current,
        supportStatus: getPushSupportStatus(),
        actionStatus: 'error',
        error: message,
        loading: false,
      }))
    }
  }

  const handleDisablePush = async () => {
    if (!user) {
      return
    }
    setPushState((current) => ({ ...current, actionStatus: 'saving', error: null }))
    try {
      await disablePushOnCurrentDevice(user.id)
      setPushState((current) => ({ ...current, actionStatus: 'saved' }))
      await refreshPushState()
    } catch (error) {
      console.warn('关闭推送通知失败', error)
      const message = error instanceof Error ? error.message : '关闭推送通知失败，请稍后重试。'
      setPushState((current) => ({
        ...current,
        supportStatus: getPushSupportStatus(),
        actionStatus: 'error',
        error: message,
        loading: false,
      }))
    }
  }

  const updateAutoLetterDraft = (updates: Partial<AutoLetterConfigRow>) => {
    setAutoLetterConfig((current) => {
      if (!current || !user) {
        return current
      }
      return { ...current, ...updates, user_id: user.id }
    })
    setAutoLetterStatus('idle')
    setAutoLetterError(null)
  }

  const handleSaveAutoLetterConfig = async () => {
    if (!user || !supabase || !autoLetterConfig) {
      return
    }
    if (!autoLetterIntervalValid || !autoLetterDailyLimitValid || !autoLetterProbabilityValid || !activeHourStartValid || !activeHourEndValid) {
      setAutoLetterStatus('error')
      setAutoLetterError('请先修正数值范围后再保存。')
      return
    }
    setAutoLetterStatus('saving')
    setAutoLetterError(null)
    try {
      const { data, error } = await supabase
        .from('auto_letter_config')
        .upsert({
          user_id: user.id,
          enabled: autoLetterConfig.enabled,
          t2_mode: autoLetterConfig.t2_mode,
          t2_interval_hours: parsedAutoLetterIntervalHours,
          t2_daily_limit: parsedAutoLetterDailyLimit,
          t2_random_probability: parsedAutoLetterProbability,
          active_hour_start: parsedActiveHourStart,
          active_hour_end: parsedActiveHourEnd,
        }, { onConflict: 'user_id' })
        .select('user_id,enabled,t2_mode,t2_interval_hours,t2_daily_limit,t2_random_probability,active_hour_start,active_hour_end')
        .single()
      if (error) {
        throw error
      }
      setAutoLetterConfig((data ?? autoLetterConfig) as AutoLetterConfigRow)
      setAutoLetterStatus('saved')
    } catch (error) {
      console.warn('保存 Auto Letter 配置失败', error)
      setAutoLetterStatus('error')
      setAutoLetterError('保存失败，请稍后重试。')
    }
  }

  const specialDateErrorForDraft = (draft: SpecialDateDraft) => {
    const month = Number.parseInt(draft.month, 10)
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return '月份需在 1 到 12 之间'
    }
    const day = Number.parseInt(draft.day, 10)
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      return '日期需在 1 到 31 之间'
    }
    if (draft.label.trim().length === 0) {
      return '请填写标签'
    }
    return null
  }

  const updateSpecialDateDraft = (draftId: string, updates: Partial<SpecialDateDraft>) => {
    setSpecialDateDrafts((current) =>
      current.map((draft) => (draft.id === draftId ? { ...draft, ...updates } : draft)),
    )
    setSpecialDatesStatus('idle')
    setSpecialDatesError(null)
  }

  const handleAddSpecialDate = () => {
    setSpecialDateDrafts((current) => [
      ...current,
      {
        id: `new-${Date.now()}`,
        month: '',
        day: '',
        label: '',
        enabled: true,
        isNew: true,
      },
    ])
    setSpecialDatesStatus('idle')
    setSpecialDatesError(null)
  }

  const handleSaveSpecialDate = async (draft: SpecialDateDraft) => {
    if (!user || !supabase) {
      return
    }
    const validationError = specialDateErrorForDraft(draft)
    if (validationError) {
      setSpecialDatesStatus('error')
      setSpecialDatesError(validationError)
      return
    }
    setSpecialDatesStatus('saving')
    setSpecialDatesError(null)
    const payload = {
      user_id: user.id,
      month: Number.parseInt(draft.month, 10),
      day: Number.parseInt(draft.day, 10),
      label: draft.label.trim(),
      enabled: draft.enabled,
    }
    try {
      const query = draft.isNew
        ? supabase.from('special_dates').insert(payload)
        : supabase.from('special_dates').update(payload).eq('id', draft.id).eq('user_id', user.id)
      const { data, error } = await query.select('id,month,day,label,enabled').single()
      if (error) {
        throw error
      }
      const savedDraft = {
        id: (data as SpecialDateRow).id,
        month: (data as SpecialDateRow).month.toString(),
        day: (data as SpecialDateRow).day.toString(),
        label: (data as SpecialDateRow).label,
        enabled: (data as SpecialDateRow).enabled,
      }
      setSpecialDateDrafts((current) =>
        current.map((item) => (item.id === draft.id ? savedDraft : item)),
      )
      setSpecialDatesStatus('saved')
    } catch (error) {
      console.warn('保存特殊日期失败', error)
      setSpecialDatesStatus('error')
      setSpecialDatesError('保存特殊日期失败，请稍后重试。')
    }
  }

  const handleDeleteSpecialDate = async (draft: SpecialDateDraft) => {
    if (!user || !supabase) {
      return
    }
    if (draft.isNew) {
      setSpecialDateDrafts((current) => current.filter((item) => item.id !== draft.id))
      return
    }
    setSpecialDatesStatus('saving')
    setSpecialDatesError(null)
    try {
      const { error } = await supabase
        .from('special_dates')
        .delete()
        .eq('id', draft.id)
        .eq('user_id', user.id)
      if (error) {
        throw error
      }
      setSpecialDateDrafts((current) => current.filter((item) => item.id !== draft.id))
      setSpecialDatesStatus('saved')
    } catch (error) {
      console.warn('删除特殊日期失败', error)
      setSpecialDatesStatus('error')
      setSpecialDatesError('删除特殊日期失败，请稍后重试。')
    }
  }

  if (!ready || !settings) {
    return (
      <div className="settings-shell app-shell">
        <header className="settings-header app-shell__header">
          <button
            type="button"
            className="ghost"
            onClick={() => requestNavigation(() => navigate(-1))}
          >
            返回
          </button>
          <h1 className="ui-title">Veyr 设置</h1>
          <span className="header-spacer" />
        </header>
        <div className="settings-page app-shell__content">
          <div className="settings-ribbon-divider" aria-hidden="true">
            <span className="settings-ribbon-line" />
            <span className="settings-ribbon-icon">✦</span>
            <span className="settings-ribbon-line" />
          </div>
          <div className="settings-loading">正在加载设置...</div>
        </div>
      </div>
    )
  }

  return (
    <div className="settings-shell app-shell">
      <header className="settings-header app-shell__header">
        <button
          type="button"
          className="ghost"
          onClick={() => requestNavigation(() => navigate(-1))}
        >
          返回
        </button>
        <h1 className="ui-title">Veyr 设置</h1>
        <span className="header-spacer" />
      </header>

      <div className="settings-page app-shell__content">
        <div className="settings-ribbon-divider" aria-hidden="true">
          <span className="settings-ribbon-line" />
          <span className="settings-ribbon-icon">✦</span>
          <span className="settings-ribbon-line" />
        </div>
        <nav className="settings-directory" aria-label="设置快速定位">
          <div className="settings-directory-block">
            <span className="settings-directory-title">基础与自动化</span>
            <div className="settings-directory-links">
              <button
                type="button"
                onClick={() => document.getElementById('settings-account-access')?.scrollIntoView({ block: 'start', behavior: 'auto' })}
              >
                账户与密码
              </button>
              <button type="button" onClick={() => openSettingsSection('display-mode')}>显示模式</button>
              <button type="button" onClick={() => openSettingsSection('auto-letter')}>自动来信</button>
            </div>
          </div>
          <div className="settings-directory-block">
            <span className="settings-directory-title">模型与工具</span>
            <div className="settings-directory-links">
              <button type="button" onClick={() => openSettingsSection('models')}>文字与记忆模型</button>
              <button type="button" onClick={() => openSettingsSection('function-media')}>功能与媒体</button>
            </div>
          </div>
          <div className="settings-directory-block">
            <span className="settings-directory-title">生成与上下文</span>
            <div className="settings-directory-links">
              <button type="button" onClick={() => openSettingsSection('generation')}>生成参数</button>
              <button type="button" onClick={() => openSettingsSection('reasoning')}>思考链</button>
              <button type="button" onClick={() => openSettingsSection('compression')}>上下文压缩</button>
              <button type="button" onClick={() => openSettingsSection('workflow-instructions')}>工作流与外部规范</button>
              <button type="button" onClick={() => openSettingsSection('fallback-prompt')}>回退提示词</button>
            </div>
          </div>
          <div className="settings-directory-block">
            <span className="settings-directory-title">陪伴与交互</span>
            <div className="settings-directory-links">
              <button type="button" onClick={() => openSettingsSection('snack')}>轻量评论</button>
              <button type="button" onClick={() => openSettingsSection('syzygy')}>Veyr 动态</button>
              <button type="button" onClick={() => openSettingsSection('letter')}>来信</button>
              <button type="button" onClick={() => openSettingsSection('bubble-chat')}>气泡聊天</button>
            </div>
          </div>
        </nav>

        <div className="settings-group" role="list">
          <section id="settings-account-access" className="settings-section" role="listitem">
            <div className="section-title">
              <span className="section-icon" aria-hidden="true">🔐</span>
              <div>
                <h2 className="ui-title">账户与密码</h2>
                <p className="display-mode-subtitle">
                  当前已经登录时也可以主动设置新密码，不需要先退出，也不需要记得旧密码。
                </p>
              </div>
            </div>
            <div className="settings-actions">
              <button type="button" className="ghost" onClick={() => navigate('/auth?recovery=1')}>
                设置新登录密码
              </button>
            </div>
          </section>

          <section id={settingsSectionElementId('display-mode')} className="settings-section" role="listitem">
            <button
              type="button"
              className="collapse-header display-mode-collapse-header"
              onClick={() => toggleSettingsSection('display-mode', setDisplayModeSectionExpanded)}
              aria-expanded={displayModeSectionExpanded}
            >
              <span className="section-title">
                <span className="section-icon" aria-hidden="true">📱</span>
                <h2 className="ui-title">显示模式</h2>
                <p className="display-mode-subtitle">Phone Mode 保留完整功能，Game Mode 为像素模式。</p>
              </span>
              <span className="collapse-header-aside">
                <span className="collapse-summary">{displayModeLabel}</span>
                <span className="collapse-indicator" aria-hidden="true">›</span>
              </span>
            </button>
            {displayModeSectionExpanded ? (
              <div className="accordion-content">
                <div className="display-mode-switch" role="radiogroup" aria-label="Display mode">
                  <label className="display-mode-option">
                    <input
                      type="radio"
                      name="displayMode"
                      value="phone"
                      checked={displayMode === 'phone'}
                      onChange={() => onDisplayModeChange('phone')}
                    />
                    <span>Phone Mode</span>
                  </label>
                  <label className="display-mode-option">
                    <input
                      type="radio"
                      name="displayMode"
                      value="game"
                      checked={displayMode === 'game'}
                      onChange={() => onDisplayModeChange('game')}
                    />
                    <span>Game Mode</span>
                  </label>
                </div>
              </div>
            ) : null}
          </section>
      <section id={settingsSectionElementId('auto-letter')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('auto-letter', setAutoLetterSectionExpanded)}
          aria-expanded={autoLetterSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">💌</span>
            <h2 className="ui-title">Auto Letter</h2>
            <p>管理自动来信总开关、T2 模式与 T1 特殊日期。</p>
          </span>
          <span className="collapse-header-aside">
            <span className="collapse-summary">{autoLetterSummary}</span>
            <span className="collapse-indicator" aria-hidden="true">›</span>
          </span>
        </button>
        {autoLetterSectionExpanded ? (
          <div className="accordion-content">
            {autoLetterLoading ? <div className="settings-loading-inline">正在加载 Auto Letter 设置...</div> : null}
            {autoLetterLoadError ? <div className="field-error">{autoLetterLoadError}</div> : null}
            {!autoLetterLoading && autoLetterConfig ? (
              <>
                <div className="auto-letter-card">
                  <div className="field-group">
                    <label htmlFor="autoLetterEnabled">总开关</label>
                    <label className="toggle-control">
                      <input
                        id="autoLetterEnabled"
                        type="checkbox"
                        checked={autoLetterConfig.enabled}
                        onChange={(event) => updateAutoLetterDraft({ enabled: event.target.checked })}
                      />
                      <span>{autoLetterConfig.enabled ? '已开启' : '已关闭'}</span>
                    </label>
                  </div>
                  <div className="field-group">
                    <label htmlFor="autoLetterMode">T2 模式</label>
                    <select
                      id="autoLetterMode"
                      value={autoLetterConfig.t2_mode}
                      onChange={(event) => updateAutoLetterDraft({ t2_mode: event.target.value as AutoLetterMode })}
                    >
                      <option value="off">off</option>
                      <option value="fixed">fixed</option>
                      <option value="random">random</option>
                    </select>
                  </div>
                  <div className="auto-letter-grid">
                    <div className="field-group">
                      <label htmlFor="autoLetterIntervalHours">固定间隔小时</label>
                      <input
                        id="autoLetterIntervalHours"
                        type="number"
                        min="1"
                        step="1"
                        disabled={autoLetterMode !== 'fixed'}
                        value={autoLetterConfig.t2_interval_hours}
                        onChange={(event) => updateAutoLetterDraft({ t2_interval_hours: Number.parseInt(event.target.value || '0', 10) })}
                      />
                      {!autoLetterIntervalValid ? <span className="field-error">请输入正整数小时数</span> : null}
                    </div>
                    <div className="field-group">
                      <label htmlFor="autoLetterDailyLimit">随机每日上限</label>
                      <input
                        id="autoLetterDailyLimit"
                        type="number"
                        min="0"
                        step="1"
                        value={autoLetterConfig.t2_daily_limit}
                        onChange={(event) => updateAutoLetterDraft({ t2_daily_limit: Number.parseInt(event.target.value || '0', 10) })}
                      />
                      {!autoLetterDailyLimitValid ? <span className="field-error">请输入不小于 0 的整数</span> : null}
                    </div>
                    <div className="field-group">
                      <label htmlFor="autoLetterRandomProbability">随机概率</label>
                      <input
                        id="autoLetterRandomProbability"
                        type="number"
                        min="0"
                        max="1"
                        step="0.05"
                        disabled={autoLetterMode !== 'random'}
                        value={autoLetterConfig.t2_random_probability}
                        onChange={(event) => updateAutoLetterDraft({ t2_random_probability: Number(event.target.value) })}
                      />
                      {!autoLetterProbabilityValid ? <span className="field-error">概率需在 0 到 1 之间</span> : null}
                    </div>
                  </div>
                  <div className="field-group">
                    <label>活跃来信时间范围</label>
                    <div className="auto-letter-hours-row">
                      <label className="auto-letter-hour-field" htmlFor="autoLetterActiveHourStart">
                        <span>开始时间</span>
                        <span className="auto-letter-hour-input">
                          <input
                            id="autoLetterActiveHourStart"
                            type="number"
                            min="0"
                            max="23"
                            step="1"
                            value={autoLetterConfig.active_hour_start}
                            onChange={(event) => updateAutoLetterDraft({ active_hour_start: Number.parseInt(event.target.value || '0', 10) })}
                          />
                          <span className="auto-letter-hour-suffix">点</span>
                        </span>
                      </label>
                      <label className="auto-letter-hour-field" htmlFor="autoLetterActiveHourEnd">
                        <span>结束时间</span>
                        <span className="auto-letter-hour-input">
                          <input
                            id="autoLetterActiveHourEnd"
                            type="number"
                            min="0"
                            max="23"
                            step="1"
                            value={autoLetterConfig.active_hour_end}
                            onChange={(event) => updateAutoLetterDraft({ active_hour_end: Number.parseInt(event.target.value || '0', 10) })}
                          />
                          <span className="auto-letter-hour-suffix">点</span>
                        </span>
                      </label>
                    </div>
                    {!activeHourStartValid || !activeHourEndValid ? <span className="field-error">请输入 0 到 23 的整数小时</span> : null}
                  </div>
                  <div className="system-prompt-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => void handleSaveAutoLetterConfig()}
                      disabled={autoLetterStatus === 'saving'}
                    >
                      {autoLetterStatus === 'saving' ? '保存中…' : '保存 Auto Letter'}
                    </button>
                    {autoLetterStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
                    {autoLetterStatus === 'error' ? <span className="field-error">{autoLetterError}</span> : null}
                  </div>
                </div>

                <div className="push-notification-card">
                  <div className="section-title nested-prompt-title">
                    <h2 className="ui-title">Push Notifications</h2>
                    <p>作为 Auto Letter 的系统通知增强层；权限不可用时不会影响原有来信流程。</p>
                  </div>
                  <div className="push-notification-grid">
                    <div className="push-notification-stat">
                      <span className="push-notification-label">支持状态</span>
                      <strong>{supportLabel}</strong>
                    </div>
                    <div className="push-notification-stat">
                      <span className="push-notification-label">权限状态</span>
                      <strong>{permissionLabel(pushState.supportStatus.permission)}</strong>
                    </div>
                    <div className="push-notification-stat">
                      <span className="push-notification-label">当前设备</span>
                      <strong>{pushSummary}</strong>
                    </div>
                  </div>
                  <p className="settings-helper-text">仅在你点击启用后才会请求通知权限。iPhone / iPad 通常需要先将 PWA 添加到主屏幕后，才能使用 Web Push。</p>
                  {!pushState.supportStatus.supported && pushState.supportStatus.reason ? (
                    <p className="settings-helper-text">{pushState.supportStatus.reason}</p>
                  ) : null}
                  {permissionDenied ? (
                    <p className="settings-helper-text">通知权限已被拒绝。你仍可继续使用 Auto Letter；如需启用推送，请前往浏览器或系统设置重新允许通知。</p>
                  ) : null}
                  {pushState.supportStatus.supported && !pushState.supportStatus.vapidKeyConfigured ? (
                    <p className="settings-helper-text">当前前端尚未配置 Web Push 公钥，暂时无法为此设备创建订阅。</p>
                  ) : null}
                  <div className="system-prompt-actions">
                    {!pushState.subscribed ? (
                      <button
                        type="button"
                        className="primary"
                        onClick={() => void handleEnablePush()}
                        disabled={
                          pushState.actionStatus === 'saving' ||
                          !pushState.supportStatus.supported ||
                          !pushState.supportStatus.vapidKeyConfigured ||
                          permissionDenied
                        }
                      >
                        {pushState.actionStatus === 'saving' ? '启用中…' : '启用当前设备推送'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => void handleDisablePush()}
                        disabled={pushState.actionStatus === 'saving'}
                      >
                        {pushState.actionStatus === 'saving' ? '关闭中…' : '关闭当前设备推送'}
                      </button>
                    )}
                    {pushState.actionStatus === 'saved' ? <span className="system-prompt-status">已更新</span> : null}
                    {pushState.actionStatus === 'error' && pushState.error ? <span className="field-error">{pushState.error}</span> : null}
                  </div>
                </div>

                <div className="section-title nested-prompt-title">
                  <h2 className="ui-title">T1 特殊日期</h2>
                  <p>为 recurring month/day 条目设置名称与启用状态。</p>
                </div>
                <div className="special-dates-list">
                  {specialDateDrafts.length === 0 ? (
                    <div className="empty-state">还没有特殊日期，点击下方按钮添加。</div>
                  ) : null}
                  {specialDateDrafts.map((draft) => {
                    const validationError = specialDateErrorForDraft(draft)
                    return (
                      <div key={draft.id} className="special-date-card">
                        <div className="special-date-grid">
                          <div className="field-group">
                            <label htmlFor={`special-date-month-${draft.id}`}>月</label>
                            <input
                              id={`special-date-month-${draft.id}`}
                              type="number"
                              min="1"
                              max="12"
                              step="1"
                              value={draft.month}
                              onChange={(event) => updateSpecialDateDraft(draft.id, { month: event.target.value })}
                            />
                          </div>
                          <div className="field-group">
                            <label htmlFor={`special-date-day-${draft.id}`}>日</label>
                            <input
                              id={`special-date-day-${draft.id}`}
                              type="number"
                              min="1"
                              max="31"
                              step="1"
                              value={draft.day}
                              onChange={(event) => updateSpecialDateDraft(draft.id, { day: event.target.value })}
                            />
                          </div>
                          <div className="field-group special-date-label-field">
                            <label htmlFor={`special-date-label-${draft.id}`}>标签</label>
                            <input
                              id={`special-date-label-${draft.id}`}
                              type="text"
                              maxLength={80}
                              value={draft.label}
                              onChange={(event) => updateSpecialDateDraft(draft.id, { label: event.target.value })}
                            />
                          </div>
                          <div className="field-group">
                            <label htmlFor={`special-date-enabled-${draft.id}`}>启用</label>
                            <label className="toggle-control">
                              <input
                                id={`special-date-enabled-${draft.id}`}
                                type="checkbox"
                                checked={draft.enabled}
                                onChange={(event) => updateSpecialDateDraft(draft.id, { enabled: event.target.checked })}
                              />
                              <span>{draft.enabled ? '开启' : '关闭'}</span>
                            </label>
                          </div>
                        </div>
                        {validationError ? <span className="field-error">{validationError}</span> : null}
                        <div className="system-prompt-actions">
                          <button
                            type="button"
                            className="primary"
                            onClick={() => void handleSaveSpecialDate(draft)}
                            disabled={specialDatesStatus === 'saving' || Boolean(validationError)}
                          >
                            {specialDatesStatus === 'saving' ? '保存中…' : '保存条目'}
                          </button>
                          <button
                            type="button"
                            className="ghost danger"
                            onClick={() => void handleDeleteSpecialDate(draft)}
                            disabled={specialDatesStatus === 'saving'}
                          >
                            删除
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div className="system-prompt-actions">
                  <button type="button" className="ghost" onClick={handleAddSpecialDate}>
                    添加特殊日期
                  </button>
                  {specialDatesStatus === 'saved' ? <span className="system-prompt-status">特殊日期已更新</span> : null}
                  {specialDatesStatus === 'error' ? <span className="field-error">{specialDatesError}</span> : null}
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </section>
      <section id={settingsSectionElementId('models')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('models', setModelSectionExpanded)}
          aria-expanded={modelSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">🧠</span>
            <h2 className="ui-title">文字与记忆模型</h2>
            <p>聊天、摘要、记忆提取与向量索引。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {modelSectionExpanded ? (
          <div className="accordion-content">
            <div className="section-title nested-prompt-title">
              <h2 className="ui-title">模型服务</h2>
              <p>一个服务可以对应很多模型。连接后 Veyr 会自动读取模型列表，再由你勾选要启用的模型。</p>
            </div>
            <div className="catalog-dropdown provider-cards">
              {providers.length === 0 ? <div className="catalog-empty">还没有模型服务。先在下面添加一个。</div> : null}
              <ul className="catalog-results">
                {providers.map((provider) => (
                  <li key={provider.id} className="catalog-result-item provider-card">
                    {editingProviderId === provider.id ? (
                      <div className="provider-edit-panel">
                        <label>服务名称</label>
                        <input value={editProviderDisplayName} onChange={(event) => setEditProviderDisplayName(event.target.value)} />
                        <label>API 地址</label>
                        <input value={editProviderBaseUrl} onChange={(event) => setEditProviderBaseUrl(event.target.value)} />
                        <label>API Key</label>
                        <div className="provider-key-row">
                          <input
                            type={showEditProviderApiKey ? 'text' : 'password'}
                            value={editProviderApiKey}
                            onChange={(event) => setEditProviderApiKey(event.target.value)}
                            autoComplete="off"
                          />
                          <button type="button" className="ghost small" onClick={() => setShowEditProviderApiKey((value) => !value)}>
                            {showEditProviderApiKey ? '隐藏' : '显示'}
                          </button>
                        </div>
                        <div className="catalog-actions">
                          <button type="button" className="primary small" onClick={() => void handleSaveProviderEdit()}>保存</button>
                          <button type="button" className="ghost small" onClick={() => setEditingProviderId(null)}>取消</button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="catalog-meta">
                          <strong>{provider.displayName}</strong>
                          <span className="model-id">{provider.baseUrl}</span>
                          <span className="model-id">API Key：{provider.apiKey ? `${provider.apiKey.slice(0, 4)}••••${provider.apiKey.slice(-4)}` : '未填写'}</span>
                          <span className="context-length">{provider.active ? '当前聊天服务' : '可用服务'}</span>
                        </div>
                        <div className="catalog-actions">
                          {!provider.active ? (
                            <button type="button" className="ghost" onClick={() => void handleToggleProviderActive(provider.id)}>设为聊天服务</button>
                          ) : null}
                          <button
                            type="button"
                            className="ghost"
                            disabled={providerStatus === 'saving'}
                            title="默认关闭。Lite 仅给普通 Chat 加一条固定兼容头；RP、成人玩法和其他特调模块保持原样。"
                            onClick={() => void handleToggleRelayShield(provider)}
                          >
                            中转抗注入：{provider.relayShieldMode === 'lite' ? 'Lite' : '关'}
                          </button>
                          <button type="button" className="ghost" onClick={() => beginEditProvider(provider)}>编辑 / 查看 Key</button>
                          <button
                            type="button"
                            className="ghost"
                            onClick={() => {
                              setProviderSafetyNotice(null)
                              setPendingDetachProviderId(provider.id)
                            }}
                          >
                            停止使用
                          </button>
                          <button
                            type="button"
                            className="ghost danger"
                            onClick={() => {
                              setProviderSafetyNotice(null)
                              setPendingDeleteProviderId(provider.id)
                            }}
                          >
                            移到回收站
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="field-group provider-simple-form">
              <label>添加模型服务</label>
              <input value={newProviderDisplayName} onChange={(event) => setNewProviderDisplayName(event.target.value)} placeholder="服务名称，例如 中转 / OpenRouter" />
              <input value={newProviderBaseUrl} onChange={(event) => setNewProviderBaseUrl(event.target.value)} placeholder="API 地址，例如 https://example.com/v1" />
              <label>API Key</label>
              <div className="provider-key-row">
                <input
                  type={showNewProviderApiKey ? 'text' : 'password'}
                  value={newProviderApiKey}
                  onChange={(event) => setNewProviderApiKey(event.target.value)}
                  placeholder="粘贴 API Key"
                  autoComplete="off"
                />
                <button type="button" className="ghost small" onClick={() => setShowNewProviderApiKey((value) => !value)}>
                  {showNewProviderApiKey ? '隐藏' : '显示'}
                </button>
              </div>
              <details className="provider-advanced">
                <summary>高级设置</summary>
                <input value={newProviderName} onChange={(event) => setNewProviderName(event.target.value)} placeholder="内部标识，通常不用填" />
              </details>
              <p className="settings-helper-text">
                Key 会保存在你自己的 Provider 记录里，点“编辑 / 查看 Key”可以看到完整原值并直接修改。这个 Key 只属于当前 Provider。Chat、Vision、Image、Embedding 可以分别使用不同 Provider，也可以复用。模型目录能读取时会自动展示；读取失败时仍可手动填写模型 ID。自定义/未知 Provider 会原样透传模型 ID，不擅自删除命名空间。API 根地址会自动尝试 Chat Completions 与 Responses；直接填写 /chat/completions 或 /responses 可强制对应协议。
              </p>
              <div className="system-prompt-actions">
                <button type="button" className="primary" onClick={() => void handleCreateProvider()} disabled={providerStatus === 'saving'}>
                  {providerStatus === 'saving' ? '保存中…' : '保存 Provider'}
                </button>
                {providerStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
                {providerStatus === 'error' && providerError ? <span className="field-error">{providerError}</span> : null}
              </div>
            </div>

            {providerSafetyNotice ? <p className="settings-helper-text">{providerSafetyNotice}</p> : null}
            <details className="provider-advanced">
              <summary>Provider 回收站{providerTrash.length ? ` · ${providerTrash.length}` : ''}</summary>
              <p className="settings-helper-text">
                移到回收站会让 Provider 暂时退出运行时，但保留 API Key、已启用模型和可恢复绑定的快照。恢复时不会覆盖你后来新设置的角色绑定。
              </p>
              {providerTrashLoading ? <p className="settings-helper-text">正在读取回收站…</p> : null}
              {!providerTrashLoading && providerTrash.length === 0 ? (
                <p className="settings-helper-text">回收站为空。</p>
              ) : null}
              <ul className="catalog-results">
                {providerTrash.map((entry) => (
                  <li key={entry.id} className="catalog-result-item provider-card">
                    <div className="catalog-meta">
                      <strong>{entry.displayName}</strong>
                      <span className="model-id">{entry.providerName}</span>
                      <span className="context-length">
                        移入时间：{entry.trashedAt ? new Date(entry.trashedAt).toLocaleString() : '未知'}
                      </span>
                    </div>
                    <div className="catalog-actions">
                      <button
                        type="button"
                        className="ghost"
                        disabled={providerStatus === 'saving'}
                        onClick={() => void handleRestoreProvider(entry.id)}
                      >
                        恢复
                      </button>
                      <button
                        type="button"
                        className="ghost danger"
                        disabled={providerStatus === 'saving'}
                        onClick={() => setPendingPurgeTrashId(entry.id)}
                      >
                        永久清除
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </details>

            


            

<div className="model-role-card">
              <RoleProviderQuickAdd
                userId={user?.id ?? null}
                roleLabel="记忆抽取"
                onCreated={(provider) => { setProviders((current) => [...current, provider]); setMemoryExtractProviderId(provider.id); setDraftMemoryExtractModel(null) }}
              />
              <div className="field-group">
                <label htmlFor="memoryExtractProvider">Memory Extract Provider</label>
                <select id="memoryExtractProvider" value={memoryExtractProviderId} onChange={(event) => { setMemoryExtractProviderId(event.target.value); setDraftMemoryExtractModel(null); setExtractModelStatus('idle') }}>
                  <option value="">选择 Provider</option>
                  {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.displayName}</option>)}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="memoryExtractModel">Memory Extract Model</label>
                <select
                  id="memoryExtractModel"
                  value={memoryExtractProviderModels.some((model) => model.modelId === (draftMemoryExtractModel ?? '')) ? (draftMemoryExtractModel ?? '') : ''}
                  onChange={(event) => { setDraftMemoryExtractModel(event.target.value || null); setExtractModelStatus('idle') }}
                >
                  <option value="">从所选 Provider 模型目录选择（可选）</option>
                  {memoryExtractProviderModels.map((model) => <option key={model.id} value={model.modelId}>{model.displayName || model.modelId}</option>)}
                </select>
                <input
                  value={draftMemoryExtractModel ?? ''}
                  onChange={(event) => { setDraftMemoryExtractModel(event.target.value || null); setExtractModelStatus('idle') }}
                  placeholder="或直接手动填写 Memory Extract 模型 ID"
                />
                <p className="field-hint">自动模型目录失败也能直接手填；保存时会把这个模型绑定到当前 Provider。</p>
              </div>
              <div className="system-prompt-actions">
                <button type="button" className="primary" onClick={() => void handleSaveExtractModel()} disabled={extractModelStatus === 'saving'}>
                  {extractModelStatus === 'saving' ? '保存中…' : '保存记忆抽取模型'}
                </button>
                {extractModelStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
                {extractModelStatus === 'error' ? <span className="field-error">{extractModelError}</span> : null}
              </div>
            </div>

<div className="model-role-card">
              <RoleProviderQuickAdd
                userId={user?.id ?? null}
                roleLabel="摘要"
                onCreated={(provider) => { setProviders((current) => [...current, provider]); setSummarizerProviderId(provider.id); setDraftSummarizerModel(null) }}
              />
              <label htmlFor="summarizerProvider">Summarizer Provider</label>
              <select id="summarizerProvider" value={summarizerProviderId} onChange={(event) => { setSummarizerProviderId(event.target.value); setDraftSummarizerModel(null); setGenerationStatus('idle') }}>
                <option value="">选择 Provider</option>
                {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.displayName}</option>)}
              </select>
              <label htmlFor="summarizerModel">Summarizer Model</label>
              <select
                id="summarizerModel"
                value={summarizerProviderModels.some((model) => model.modelId === (draftSummarizerModel ?? '')) ? (draftSummarizerModel ?? '') : ''}
                onChange={(event) => { setDraftSummarizerModel(event.target.value || null); setGenerationStatus('idle') }}
              >
                <option value="">从所选 Provider 模型目录选择（可选）</option>
                {summarizerProviderModels.map((model) => <option key={model.id} value={model.modelId}>{model.displayName || model.modelId}</option>)}
              </select>
              <input
                value={draftSummarizerModel ?? ''}
                onChange={(event) => { setDraftSummarizerModel(event.target.value || null); setGenerationStatus('idle') }}
                placeholder="或直接手动填写 Summarizer 模型 ID"
              />
              <p className="field-hint">自动读取只是快捷方式。中转没有 /models 接口时，直接填写模型 ID 也能保存和使用。</p>
              <button type="button" className="ghost small" onClick={() => void handleSaveSummarizerModel()} disabled={generationStatus === 'saving'}>
                保存摘要模型
              </button>
            </div>

            <EmbeddingSettingsPanel userId={user?.id ?? null} providers={providers} onProviderCreated={(provider) => setProviders((current) => [...current, provider])} />





            {draftEnabledModels.length === 0 ? (
              <div className="empty-state">暂无启用模型，请从下方模型库启用。</div>
            ) : (
              <div className="model-select-card">
                <div className="model-select-row">
                  <label htmlFor="enabled-models">默认模型</label>
                  <select
                    id="enabled-models"
                    value={selectedModelId}
                    onChange={(event) => void handleSetDefault(event.target.value)}
                    disabled={modelStatus === 'saving' || enabledModelLoadPending}
                  >
                    {draftEnabledModels.map((modelId) => (
                      <option key={modelId} value={modelId}>
                        {modelId}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="ghost danger small"
                  onClick={() => activeProvider && setPendingDisable({ providerId: activeProvider.id, modelId: selectedModelId })}
                  disabled={!activeProvider || !selectedModelRecord || modelStatus === 'saving' || enabledModelLoadPending}
                >
                  停用
                </button>
                </div>
                <div className="model-selected-meta">
                  <strong>{catalogMap.get(selectedModelId) ?? selectedModelId}</strong>
                  <span className="model-id">{selectedModelId}</span>
                  <div className="model-capability-actions">
                    <span className={`badge ${selectedVisionEnabled ? '' : 'subtle'}`}>
                      {selectedVisionEnabled ? '视觉输入已启用' : '视觉输入未启用'}
                    </span>
                    <button
                      type="button"
                      className="ghost small"
                      onClick={() => void handleToggleSelectedVision()}
                      disabled={!selectedModelRecord || modelStatus === 'saving'}
                    >
                      {selectedVisionEnabled ? '关闭视觉' : '启用视觉'}
                    </button>
                  </div>
                  <div className="model-capability-actions generation-parameter-capabilities">
                    <span className="field-hint">请求参数（关闭后字段会完全省略）</span>
                    <button type="button" className={`ghost small ${selectedTemperatureEnabled ? '' : 'subtle'}`}
                      onClick={() => void handleToggleSelectedGenerationParameter('temperature', !selectedTemperatureEnabled)}
                      disabled={!selectedModelRecord || modelStatus === 'saving'}>
                      温度：{selectedTemperatureEnabled ? '发送' : '省略'}
                    </button>
                    <button type="button" className={`ghost small ${selectedTopPEnabled ? '' : 'subtle'}`}
                      onClick={() => void handleToggleSelectedGenerationParameter('top_p', !selectedTopPEnabled)}
                      disabled={!selectedModelRecord || modelStatus === 'saving'}>
                      Top P：{selectedTopPEnabled ? '发送' : '省略'}
                    </button>
                    <button type="button" className={`ghost small ${selectedFrequencyPenaltyEnabled ? '' : 'subtle'}`}
                      onClick={() => void handleToggleSelectedGenerationParameter('frequency_penalty', !selectedFrequencyPenaltyEnabled)}
                      disabled={!selectedModelRecord || modelStatus === 'saving'}>
                      频率惩罚：{selectedFrequencyPenaltyEnabled ? '发送' : '省略'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="section-title nested-prompt-title">
              <h2 className="ui-title">{activeProvider ? `${activeProvider.displayName} · 模型` : '模型目录'}</h2>
              <p>{activeProvider ? `实时接口当前返回 ${catalog.length} 个模型；不会因为能力元数据缺失而隐藏。` : '先添加并选择一个模型服务。'}</p>
            </div>
            <input
              className="search-input"
              type="search"
              placeholder="搜索模型名称或 ID"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
            {catalogStatus === 'loading' ? (
              <div className="catalog-status">正在加载模型库...</div>
            ) : null}
            {catalogStatus === 'error' ? (
              <div className="catalog-status error">{catalogError}</div>
            ) : null}
            {searchTerm.trim().length === 0 && catalog.length > 24 ? (
              <div className="catalog-hint">先显示前 24 个模型；输入名称或 ID 可以快速筛选。</div>
            ) : null}
            <div className="catalog-dropdown">
                {visibleCatalog.length === 0 && catalogStatus !== 'loading' ? (
                  <div className="catalog-empty">{catalogStatus === 'error' ? '模型目录请求失败，具体原因见上方错误。' : '未找到匹配模型。'}</div>
                ) : null}
                <ul className="catalog-results">
                  {visibleCatalog.map((model) => {
                    const enabled = draftEnabledModels.includes(model.id)
                    return (
                      <li key={model.id} className="catalog-result-item">
                        <div className="catalog-meta">
                          <strong>{model.name ?? model.id}</strong>
                          <span className="model-id">{model.id}</span>
                          {model.context_length ? (
                            <span className="context-length">上下文 {model.context_length}</span>
                          ) : null}
                          {model.capabilities?.vision || model.capabilities?.image_input ? (
                            <span className="badge subtle">可看图</span>
                          ) : null}
                        </div>
                        <div className="catalog-actions">
                          {enabled ? (
                            <span className="badge subtle">已启用</span>
                          ) : (
                            <button type="button" onClick={() => void handleEnableModel(model.id, model.name ?? model.id, false)}>
                              启用
                            </button>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
                {filteredCatalog.length > visibleCatalog.length ? (
                  <div className="catalog-hint">结果较多，请继续输入以缩小范围。</div>
                ) : null}
              </div>

            <div className="field-group manual-model-entry">
              <label>手动添加模型 ID</label>
              <div className="provider-key-row">
                <input value={manualModelId} onChange={(event) => setManualModelId(event.target.value)} placeholder="模型列表读不到也可以直接填，例如 gpt-5.6-sol" />
                <button type="button" className="ghost small" onClick={() => void handleEnableManualModel()} disabled={!activeProvider || modelStatus === 'saving'}>手动启用</button>
              </div>
              <p className="field-hint">自动读取失败不会封死 Provider。手填后可继续设为 Chat / Summarizer / Memory 等角色。</p>
            </div>

            {enabledModelRecords.length > 0 ? (
              <div className="enabled-model-summary" aria-live="polite">
                <strong>当前已启用模型</strong>
                <div className="enabled-model-summary__chips">
                  {[...enabledModelRecords]
                    .filter((row) => row.providerId === activeProvider?.id && row.userId === user?.id)
                    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
                    .map((row) => (
                      <div key={row.id || row.modelId} className="enabled-model-chip enabled-model-manage-row">
                        <span className="enabled-model-manage-id">{row.modelId}{row.isDefault ? ' · 默认' : ''}</span>
                        <div className="enabled-model-manage-actions">
                          {!row.isDefault && (
                            <button type="button" className="ghost small" disabled={modelStatus === 'saving' || enabledModelLoadPending} onClick={() => void handleSetDefault(row.modelId)}>设为默认</button>
                          )}
                          <button type="button" className="ghost danger small" disabled={modelStatus === 'saving' || enabledModelLoadPending} onClick={() => setPendingDisable({ providerId: row.providerId, modelId: row.modelId })}>停用</button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            ) : null}

            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                onClick={() => void handleSaveModelSettings()}
                disabled={modelStatus === 'saving'}
              >
                {modelStatus === 'saving' ? '保存中…' : '刷新'}
              </button>
              {modelStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
              {modelStatus === 'error' ? <span className="field-error">{modelError}</span> : null}
            </div>
          </div>
        ) : null}
      </section>
      <section id={settingsSectionElementId('function-media')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('function-media', setFunctionModelSectionExpanded)}
          aria-expanded={functionModelSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">🧰</span>
            <h2 className="ui-title">功能与媒体</h2>
            <p>识图、生图、搜索、微信读书、External MCP 与 TTS。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {functionModelSectionExpanded ? (
          <div className="accordion-content">
<div className="model-role-card">
              <div className="section-title nested-prompt-title">
                <h2 className="ui-title">识图 / Vision</h2>
                <p>识图模型只负责看图并产生隐藏观察，最终仍由聊天模型回复。可单独使用另一家中转。</p>
              </div>
              <RoleProviderQuickAdd
                userId={user?.id ?? null}
                roleLabel="识图"
                onCreated={(provider) => { setProviders((current) => [...current, provider]); setVisionProviderId(provider.id); setVisionModelId(''); }}
              />
              <div className="field-group">
                <label>Vision Provider</label>
                <select value={visionProviderId} onChange={(event) => { setVisionProviderId(event.target.value); setVisionModelId(''); setVisionStatus('idle') }}>
                  <option value="">选择 Provider</option>
                  {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.displayName}</option>)}
                </select>
              </div>
              <div className="field-group">
                <label>Vision Model</label>
                <select value={visionProviderModels.some((m) => m.modelId === visionModelId) ? visionModelId : ''} onChange={(event) => { setVisionModelId(event.target.value); setVisionStatus('idle') }}>
                  <option value="">从所选 Provider 模型目录选择（可选）</option>
                  {visionProviderModels.map((model) => <option key={model.id} value={model.modelId}>{model.displayName || model.modelId}</option>)}
                </select>
                <input value={visionModelId} onChange={(event) => { setVisionModelId(event.target.value); setVisionStatus('idle') }} placeholder="或直接手动填写 Vision 模型 ID，例如 gemini-2.5-flash-lite" />
                <p className="field-hint">模型列表读取失败也能用：只要 Provider 的 URL、Key 与模型 ID 正确即可。</p>
              </div>
              <div className="system-prompt-actions">
                <button type="button" className="primary" onClick={() => void handleSaveVisionModel()} disabled={visionStatus === 'saving'}>
                  {visionStatus === 'saving' ? '保存中…' : '保存识图模型'}
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void handleTestVisionConnection()}
                  disabled={visionDiagnosticStatus === 'testing'}
                >
                  {visionDiagnosticStatus === 'testing' ? '测试中…' : '测试识图连接'}
                </button>
                {visionStatus === 'saved' ? <span className="system-prompt-status">识图模型已更新</span> : null}
                {visionStatus === 'error' && visionError ? <span className="field-error">{visionError}</span> : null}
              </div>
              {visionDiagnostic ? (
                <div className="field-group">
                  <p className="field-hint"><strong>识图诊断：{visionDiagnostic.ok ? '通过' : '未通过'}</strong></p>
                  <p className="field-hint">
                    角色：{visionDiagnostic.role?.configured ? '已保存' : '未保存'}
                    {' · '}Provider：{visionDiagnostic.provider?.loaded ? (visionDiagnostic.provider.name || '已读取') : '未读取'}
                    {' · '}模型：{visionDiagnostic.role?.modelId || '未配置'}
                  </p>
                  <p className="field-hint">
                    enabled_models：{visionDiagnostic.model?.enabled ? '已登记' : '未登记'}
                    {' · '}Vision capability：{visionDiagnostic.model?.visionCapable ? '可用' : '缺失'}
                    {' · '}图像字节：{visionDiagnostic.asset?.signedAndAttached ? '已内联' : '未附加'}
                  </p>
                  <p className="field-hint">
                    上游：{visionDiagnostic.upstream?.attempted
                      ? `HTTP ${visionDiagnostic.upstream.status ?? '—'} · ${visionDiagnostic.upstream.protocol || '未知协议'}`
                      : '未发起'}
                  </p>
                  {visionDiagnostic.upstream?.url ? <p className="field-hint">请求端点：{visionDiagnostic.upstream.url}</p> : null}
                  {visionDiagnostic.asset?.filename ? <p className="field-hint">测试图片：{visionDiagnostic.asset.filename}</p> : null}
                  {visionDiagnostic.upstream?.observationPreview ? <p className="field-hint">识图返回：{visionDiagnostic.upstream.observationPreview}</p> : null}
                  {visionDiagnostic.provider?.error ? <p className="field-error">{visionDiagnostic.provider.error}</p> : null}
                  {visionDiagnostic.asset?.error ? <p className="field-error">{visionDiagnostic.asset.error}</p> : null}
                  {visionDiagnostic.upstream?.error ? <p className="field-error">{visionDiagnostic.upstream.error}</p> : null}
                  {visionDiagnostic.error ? <p className="field-error">{visionDiagnostic.error}</p> : null}
                </div>
              ) : null}
            </div>
<div className="model-role-card">
              <div className="section-title nested-prompt-title">
                <h2 className="ui-title">生图 / Image</h2>
                <p>这个模型只负责生成图片；最终文字仍由当前聊天模型回复。Provider Key 直接复用上面的可见 Key。</p>
              </div>
              <div className="field-group">
                <label className="toggle-control" htmlFor="imageGenerationEnabledQuick">
                  <input
                    id="imageGenerationEnabledQuick"
                    type="checkbox"
                    checked={imageEnabled}
                    disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                    onChange={(event) => { setImageEnabled(event.target.checked); setImageSettingsStatus('idle') }}
                  />
                  <span>{imageEnabled ? '生图已开启' : '生图已关闭'}</span>
                </label>
              </div>
              {imageSettingsReady && imageSettingsStatus !== 'saving' ? <RoleProviderQuickAdd
                userId={user?.id ?? null}
                roleLabel="生图"
                onCreated={(provider) => { setProviders((current) => [...current, provider]); setImageProviderId(provider.id); setImageModelId(''); }}
              /> : null}
              <div className="field-group">
                <label htmlFor="imageProtocolQuick">Image Protocol</label>
                <select
                  id="imageProtocolQuick"
                  value={imageProtocol}
                  disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                  onChange={(event) => { setImageProtocol(event.target.value as ImageProtocolPreference); setImageSettingsStatus('idle'); setImageDiagnostic(null) }}
                >
                  <option value="auto">自动</option>
                  <option value="openai">OpenAI Compatible</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="task">Task</option>
                  <option value="gemini">Gemini Native Image</option>
                  <option value="generic">Generic HTTP / Async</option>
                </select>
                <p className="field-hint">Task 会把以 /tasks 结尾的 Provider 地址当作任务创建入口；Gemini 使用原生 generateContent；Generic 可接 JSON 或 multipart 请求，以及 JSON、图片二进制或 SSE 响应。</p>
              </div>
              {(imageProtocol === 'task' || imageProtocol === 'generic') ? (
                <div className="field-group">
                  <label htmlFor="imageProtocolOptionsQuick">高级协议选项（JSON）</label>
                  <textarea
                    id="imageProtocolOptionsQuick"
                    className="system-prompt"
                    value={imageProtocolOptionsText}
                    disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                    onChange={(event) => { setImageProtocolOptionsText(event.target.value); setImageSettingsStatus('idle'); setImageDiagnostic(null) }}
                    placeholder={'{\n  "createPath": "/v1/tasks",\n  "requestTemplate": {\n    "model": "{{model}}",\n    "input": { "prompt": "{{prompt}}", "aspect_ratio": "{{aspect_ratio}}" }\n  },\n  "pollPathTemplate": "/v1/tasks/{task_id}",\n  "resultPaths": ["result.images"]\n}'}
                    rows={12}
                  />
                  <p className="field-hint">{'Generic / Task 可声明请求模板、异步状态和结果位置。请求模板变量支持 {{model}}、{{prompt}}、{{aspect_ratio}}、{{size}}、{{width}}、{{height}}、{{reference_urls}}、{{reference_objects}}、{{reference_data_urls}}、{{reference_base64}}；createPath / pollPathTemplate / resultPathTemplate 还支持 {model}、{model_encoded}、{model_path} 和 {task_id}。'}</p>
                  <p className="field-hint">可选字段：createPath、editPath、pollPathTemplate、resultPathTemplate、authMode、authHeaderName、authPrefix、promptField、modelField、aspectRatioField、aspectRatioFormat、widthField、heightField、referenceField、referenceFieldTemplate、referenceShape、requestMode、responseMode、binaryMediaType、pollMethod、pollTaskIdField、resultMethod、taskIdPaths、statusPaths、pollUrlPaths、resultUrlPaths、resultPaths、successStates、failureStates、requestTemplate、staticBody、staticHeaders。凭据仍只保存在 Provider。</p>
                </div>
              ) : null}
              <div className="field-group">
                <label htmlFor="imageProviderQuick">Image Provider</label>
                <select
                  id="imageProviderQuick"
                  value={imageProviderId}
                  disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                  onChange={(event) => { setImageProviderId(event.target.value); setImageModelId(''); setImageSettingsStatus('idle') }}
                >
                  <option value="">选择 Provider</option>
                  {imageProviders.map((provider) => <option key={provider.id} value={provider.id}>{provider.displayName}</option>)}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="imageModelQuick">Image Model</label>
                <select
                  id="imageModelQuick"
                  value={imageModelId}
                  disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                  onChange={(event) => { setImageModelId(event.target.value); setImageSettingsStatus('idle') }}
                >
                  <option value="">从所选 Provider 模型目录选择（可选）</option>
                  {imageProviderModels.map((model) => <option key={model.id} value={model.modelId}>{model.displayName || model.modelId}</option>)}
                  {imageModelId && !imageProviderModels.some((model) => model.modelId === imageModelId) ? (
                    <option value={imageModelId}>{imageModelId}（旧配置 / 手动）</option>
                  ) : null}
                </select>
                <input
                  value={imageModelId}
                  disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                  placeholder="或直接手动填写 Image 模型 ID"
                  onChange={(event) => { setImageModelId(event.target.value); setImageSettingsStatus('idle') }}
                />
                <p className="field-hint">生图站没有模型列表接口也能使用，手动填写模型 ID 即可。</p>
              </div>
              <div className="system-prompt-actions">
                <button type="button" className="primary" onClick={() => void handleSaveImageSettings()} disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}>
                  {imageSettingsStatus === 'saving' ? '保存中…' : '保存生图模型'}
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void handleTestImageConnection()}
                  disabled={!imageSettingsReady || imageDiagnosticStatus === 'testing' || !imageProviderId || !imageModelId.trim()}
                >
                  {imageDiagnosticStatus === 'testing' ? '测试中…' : '测试生图连接'}
                </button>
                {imageSettingsStatus === 'saved' ? <span className="system-prompt-status">生图模型已更新</span> : null}
                {imageSettingsStatus === 'error' && imageSettingsError ? <span className="field-error">{imageSettingsError}</span> : null}
                {!imageSettingsReady && (imageSettingsError
                  ? <button type="button" className="ghost small" onClick={() => setImageSettingsRetry(value => value + 1)}>重新读取生图设置</button>
                  : <span className="field-hint" role="status">正在读取生图设置…</span>)}
              </div>
              <p className="field-hint">OpenAI/OpenRouter 连接测试会发送一个故意缺少 prompt 的验证请求；Task、Gemini、Generic 只做路由/配置检查，不创建可能计费的图片任务。测试不会写入图库或聊天。</p>
              {imageDiagnostic ? (
                <div className="field-group">
                  <p className="field-hint"><strong>生图诊断：{imageDiagnostic.ok ? '通过' : '未通过'}</strong></p>
                  <p className="field-hint">
                    Provider：{imageDiagnostic.provider?.loaded ? (imageDiagnostic.provider.name || '已读取') : '未读取'}
                    {' · '}模型：{imageDiagnostic.settings?.modelId || imageModelId || '未配置'}
                    {' · '}设置协议：{imageDiagnostic.settings?.protocol || imageProtocol}
                    {' · '}画幅：{imageDiagnostic.settings?.aspectRatio || imageAspectRatio}
                  </p>
                  <p className="field-hint">
                    上游：{imageDiagnostic.upstream?.attempted
                      ? `HTTP ${imageDiagnostic.upstream.status ?? '—'} · ${imageDiagnostic.upstream.protocol || '未知协议'}`
                      : '未发起'}
                    {' · '}响应：{imageDiagnostic.upstream?.parseKind || (imageDiagnostic.upstream?.parsed ? 'json' : '未解析')}
                    {' · '}图库写入：{imageDiagnostic.upstream?.savedAsset ? '有' : '无'}
                  </p>
                  {imageDiagnostic.upstream?.endpoint ? <p className="field-hint">请求端点：{imageDiagnostic.upstream.endpoint}</p> : null}
                  {imageDiagnostic.upstream?.contentType ? <p className="field-hint">响应类型：{imageDiagnostic.upstream.contentType}</p> : null}
                  {imageDiagnostic.upstream?.bodyPreview ? <p className="field-hint">验证响应：{imageDiagnostic.upstream.bodyPreview}</p> : null}
                  {imageDiagnostic.provider?.error ? <p className="field-error">{imageDiagnostic.provider.error}</p> : null}
                  {imageDiagnostic.upstream?.error ? <p className="field-error">{imageDiagnostic.upstream.error}</p> : null}
                  {imageDiagnostic.error ? <p className="field-error">{imageDiagnostic.error}</p> : null}
                </div>
              ) : null}
            </div>
            <DataUsageSettingsPanel />
            <WebSearchSettingsPanel userId={user?.id ?? null} />
            <WeReadSettingsPanel userId={user?.id ?? null} />
            <ExternalMcpSettingsPanel userId={user?.id ?? null} />
            <TtsSettingsPanel userId={user?.id ?? null} />
          </div>
        ) : null}
      </section>


      <section id={settingsSectionElementId('generation')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('generation', setGenerationSectionExpanded)}
          aria-expanded={generationSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">🎛️</span>
            <h2 className="ui-title">生成参数</h2>
            <p>调整生成行为与推理开关。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {generationSectionExpanded ? (
          <div className="accordion-content">
            <div className="field-group">
              <label htmlFor="temperature">温度 (0 - 2)</label>
              <input
                id="temperature"
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={temperatureInput}
                onChange={(event) => handleTemperatureChange(event.target.value)}
              />
              {errors.temperature ? <span className="field-error">{errors.temperature}</span> : null}
            </div>
            <div className="field-group">
              <label htmlFor="topP">Top P (0 - 1)</label>
              <input
                id="topP"
                type="number"
                min="0"
                max="1"
                step="0.05"
                value={topPInput}
                onChange={(event) => handleTopPChange(event.target.value)}
              />
              {errors.topP ? <span className="field-error">{errors.topP}</span> : null}
            </div>
            <div className="field-group">
              <label htmlFor="frequencyPenalty">频率惩罚 (-2 - 2)</label>
              <input
                id="frequencyPenalty"
                type="number"
                min="-2"
                max="2"
                step="0.05"
                value={frequencyPenaltyInput}
                onChange={(event) => handleFrequencyPenaltyChange(event.target.value)}
              />
              <p className="field-hint">写作时可减少重复用词；只有当前模型启用了“频率惩罚：发送”才会发给 Provider。</p>
              {errors.frequencyPenalty ? <span className="field-error">{errors.frequencyPenalty}</span> : null}
            </div>
            <div className="field-group">
              <label htmlFor="maxTokens">最大输出 tokens (32 - {MAX_OUTPUT_TOKENS_HARD_LIMIT})</label>
              <input
                id="maxTokens"
                type="number"
                min="32"
                max={MAX_OUTPUT_TOKENS_HARD_LIMIT}
                step="1"
                value={maxTokensInput}
                onChange={(event) => handleMaxTokensChange(event.target.value)}
              />
              <p className="field-hint">
                这是单次回复的输出上限，不是上下文窗口。当前模型上下文：
                {selectedModelRecord?.contextLength ? selectedModelRecord.contextLength.toLocaleString() : 'Provider 未报告'} tokens；
                实际可生成长度仍受模型/Provider 自身输出上限约束。
              </p>
              {errors.maxTokens ? <span className="field-error">{errors.maxTokens}</span> : null}
            </div>
            <div className="field-group">
              <label>模型上下文窗口</label>
              {selectedModelRecord ? <p className="field-hint">当前模型：{selectedModelRecord.displayName}（{selectedModelRecord.modelId}）</p> : (
                <p className="field-hint" role="status">{enabledModelLoadError ?? providerError ?? (enabledModelLoadPending || !activeProvider ? '正在读取当前 Provider 与已启用模型…' : '当前 Provider 暂无已启用模型。')}</p>
              )}
              <div className="provider-key-row">
                <button
                  type="button"
                  className={contextModeDraft === 'auto' ? 'primary small' : 'ghost small'}
                  aria-pressed={contextModeDraft === 'auto'}
                  disabled={!selectedModelRecord || contextSaveStatus === 'saving'}
                  onClick={() => selectContextStrategy('auto')}
                >
                  自动
                </button>
                <button
                  type="button"
                  className={contextModeDraft === 'max' ? 'primary small' : 'ghost small'}
                  aria-pressed={contextModeDraft === 'max'}
                  disabled={!selectedModelRecord || contextSaveStatus === 'saving'}
                  onClick={() => selectContextStrategy('max')}
                >
                  Max
                </button>
                <button
                  type="button"
                  className={contextModeDraft === 'custom' ? 'primary small' : 'ghost small'}
                  aria-pressed={contextModeDraft === 'custom'}
                  disabled={!selectedModelRecord || contextSaveStatus === 'saving'}
                  onClick={() => selectContextStrategy('custom')}
                >
                  自定义
                </button>
              </div>
              <p className="field-hint" aria-live="polite">
                待保存策略：<strong>
                  {contextModeDraft === 'max'
                    ? 'Max'
                    : contextModeDraft === 'custom'
                      ? '自定义'
                      : '自动'}
                </strong>
                {' · '}当前有效预算：
                <strong>{selectedModelRecord?.contextLength?.toLocaleString() ?? '未知'} tokens</strong>
              </p>
              <input
                type="number"
                min="1024"
                step="1"
                value={contextOverrideInput}
                disabled={!selectedModelRecord || contextModeDraft === 'auto' || contextSaveStatus === 'saving'}
                onChange={(event) => { setContextOverrideInput(event.target.value); setContextSaveStatus('idle'); setContextSaveError(null) }}
                placeholder="例如 1000000"
              />
              <p className="field-hint">
                Provider 上报：
                {selectedModelRecord?.reportedContextLength?.toLocaleString() ?? '未知'}；
                当前有效预算：
                {selectedModelRecord?.contextLength?.toLocaleString() ?? '未知'} tokens。
                自动使用目录值，未知时由运行时估算；Max / 自定义分别保存手工数值，不会向不认识该参数的 Provider 乱发 context_length。
              </p>
                <button
                  type="button"
                  className="ghost small"
                  disabled={!selectedModelRecord || contextSaveStatus === 'saving'}
                  onClick={() => void handleSaveContextStrategy(contextModeDraft)}
                >
                  {contextSaveStatus === 'saving' ? '保存中…' : '保存上下文上限'}
                </button>
                {contextSaveStatus === 'saved' ? <p className="field-hint" role="status">上下文设置已保存并核对。</p> : null}
                {contextSaveError ? <p className="field-error" role="alert">{contextSaveError}</p> : null}
            </div>

            <div className="section-title nested-prompt-title">
              <h2 className="ui-title">生图模型</h2>
              <p>与聊天模型分开配置。维尔需要画图时会自己根据当前上下文写 prompt；历史图片只按引用 ID 按需取用。</p>
            </div>
            <div className="field-group">
              <label className="toggle-control" htmlFor="imageGenerationEnabled">
                <input
                  id="imageGenerationEnabled"
                  type="checkbox"
                  checked={imageEnabled}
                  disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                  onChange={(event) => { setImageEnabled(event.target.checked); setImageSettingsStatus('idle') }}
                />
                <span>{imageEnabled ? '生图已开启' : '生图已关闭'}</span>
              </label>
              <p className="field-hint">关闭时普通聊天完全不附带生图工具；开启后仅增加一个轻量 generate_image 工具。</p>
            </div>
            <div className="field-group">
              <label htmlFor="imageProvider">生图 Provider</label>
              <select
                id="imageProvider"
                value={imageProviderId}
                disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                onChange={(event) => { setImageProviderId(event.target.value); setImageModelId(''); setImageSettingsStatus('idle') }}
              >
                <option value="">请选择 Provider</option>
                {imageProviders.map((provider) => (
                  <option key={provider.id} value={provider.id}>{provider.displayName}</option>
                ))}
              </select>
              <p className="field-hint">生图使用这个 Provider 自己的 API Key。OpenRouter 与 OpenAI-compatible Images API 都可用；参考图编辑能力取决于 Provider。</p>
            </div>
            <div className="field-group">
              <label htmlFor="imageModelId">生图模型</label>
              <select
                id="imageModelId"
                value={imageModelId}
                disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                onChange={(event) => { setImageModelId(event.target.value); setImageSettingsStatus('idle') }}
              >
                <option value="">选择已启用的生图模型</option>
                {imageProviderModels.map((model) => (
                  <option key={model.id} value={model.modelId}>{model.displayName || model.modelId}</option>
                ))}
                {imageModelId && !imageProviderModels.some((model) => model.modelId === imageModelId) ? (
                  <option value={imageModelId}>{imageModelId}（手动/旧配置）</option>
                ) : null}
              </select>
              {imageProviderId && imageProviderModels.length === 0 ? (
                <>
                  <p className="field-hint">模型目录暂时没标出 image_output。可以在下面手动填模型 ID 作为兼容兜底。</p>
                  <input
                    value={imageModelId}
                    disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                    placeholder="手动填写生图模型 ID"
                    onChange={(event) => { setImageModelId(event.target.value); setImageSettingsStatus('idle') }}
                  />
                </>
              ) : null}
            </div>
            <div className="field-group">
              <label htmlFor="imageAspectRatio">默认画幅</label>
              <select
                id="imageAspectRatio"
                value={imageAspectRatio}
                disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                onChange={(event) => { setImageAspectRatio(event.target.value); setImageSettingsStatus('idle') }}
              >
                {['1:1','3:2','2:3','4:3','3:4','16:9','9:16','21:9','auto'].map((ratio) => (
                  <option key={ratio} value={ratio}>{ratio}</option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="imageMaxReferences">最多参考图</label>
              <input
                id="imageMaxReferences"
                type="number"
                min="0"
                max="5"
                step="1"
                value={imageMaxReferences}
                disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                onChange={(event) => { setImageMaxReferences(Math.min(5, Math.max(0, Number(event.target.value) || 0))); setImageSettingsStatus('idle') }}
              />
            </div>
            <div className="field-group">
              <label className="toggle-control" htmlFor="imageAutoTool">
                <input
                  id="imageAutoTool"
                  type="checkbox"
                  checked={imageAllowAutoTool}
                  disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}
                  onChange={(event) => { setImageAllowAutoTool(event.target.checked); setImageSettingsStatus('idle') }}
                />
                <span>{imageAllowAutoTool ? '允许维尔按需调用' : '仅保留配置，不向聊天暴露工具'}</span>
              </label>
            </div>
            <div className="system-prompt-actions">
              <button type="button" className="primary" onClick={() => void handleSaveImageSettings()} disabled={!imageSettingsReady || imageSettingsStatus === 'saving'}>
                {imageSettingsStatus === 'saving' ? '保存中…' : '保存生图设置'}
              </button>
              {imageSettingsStatus === 'saved' ? <span className="system-prompt-status">生图设置已保存</span> : null}
              {imageSettingsStatus === 'error' && imageSettingsError ? <span className="field-error">{imageSettingsError}</span> : null}
                {!imageSettingsReady && (imageSettingsError
                  ? <button type="button" className="ghost small" onClick={() => setImageSettingsRetry(value => value + 1)}>重新读取生图设置</button>
                  : <span className="field-hint" role="status">正在读取生图设置…</span>)}
            </div>
          </div>
        ) : null}
      </section>

      <section id={settingsSectionElementId('reasoning')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('reasoning', setReasoningSectionExpanded)}
          aria-expanded={reasoningSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">🔮</span>
            <h2 className="ui-title">思考链</h2>
            <p>分别控制日常聊天与 RP是否请求思考链。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {reasoningSectionExpanded ? (
          <div className="accordion-content">
            <div className="field-group">
              <label htmlFor="chatReasoningEnabled">日常聊天思考链</label>
              <label className="toggle-control">
                <input
                  id="chatReasoningEnabled"
                  type="checkbox"
                  checked={draftChatReasoning}
                  onChange={(event) => handleChatReasoningToggle(event.target.checked)}
                />
                <span>{draftChatReasoning ? '已开启' : '已关闭'}</span>
              </label>
            </div>
            <div className="field-group">
              <label htmlFor="rpReasoningEnabled">RP 思考链</label>
              <label className="toggle-control">
                <input
                  id="rpReasoningEnabled"
                  type="checkbox"
                  checked={draftRpReasoning}
                  onChange={(event) => handleRpReasoningToggle(event.target.checked)}
                />
                <span>{draftRpReasoning ? '已开启' : '已关闭'}</span>
              </label>
            </div>
            <div className="field-group">
              <span className="reasoning-effort-label">日常聊天思考强度</span>
              <div className="reasoning-effort-current" aria-live="polite">
                <span>
                  当前：
                  <strong>{REASONING_EFFORT_OPTIONS.find((option) => option.value === draftChatReasoningEffort)?.label ?? draftChatReasoningEffort}</strong>
                </span>
                {settings && settings.chatReasoningEffort !== draftChatReasoningEffort ? (
                  <span className="reasoning-effort-save-state is-unsaved">未保存</span>
                ) : (
                  <span className="reasoning-effort-save-state">已保存</span>
                )}
              </div>
              <div className="reasoning-effort-control" role="radiogroup" aria-label="日常聊天思考强度">
                {REASONING_EFFORT_OPTIONS.map((option) => {
                  const isActive = draftChatReasoningEffort === option.value
                  return (
                    <button
                      key={`chat-${option.value}`}
                      type="button"
                      role="radio"
                      className={isActive ? 'reasoning-effort-button is-active' : 'reasoning-effort-button'}
                      aria-checked={isActive}
                      title={isActive ? `当前：${option.label}` : `切换为：${option.label}`}
                      onClick={() => handleChatReasoningEffortChange(option.value)}
                    >
                      <span className="reasoning-effort-check" aria-hidden="true">{isActive ? '✓' : ''}</span>
                      <span>{option.label}</span>
                    </button>
                  )
                })}
              </div>
              <p className="field-hint">自动：不发送固定 effort，由当前 Provider / 模型使用自己的默认强度。</p>
            </div>
            <div className="field-group">
              <span className="reasoning-effort-label">RP 思考强度</span>
              <div className="reasoning-effort-current" aria-live="polite">
                <span>
                  当前：
                  <strong>{REASONING_EFFORT_OPTIONS.find((option) => option.value === draftRpReasoningEffort)?.label ?? draftRpReasoningEffort}</strong>
                </span>
                {settings && settings.rpReasoningEffort !== draftRpReasoningEffort ? (
                  <span className="reasoning-effort-save-state is-unsaved">未保存</span>
                ) : (
                  <span className="reasoning-effort-save-state">已保存</span>
                )}
              </div>
              <div className="reasoning-effort-control" role="radiogroup" aria-label="RP 思考强度">
                {REASONING_EFFORT_OPTIONS.map((option) => {
                  const isActive = draftRpReasoningEffort === option.value
                  return (
                    <button
                      key={`rp-${option.value}`}
                      type="button"
                      role="radio"
                      className={isActive ? 'reasoning-effort-button is-active' : 'reasoning-effort-button'}
                      aria-checked={isActive}
                      title={isActive ? `当前：${option.label}` : `切换为：${option.label}`}
                      onClick={() => handleRpReasoningEffortChange(option.value)}
                    >
                      <span className="reasoning-effort-check" aria-hidden="true">{isActive ? '✓' : ''}</span>
                      <span>{option.label}</span>
                    </button>
                  )
                })}
              </div>
              <p className="field-hint">XHigh 会在支持它的上游原样发送；其余协议保守降到可安全表达的最高档。</p>
            </div>
            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                onClick={() => void handleSaveReasoningSettings()}
                disabled={!hasUnsavedReasoning || reasoningStatus === 'saving'}
              >
                {reasoningStatus === 'saving' ? '保存中…' : '保存思考设置'}
              </button>
              {hasUnsavedReasoning ? <span className="system-prompt-status">思考设置有未保存修改</span> : null}
              {reasoningStatus === 'saved' ? <span className="system-prompt-status">思考设置已保存</span> : null}
              {reasoningStatus === 'error' ? <span className="field-error">{reasoningError}</span> : null}
            </div>
          </div>
        ) : null}
      </section>

      

      <section id={settingsSectionElementId('compression')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('compression', setCompressionSectionExpanded)}
          aria-expanded={compressionSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">🧩</span>
            <h2 className="ui-title">上下文压缩</h2>
            <p>配置压缩触发阈值、保留条数与摘要预算；摘要模型在「文字与记忆模型」中选择。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {compressionSectionExpanded ? (
          <div className="accordion-content">
            <div className="compression-fields">
            <label className="toggle-control" htmlFor="compressionEnabled">
              <input
                id="compressionEnabled"
                type="checkbox"
                checked={compressionEnabled}
                onChange={(event) => {
                  setCompressionEnabled(event.target.checked)
                  setGenerationStatus('idle')
                }}
              />
              <span>{compressionEnabled ? '压缩已开启' : '压缩已关闭'}</span>
            </label>

            <label htmlFor="compressionRatio">触发比例 (0.1 - 0.95)</label>
            <input
              id="compressionRatio"
              type="number"
              min="0.1"
              max="0.95"
              step="0.05"
              value={compressionRatioInput}
              onChange={(event) => handleCompressionRatioChange(event.target.value)}
            />
            {errors.compressionRatio ? <span className="field-error">{errors.compressionRatio}</span> : null}

            <label htmlFor="compressionKeepRecent">保留最近消息数 (1 - 200)</label>
            <input
              id="compressionKeepRecent"
              type="number"
              min="1"
              max="200"
              step="1"
              value={compressionKeepRecentInput}
              onChange={(event) => handleCompressionKeepRecentChange(event.target.value)}
            />
            {errors.compressionKeepRecent ? <span className="field-error">{errors.compressionKeepRecent}</span> : null}

            <label htmlFor="compressionRefreshMessages">已有摘要刷新间隔 (0 - 200)</label>
            <input
              id="compressionRefreshMessages"
              type="number"
              min="0"
              max="200"
              step="1"
              value={compressionRefreshMessagesInput}
              onChange={(event) => handleCompressionRefreshMessagesChange(event.target.value)}
            />
            {errors.compressionRefreshMessages ? <span className="field-error">{errors.compressionRefreshMessages}</span> : null}
            <p className="field-hint">默认 12。首次摘要遵循上下文阈值；已有摘要每累计这么多条可压缩消息即可刷新，并保留设定数量的近期原文。0 只暂停自动刷新，手动“立即摘要”仍可用。</p>

            <label htmlFor="chatSummaryMaxTokens">Chat 摘要最大输出 Token</label>
            <input
              id="chatSummaryMaxTokens"
              type="number"
              min="128"
              max={MAX_OUTPUT_TOKENS_HARD_LIMIT}
              step="128"
              value={chatSummaryMaxTokensInput}
              onChange={(event) => handleChatSummaryMaxTokensChange(event.target.value)}
            />
            {errors.chatSummaryMaxTokens ? <span className="field-error">{errors.chatSummaryMaxTokens}</span> : null}

            <label htmlFor="rpSummaryMaxTokens">RP 摘要最大输出 Token</label>
            <input
              id="rpSummaryMaxTokens"
              type="number"
              min="128"
              max={MAX_OUTPUT_TOKENS_HARD_LIMIT}
              step="128"
              value={rpSummaryMaxTokensInput}
              onChange={(event) => handleRpSummaryMaxTokensChange(event.target.value)}
            />
            {errors.rpSummaryMaxTokens ? <span className="field-error">{errors.rpSummaryMaxTokens}</span> : null}
            <p className="field-hint">这两个值是真正传给 Summarizer 的输出预算；可按摘要模型、费用和连续性需求调整，不再由后台固定。</p>

            
            </div>
            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                onClick={() => void handleSaveGenerationSettings()}
                disabled={!hasUnsavedGeneration || !generationDraftValid || generationStatus === 'saving'}
              >
                {generationStatus === 'saving' ? '保存中…' : '保存压缩参数'}
              </button>
              {hasUnsavedGeneration ? <span className="system-prompt-status">有未保存修改</span> : null}
              {generationStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
              {generationStatus === 'error' ? <span className="field-error">{generationError}</span> : null}
            </div>
          </div>
        ) : null}
      </section>

      <section id={settingsSectionElementId('workflow-instructions')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('workflow-instructions', setWorkflowInstructionsSectionExpanded)}
          aria-expanded={workflowInstructionsSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">📚</span>
            <h2 className="ui-title">工作流与外部规范</h2>
            <p>导入 Markdown / TXT，按位置挂载固定规范与示范，并保存可复用方案。不同聊天线程可独立选择。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {workflowInstructionsSectionExpanded ? (
          <div className="accordion-content">
            {user ? (
              <>
                <WorkflowInstructionSettingsPanel userId={user.id} />
                <PluginHostSettingsPanel userId={user.id} />
              </>
            ) : (
              <p className="field-hint">登录后可编辑并同步工作流、外部规范与 Agent Plugin Host。</p>
            )}
          </div>
        ) : null}
      </section>

      <section id={settingsSectionElementId('fallback-prompt')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('fallback-prompt', setSystemPromptSectionExpanded)}
          aria-expanded={systemPromptSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">📝</span>
            <h2 className="ui-title">兼容回退提示词</h2>
            <p>仅在版本化 Prompt 管线暂时不可用时接管普通会话；通常无需编辑。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {systemPromptSectionExpanded ? (
          <div className="accordion-content">
            <textarea
              className="system-prompt"
              placeholder="兼容回退用完整系统提示词。正常会话优先使用 Prompt Library 的 CORE / BEHAVIOR / CONSTRAINTS / USER BACKGROUND。"
              value={draftSystemPrompt}
              onChange={(event) => handleSystemPromptChange(event.target.value)}
            />
            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                disabled={!hasUnsavedSystemPrompt}
                onClick={() => void handleSaveSystemPrompt()}
              >
                保存
              </button>
              {systemPromptStatus === 'saved' ? (
                <span className="system-prompt-status">已保存</span>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      <section id={settingsSectionElementId('snack')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('snack', setSnackSectionExpanded)}
          aria-expanded={snackSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">✎</span>
            <h2 className="ui-title">轻量评论</h2>
            <p>控制轻量动态/评论界面的短回复；基础系统提示词保持不变。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {snackSectionExpanded ? (
          <div className="accordion-content">
            <textarea
              className="system-prompt"
              value={draftSnackSystemPrompt}
              onChange={(event) => handleSnackOverlayChange(event.target.value)}
            />
            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                disabled={!hasUnsavedSnackOverlay}
                onClick={() => void handleSaveSnackOverlay()}
              >
                保存
              </button>
              <button type="button" className="ghost" onClick={handleResetSnackOverlay}>
                恢复默认
              </button>
              {snackOverlayStatus === 'saved' ? (
                <span className="system-prompt-status">已保存</span>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      <section id={settingsSectionElementId('syzygy')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('syzygy', setSyzygySectionExpanded)}
          aria-expanded={syzygySectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">◆</span>
            <h2 className="ui-title">Veyr 动态</h2>
            <p>控制短观察生成与评论回复的提示词。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {syzygySectionExpanded ? (
          <div className="accordion-content">
            <div className="section-title">
              <h2 className="ui-title">短观察生成</h2>
              <p>决定 Veyr 主动写短观察时的语气、长度与事实边界。</p>
            </div>
            <textarea
              className="system-prompt"
              value={draftSyzygyPostPrompt}
              onChange={(event) => handleSyzygyPostPromptChange(event.target.value)}
            />
            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                disabled={!hasUnsavedSyzygyPostPrompt}
                onClick={() => void handleSaveSyzygyPostPrompt()}
              >
                保存
              </button>
              <button type="button" className="ghost" onClick={handleResetSyzygyPostPrompt}>
                恢复默认
              </button>
              {syzygyPostStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
            </div>

            <div className="section-title nested-prompt-title">
              <h2 className="ui-title">评论回复</h2>
              <p>决定 Veyr 回复咪咪留言时的语气、长度与连续性。</p>
            </div>
            <textarea
              className="system-prompt"
              value={draftSyzygyReplyPrompt}
              onChange={(event) => handleSyzygyReplyPromptChange(event.target.value)}
            />
            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                disabled={!hasUnsavedSyzygyReplyPrompt}
                onClick={() => void handleSaveSyzygyReplyPrompt()}
              >
                保存
              </button>
              <button type="button" className="ghost" onClick={handleResetSyzygyReplyPrompt}>
                恢复默认
              </button>
              {syzygyReplyStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
            </div>
          </div>
        ) : null}
      </section>

      <section id={settingsSectionElementId('letter')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('letter', setLetterSectionExpanded)}
          aria-expanded={letterSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">💌</span>
            <h2 className="ui-title">来信</h2>
            <p>控制来信生成时的语气、长度与表达方式。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {letterSectionExpanded ? (
          <div className="accordion-content">
            <textarea
              className="system-prompt"
              value={draftLetterReplyPrompt}
              onChange={(event) => handleLetterReplyPromptChange(event.target.value)}
            />
            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                disabled={!hasUnsavedLetterReplyPrompt}
                onClick={() => void handleSaveLetterReplyPrompt()}
              >
                保存
              </button>
              <button type="button" className="ghost" onClick={handleResetLetterReplyPrompt}>
                恢复默认
              </button>
              {hasUnsavedLetterReplyPrompt ? <span className="system-prompt-status">有未保存修改</span> : null}
              {letterReplyStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
            </div>
          </div>
        ) : null}
      </section>

      <section id={settingsSectionElementId('bubble-chat')} className="settings-section" role="listitem">
        <button
          type="button"
          className="collapse-header"
          onClick={() => toggleSettingsSection('bubble-chat', setBubbleChatSectionExpanded)}
          aria-expanded={bubbleChatSectionExpanded}
        >
          <span className="section-title">
            <span className="section-icon" aria-hidden="true">◌</span>
            <h2 className="ui-title">气泡聊天（Game Mode）</h2>
            <p>配置游戏模式中气泡聊天的模型、提示词与生成参数。</p>
          </span>
          <span className="collapse-indicator" aria-hidden="true">›</span>
        </button>
        {bubbleChatSectionExpanded ? (
          <div className="accordion-content">
            <div className="field-group">
              <label htmlFor="bubbleChatModel">气泡聊天模型</label>
              <select
                id="bubbleChatModel"
                value={draftBubbleChatModel ?? ''}
                onChange={(event) => {
                  const next = event.target.value.trim()
                  setDraftBubbleChatModel(next.length > 0 ? next : null)
                  setBubbleChatStatus('idle')
                }}
              >
                <option value="">跟随默认模型（{draftDefaultModel}）</option>
                {draftEnabledModels.map((modelId) => (
                  <option key={modelId} value={modelId}>
                    {catalogMap.get(modelId) ?? modelId}
                  </option>
                ))}
              </select>
              <p className="field-hint">未设置时使用全局默认模型。</p>
            </div>

            <div className="section-title nested-prompt-title">
              <h2 className="ui-title">气泡聊天提示词</h2>
              <p>控制气泡聊天中 Veyr 的语气与风格，独立于完整聊天的系统提示词。</p>
            </div>
            <textarea
              className="system-prompt"
              value={draftBubbleChatPrompt}
              onChange={(event) => {
                setDraftBubbleChatPrompt(event.target.value)
                if (bubbleChatStatus !== 'idle') {
                  setBubbleChatStatus('idle')
                }
              }}
            />

            <div className="field-group">
              <label htmlFor="bubbleChatTemperature">气泡聊天温度 (0 - 2)</label>
              <input
                id="bubbleChatTemperature"
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={draftBubbleChatTemperatureInput}
                onChange={(event) => {
                  setDraftBubbleChatTemperatureInput(event.target.value)
                  setBubbleChatStatus('idle')
                }}
              />
              {!bubbleChatTemperatureValid ? <span className="field-error">温度需在 0 到 2 之间</span> : null}
            </div>

            <div className="field-group">
              <label htmlFor="bubbleChatMaxTokens">气泡聊天最大 tokens (32 - 1000)</label>
              <input
                id="bubbleChatMaxTokens"
                type="number"
                min="32"
                max="1000"
                step="1"
                value={draftBubbleChatMaxTokensInput}
                onChange={(event) => {
                  setDraftBubbleChatMaxTokensInput(event.target.value)
                  setBubbleChatStatus('idle')
                }}
              />
              {!bubbleChatMaxTokensValid ? <span className="field-error">最大 token 需在 32 到 1000 之间</span> : null}
            </div>

            <div className="system-prompt-actions">
              <button
                type="button"
                className="primary"
                disabled={!hasUnsavedBubbleChat || !bubbleChatDraftValid || bubbleChatStatus === 'saving'}
                onClick={() => void handleSaveBubbleChatSettings()}
              >
                {bubbleChatStatus === 'saving' ? '保存中…' : '保存'}
              </button>
              <button type="button" className="ghost" onClick={handleResetBubbleChatPrompt}>
                恢复默认提示词
              </button>
              {hasUnsavedBubbleChat ? <span className="system-prompt-status">有未保存修改</span> : null}
              {bubbleChatStatus === 'saved' ? <span className="system-prompt-status">已保存</span> : null}
              {bubbleChatStatus === 'error' ? <span className="field-error">保存失败，请稍后重试。</span> : null}
            </div>
          </div>
        ) : null}
      </section>

        </div>
        <section className="settings-section app-update-settings-section" role="listitem">
          <AppUpdateSettingsPanel />
        </section>
      </div>

      <ConfirmDialog
        open={pendingDetachProviderId !== null}
        title="停止使用这个 Provider？"
        description={
          pendingProviderSafety
            ? `「${pendingProviderSafety.displayName}」会解除当前用途${pendingProviderUses.length ? `（${pendingProviderUses.join('、')}）` : ''}，Provider、API Key 和已登记模型都会保留。以后可以重新选择。若它是唯一可切换的聊天 Provider，系统会保留现状并给出错误提示。`
            : '停止使用只解除运行时绑定，Provider、API Key 和模型都会保留。'
        }
        confirmLabel={providerDependencyLoading ? '正在检查…' : '停止使用'}
        cancelLabel="取消"
        onCancel={() => {
          setPendingDetachProviderId(null)
          setProviderDependencyReport(null)
        }}
        onConfirm={() => {
          if (!providerDependencyLoading) void handleStopUsingProvider()
        }}
      />

      <ConfirmDialog
        open={pendingDeleteProviderId !== null}
        title="移到 Provider 回收站？"
        description={
          pendingProviderSafety
            ? `「${pendingProviderSafety.displayName}」会从当前运行时移除${pendingProviderUses.length ? `，并暂时解除：${pendingProviderUses.join('、')}` : ''}。API Key、已启用模型和可恢复绑定会保存在回收快照中，可以恢复。${providerDependencyReport?.historicalChatAssets ? ` 另有 ${providerDependencyReport.historicalChatAssets} 个历史图片资产会保留来源快照。` : ''}`
            : 'Provider、API Key、模型和可恢复绑定会进入回收站，可以恢复。'
        }
        confirmLabel={providerDependencyLoading ? '正在检查…' : '移到回收站'}
        cancelLabel="取消"
        onCancel={() => {
          setPendingDeleteProviderId(null)
          setProviderDependencyReport(null)
        }}
        onConfirm={() => {
          if (!providerDependencyLoading) void handleDeleteProvider()
        }}
      />

      <ConfirmDialog
        open={pendingPurgeTrashId !== null}
        title="永久清除这个 Provider 回收快照？"
        description={
          pendingPurgeTrash
            ? `「${pendingPurgeTrash.displayName}」的回收快照、API Key 和恢复信息会被永久清除。这个动作无法从 Veyr 回收站恢复。`
            : '这个 Provider 回收快照会被永久清除。'
        }
        confirmLabel="永久清除"
        cancelLabel="取消"
        onCancel={() => setPendingPurgeTrashId(null)}
        onConfirm={() => void handlePurgeProviderTrash()}
      />

      <ConfirmDialog
        open={pendingDisable !== null}
        title="停用这个模型？"
        description={`将停用「${pendingDisable?.modelId ?? ''}」。停用后模型会从 Veyr 模型库移除，并不会删除云端数据。`}
        confirmLabel="停用"
        onCancel={() => setPendingDisable(null)}
        onConfirm={handleDisableModel}
      />

      <ConfirmDialog
        open={showUnsavedPromptDialog}
        title="有未保存的系统提示词"
        description="离开当前页面前是否保存修改？"
        confirmLabel="保存并离开"
        cancelLabel="取消"
        neutralLabel="不保存离开"
        onCancel={handleStayOnPage}
        onNeutral={handleLeaveWithoutSave}
        onConfirm={handleSaveAndLeave}
      />
    </div>
  )
}

export default SettingsPage
