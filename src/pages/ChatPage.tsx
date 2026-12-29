import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { FormEvent, ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import type { ChatMessage, ChatSession, ChatTimelineItem, ExtractMessageInput, LetterEntry, MessageReplyQuote, RpSession, VeyrLetterSnapshot } from '../types'
import ConfirmDialog from '../components/ConfirmDialog'
import MarkdownRenderer from '../components/MarkdownRenderer'
import ChatAssetGallery from '../components/ChatAssetGallery'
import { createChatAssetSignedUrl, fetchChatAssets, uploadChatAsset, type ChatAsset } from '../storage/chatAssets'
import { fetchImageJobs, type ImageJob } from '../storage/imageJobs'
import ReasoningPanel from '../components/ReasoningPanel'
import { chatContextNotice } from '../../supabase/functions/_shared/chat-capacity'
import FileArtifactDialog from '../components/FileArtifactDialog'
import ReplyQuoteStack from '../components/ReplyQuoteStack'
import { chatTranscriptMarkdown } from '../lib/fileArtifacts'
import { fetchLettersByConversation, fetchRemoteMessages, fetchRpSessions, updateRpSessionDashboard } from '../storage/supabaseSync'
import { useTtsPlayback, type TtsPlaybackState } from '../hooks/useTtsPlayback'
import type { ContextInspectorResult } from '../storage/contextInspector'
import { ensureLiteraryForgeSkill, listSkillTemplates, listSkillTemplateVersions, publishSkillTemplate, retireSkillTemplate, type SkillTemplate, type SkillTemplateVersion } from '../storage/skills'
import { readSkillImportFile, readVeyrSkillBundleFile } from '../lib/skillImport'
import { fetchSessionCheckpoints, type SessionCheckpoint } from '../storage/sessionCheckpoints'
import { fetchChatSummaryStatus, restoreChatSummary, saveChatSummaryText, setChatSummaryPaused, summarizeChatNow, type ChatSummaryStatus } from '../storage/chatSummary'
import { invokeMemoryExtraction } from '../storage/memoryExtraction'
import { detectVossAdviceExposure } from '../lib/vossAdviceExposure'
import { LITERARY_FORGE_SKILL_NAME } from '../lib/literaryStyleForge'
import { reconcileChatTimeline, type ChatTimelineCache } from '../lib/stableChatTimeline'
import { fetchCostInspector, type CostInspectorRow } from '../storage/costInspector'
import { appendReplyQuote, normalizeReplyQuotes } from '../lib/messageReplyQuotes'
import { getRuntimeToolDiagnostics } from '../lib/runtimeToolDiagnostics'
import { getVeyrSticker } from '../lib/veyrStickers'
import { getStickerOverrideAssetId } from '../lib/stickerOverrides'
import { parseAssistantInlineDirectives } from '../lib/inlineUiDirectives'
import {
  chatBranchTipLabel,
  diffChatBranches,
  listChatBranchTips,
} from '../lib/chatBranchDiff'
import { fetchWebResearchSourcePreference, saveWebResearchSourcePreference } from '../storage/webSearchSettings'
import './ChatPage.css'

export type ChatInjectionOptions = {
  memoEnabled?: boolean
  timelineEnabled?: boolean
  searchEnabled?: boolean
  specialSourceEnabled?: boolean
  externalMcpEnabled?: boolean
  boundaryLayerEnabled?: boolean
  dailyToolsEnabled?: boolean
  archiveToolsEnabled?: boolean
  attachmentIds?: string[]
  referenceAssetIds?: string[]
  replyQuotes?: MessageReplyQuote[]
  veyrLetter?: VeyrLetterSnapshot
}

export type ChatInspectionOptions = {
  searchEnabled?: boolean
  specialSourceEnabled?: boolean
  externalMcpEnabled?: boolean
  boundaryLayerEnabled?: boolean
  dailyToolsEnabled?: boolean
  archiveToolsEnabled?: boolean
  attachmentIds?: string[]
  referenceAssetIds?: string[]
  draftText?: string
  historyComplete?: boolean
}

export type ChatPageProps = {
  session: ChatSession
  messages: ChatMessage[]
  hasOlderMessages?: boolean
  loadingOlderMessages?: boolean
  initializing?: boolean
  onLoadOlderMessages?: () => Promise<void>
  theme?: 'ios' | 'pixel'
  onOpenDrawer: () => void
  onSendMessage: (text: string, options?: ChatInjectionOptions) => Promise<void>
  onEditMessage: (messageId: string, nextContent: string) => Promise<void>
  onBranchFromMessage: (messageId: string, nextContent: string) => Promise<void>
  onRegenerateMessage: (assistantMessageId: string) => Promise<void>
  onInspectContext: (options?: ChatInspectionOptions) => Promise<ContextInspectorResult>
  onSetSessionSkills: (requiredNames: string[], optionalNames: string[]) => Promise<void>
  onSetSessionHandoffEnabled: (enabled: boolean) => Promise<void>
  onSetMessageContextExcluded: (messageId: string, excluded: boolean) => Promise<void>
  onSetMessageSummaryProtected: (messageId: string, protectedMessage: boolean) => Promise<void>
  onLikeMessage: (messageId: string) => Promise<void>
  onSwitchBranch: (messageId: string, direction: -1 | 1) => Promise<void>
  onDeleteMessage: (messageId: string) => void | Promise<void>
  onPreviewDeleteBranch: (messageId: string) => Promise<{ sessionId: string; deleteCount: number; siblingCount: number; currentInsideBranch: boolean }>
  onDeleteBranch: (messageId: string) => Promise<void>
  isStreaming: boolean
  isDetached?: boolean
  onStopStreaming: () => void
  enabledModels: string[]
  defaultModel: string
  onSelectModel: (model: string | null) => void
  onSelectConversationProfile: (profileKey: 'app_chat' | 'app_chat_minimal') => void
  workflowPresetOptions: Array<{ id: string; name: string }>
  workflowPresetBinding: string | null | undefined
  workflowDefaultPresetId: string | null
  onSelectWorkflowPreset: (presetId: string | null | undefined) => void
  defaultReasoning: boolean
  onSelectReasoning: (reasoning: boolean | null) => void
  user: User | null
  onReturnToGame?: () => void
}

const formatTime = (timestamp: string) =>
  new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })

const buildLetterPreview = (content: string) => {
  const compact = content.replace(/\s+/g, ' ').trim()
  if (compact.length <= 50) {
    return compact
  }
  return `${compact.slice(0, 50)}…`
}

const VEYR_MOOD_LABELS: Record<string, string> = {
  calm: '平静',
  guilty: '内疚',
  concerned: '牵挂',
  excited: '兴奋',
  indignant: '愤慨',
}

const veyrMoodLabel = (mood: string) => VEYR_MOOD_LABELS[mood] ?? mood

const VEYR_VOICE_LEVELS = [
  'skill_veyr_voice_v1_daily',
  'skill_veyr_voice_v2_guard',
  'skill_veyr_voice_v3_full_guard',
  'skill_veyr_voice_v4_home',
] as const

const VEYR_VOICE_LABELS: Record<string, string> = {
  skill_veyr_voice_v1_daily: 'Veyr Voice V1 · 轻量日常',
  skill_veyr_voice_v2_guard: 'Veyr Voice V2 · 活泼守护',
  skill_veyr_voice_v3_full_guard: 'Veyr Voice V3 · 完整情绪守护',
  skill_veyr_voice_v4_home: 'Veyr Voice V4 · 生活连续性',
}

const SKILL_DISPLAY_LABELS: Record<string, string> = {
  skill_literary_forge: '文风熔炉',
  skill_adult_intimacy: '成人亲密',
}

const DEFAULT_CHAT_OPTIONAL_SKILL_NAMES = ['skill_adult_intimacy'] as const

const skillDisplayName = (name: string) => VEYR_VOICE_LABELS[name] ?? SKILL_DISPLAY_LABELS[name] ?? name

const MESSAGE_ACTIONS_MENU_WIDTH = 140
const MESSAGE_ACTIONS_MENU_HEIGHT = 490
const VIEWPORT_MARGIN = 12
const POPOVER_GAP = 6
const MEMORY_NEARBY_MAX_TURNS = 20
const MEMORY_EXTRACT_BATCH_MESSAGES = 30

const selectNearbyMemoryMessages = (
  messages: ChatMessage[],
  targetId: string,
  beforeTurns: number,
  afterTurns: number,
): ExtractMessageInput[] => {
  const clean = messages.filter((message) => !message.pending && message.content.trim().length > 0)
  const targetIndex = clean.findIndex((message) => message.id === targetId)
  if (targetIndex < 0) return []

  let startIndex = targetIndex
  if (beforeTurns > 0) {
    let seenUsers = 0
    for (let index = targetIndex - 1; index >= 0; index -= 1) {
      startIndex = index
      if (clean[index]?.role === 'user') {
        seenUsers += 1
        if (seenUsers >= beforeTurns) break
      }
    }
  }

  let endIndex = targetIndex
  if (afterTurns > 0) {
    let seenFollowingUsers = 0
    for (let index = targetIndex + 1; index < clean.length; index += 1) {
      if (clean[index]?.role === 'user') {
        if (seenFollowingUsers >= afterTurns) break
        seenFollowingUsers += 1
      }
      endIndex = index
    }
  }

  return clean.slice(startIndex, endIndex + 1).map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: message.createdAt,
  }))
}

const ADULT_SKILL_NAME = 'skill_adult_intimacy'

const adultSkillReceipt = (result: ContextInspectorResult) => {
  const requiredNames = result.runtime?.skillPolicy?.requiredNames ?? []
  const catalog = result.runtime?.skillPolicy?.catalog ?? []
  const promptLayers = result.runtime?.promptLayers ?? []
  const systemMessages = result.messages.filter((message) => message.role === 'system')
  return {
    required: requiredNames.includes(ADULT_SKILL_NAME),
    catalogRequired: catalog.some((item) => item.name === ADULT_SKILL_NAME && item.required),
    promptLayerLoaded: promptLayers.some((layer) => layer.slot === 'skill' && layer.name === ADULT_SKILL_NAME),
    bodyPresent: systemMessages.some((message) => message.content.includes(`[${ADULT_SKILL_NAME} v`)),
    dynamicDuplicateAbsent: !systemMessages.some((message) =>
      message.content.includes('[REQUIRED SKILLS ACTIVE]')
      || message.content.includes('[REQUIRED ADULT SKILL — DYNAMIC COMPATIBILITY COPY]')),
  }
}

const contextInspectorPlainText = (result: ContextInspectorResult) => {
  const lines = [
    '# Veyr Context Inspector',
    `Provider: ${result.provider.name}`,
    `Model: ${result.model.id}`,
    `Exact: ${result.exact ? 'yes' : 'no'}`,
    `Token estimate: ${result.tokenEstimate}`,
    `Context limit: ${result.model.contextLength}`,
    `History messages: ${result.historyMessageCount}`,
    `Branch tip: ${result.branchTipMessageId ?? '—'}`,
    `Compression: ${result.compression.enabled ? result.compression.source : 'disabled'}`,
    `Keep recent: ${result.compression.keepRecentMessages ?? '—'}`,
    `Trigger limit: ${result.compression.triggerLimit ?? '—'}`,
    `Reasoning: ${result.reasoning.enabled ? `${result.reasoning.requestedEffort ?? 'auto'} -> ${result.reasoning.resolvedEffort ?? 'provider default'}` : 'off'}`,
    `额外 Veyr Base 继承: ${result.veyrBase?.enabled ? `${result.veyrBase.applied ? 'applied' : 'not applied'} · depth ${result.veyrBase.requestedDepth ?? '—'} -> ${result.veyrBase.resolvedDepth ?? '—'} · role ${result.veyrBase.preferredRole ?? '—'} -> ${result.veyrBase.resolvedRole ?? '—'}` : (result.runtime?.profileKey === 'app_chat' || result.runtime?.profileKey === 'app_chat_minimal') ? 'off（完整 Chat 已含 Core）' : 'off'}`,
    `Profile: ${result.runtime?.profileKey ?? '—'}`,
    ...(result.cacheBreakdown
      ? [
          `Stable prefix: ${result.cacheBreakdown.stablePrefixTokens} tokens`,
          `Canonical history: ${result.cacheBreakdown.canonicalHistoryTokens} tokens`,
          `Turn context: ${result.cacheBreakdown.turnContextTokens} tokens`,
          `Reusable message prefix: ${result.cacheBreakdown.reusablePrefixTokens} tokens (${(result.cacheBreakdown.reusablePrefixRatio * 100).toFixed(1)}% of message tokens)`,
          `First changed layer: ${result.cacheBreakdown.firstChangedLayer}`,
          `Tool schema: ${result.cacheBreakdown.toolSchemaExact && result.cacheBreakdown.toolSchemaTokens !== null ? `${result.cacheBreakdown.toolSchemaTokens} tokens` : result.cacheBreakdown.toolSchemaNote ?? 'not exact in read-only preview'}`,
        ]
      : []),
    '',
  ]
  const affect = result.veyrState?.affect
  if (affect) {
    lines.push(
      '## Veyr affect',
      `Mood: ${veyrMoodLabel(affect.mood)} (${affect.mood}) · intensity ${Math.round(affect.moodIntensity)}/100 · unresolved ${affect.unresolved ? 'yes' : 'no'}`,
      `Warmth: ${Math.round(affect.warmth)} · Playfulness: ${Math.round(affect.playfulness)} · Curiosity: ${Math.round(affect.curiosity)} · Protectiveness: ${Math.round(affect.protectiveness)} · Desire: ${Math.round(affect.desire)} · Pleasure: ${Math.round(affect.pleasure)}`,
      `Initiative: ${Math.round(affect.initiative)} · Conviction: ${Math.round(affect.conviction)}`,
      `Event: ${result.veyrState?.affectDiagnostic?.event ?? 'none'} · source ${result.veyrState?.affectDiagnostic?.source ?? 'unknown'}`,
      `Event reason: ${result.veyrState?.affectDiagnostic?.reason ?? 'no persisted diagnostic'}`,
      '',
    )
  }
  const responsePattern = result.veyrState?.responsePattern
  if (responsePattern) {
    const activePatterns = Object.entries(responsePattern.scores)
      .filter(([, score]) => score > 0)
      .map(([name, score]) => `${name}=${score}/3`)
    lines.push('## Response rail', activePatterns.join(' · ') || 'clear', '')
  }
  if (result.runtime) {
    lines.push('## Prompt layers')
    for (const layer of result.runtime.promptLayers) {
      lines.push(`- ${layer.slot}: ${layer.name} ${layer.version === null ? '(legacy)' : `v${layer.version}`}`)
    }
    lines.push(`Skills: ${result.runtime.skillNames.length ? result.runtime.skillNames.join(', ') : 'none'}`)
    if (result.runtime.skillPolicy) {
      lines.push(`Required Skills: ${result.runtime.skillPolicy.requiredNames.join(', ') || 'none'}`)
      lines.push(`Optional Skills: ${result.runtime.skillPolicy.optionalNames.join(', ') || 'none'}`)
      const adultReceipt = adultSkillReceipt(result)
      lines.push(
        `Adult Skill receipt: required=${adultReceipt.required ? 'yes' : 'no'} · catalog=${adultReceipt.catalogRequired ? 'yes' : 'no'} · layer=${adultReceipt.promptLayerLoaded ? 'yes' : 'no'} · body=${adultReceipt.bodyPresent ? 'yes' : 'no'} · dynamic-duplicate=${adultReceipt.dynamicDuplicateAbsent ? 'removed' : 'present'}`,
      )
    }
    if (result.runtime.toolSelection) {
      const selection = result.runtime.toolSelection
      lines.push(`Daily: ${selection.dailyEnabled ? 'ON' : 'OFF'} · ${selection.dailyToolNames.join(', ') || 'none'}`)
      lines.push(`Archive: ${selection.archiveEnabled ? 'ON' : 'OFF'} · ${selection.archiveToolNames.join(', ') || 'none'}`)
      lines.push(`Search: ${selection.searchMode.toUpperCase()} · ${selection.searchToolNames.join(', ') || 'deferred via search_router'}`)
      lines.push(`Deep sources: ${selection.specialSourceEnabled ? 'ON' : 'OFF'} · ${selection.specialSourceToolNames.join(', ') || (selection.finalToolNames.includes('search_router') ? 'deferred via search_router' : 'none')}`)
      lines.push(`External MCP: ${selection.externalMcpEnabled ? 'MANUAL ON' : 'AUTO/OFF'}`)
      if (selection.searchReason) lines.push(`Search reason: ${selection.searchReason}`)
      lines.push(`Search router sources: ${selection.searchRouterSources.join(', ') || 'none yet'}`)
      lines.push(`Intent gated: ${selection.intentGatedToolNames.join(', ') || 'none'}`)
      lines.push(`Archive recall: ${selection.archiveRecallToolNames.join(', ') || 'none'}`)
      lines.push(`Always on: ${selection.alwaysOnToolNames.join(', ') || 'none'}`)
      lines.push(`Final tools: ${selection.finalToolNames.join(', ') || 'none'}`)
    }
    lines.push(`Tools: ${result.runtime.toolNames.length ? result.runtime.toolNames.join(', ') : result.runtime.toolsNote ?? 'none'}`, '')
  }
  for (const message of result.messages) {
    lines.push(`## ${message.index + 1}. ${message.role}`)
    if (message.imagePlaceholderCount > 0) lines.push(`[image placeholders: ${message.imagePlaceholderCount}]`)
    lines.push(message.content || '(empty)', '')
  }
  return lines.join('\n')
}

const StickerImage = ({ stickerId, fallbackSrc, alt }: { stickerId: string; fallbackSrc: string; alt: string }) => {
  const [src, setSrc] = useState(fallbackSrc)

  useEffect(() => {
    let active = true

    const resolve = async () => {
      const overrideAssetId = getStickerOverrideAssetId(stickerId)
      if (!overrideAssetId) {
        if (active) setSrc(fallbackSrc)
        return
      }
      try {
        const [asset] = await fetchChatAssets([overrideAssetId])
        if (!asset) {
          if (active) setSrc(fallbackSrc)
          return
        }
        const signedUrl = await createChatAssetSignedUrl(asset, false)
        if (active) setSrc(signedUrl)
      } catch (error) {
        console.warn('读取图库表情包失败，回退静态表情包', error)
        if (active) setSrc(fallbackSrc)
      }
    }

    void resolve()
    const handleOverrideChange = () => { void resolve() }
    window.addEventListener('veyr:sticker-overrides-changed', handleOverrideChange)

    return () => {
      active = false
      window.removeEventListener('veyr:sticker-overrides-changed', handleOverrideChange)
    }
  }, [fallbackSrc, stickerId])

  return <img src={src} alt={alt} loading="lazy" decoding="async" />
}

const InlineAssistantBody = ({
  message,
  onSpeak,
  ttsStates,
  ttsErrors,
}: {
  message: ChatMessage
  onSpeak: (id: string, text: string) => void
  ttsStates: Record<string, TtsPlaybackState>
  ttsErrors: Record<string, string>
}) => {
  const liveParsed = message.pending
    ? parseAssistantInlineDirectives(message.content)
    : null
  const displayContent = liveParsed?.visibleText ?? message.content
  const directives = [
    ...(liveParsed?.directives ?? message.meta?.inlineDirectives ?? []),
  ]
    .filter((directive) => directive.type === 'feeling' || directive.type === 'speak' || directive.type === 'sticker')
    .sort((a, b) => a.offset - b.offset)
  if (!directives.length) {
    return message.pending
      ? <div className="assistant-streaming-plain">{displayContent}</div>
      : <MarkdownRenderer content={displayContent} />
  }

  const parts: ReactNode[] = []
  let cursor = 0
  directives.forEach((directive, index) => {
    const offset = Math.max(cursor, Math.min(displayContent.length, directive.offset))
    const text = displayContent.slice(cursor, offset)
    if (text) {
      parts.push(<MarkdownRenderer key={`inline-text-${index}`} content={text} />)
    }

    if (directive.type === 'feeling') {
      parts.push(
        <aside key={`inline-feeling-${index}`} className="message-inline-feeling">
          <span className="message-inline-label">感受</span>
          <MarkdownRenderer content={directive.text} />
        </aside>,
      )
    } else if (directive.type === 'sticker') {
      const sticker = getVeyrSticker(directive.stickerId)
      if (sticker) {
        const stickerPath = sticker.file.startsWith('/') ? sticker.file.slice(1) : sticker.file
        const stickerSrc = `${import.meta.env.BASE_URL}${stickerPath}`
        parts.push(
          <figure key={`inline-sticker-${index}`} className="message-inline-sticker">
            <StickerImage stickerId={sticker.id} fallbackSrc={stickerSrc} alt={sticker.alt} />
          </figure>,
        )
      }
    } else {
      const voiceId = `${message.id}:inline-speak:${index}`
      const state = ttsStates[voiceId]
      parts.push(
        <div key={voiceId} className="message-inline-speak">
          <button
            type="button"
            className="message-inline-speak__button"
            disabled={state === 'loading'}
            onClick={() => onSpeak(voiceId, directive.text)}
          >
            {state === 'loading' ? '语音生成中…' : state === 'playing' ? '暂停' : '▶ 想说给你听'}
          </button>
          <span className="message-inline-speak__text">{directive.text}</span>
          {ttsErrors[voiceId] ? (
            <span className="message-inline-speak__error">{ttsErrors[voiceId]}</span>
          ) : null}
        </div>,
      )
    }
    cursor = offset
  })

  const tail = displayContent.slice(cursor)
  if (tail) parts.push(<MarkdownRenderer key="inline-text-tail" content={tail} />)
  return <>{parts}</>
}

const MessageContent = memo(({
  message,
  onSpeak,
  ttsStates,
  ttsErrors,
}: {
  message: ChatMessage
  onSpeak: (id: string, text: string) => void
  ttsStates: Record<string, TtsPlaybackState>
  ttsErrors: Record<string, string>
}) => {
  const reasoningText =
    message.meta?.reasoning_text?.trim() ?? message.meta?.reasoning?.trim()
  const contextNotice = message.meta?.generationState === 'completed' && !message.pending
    ? chatContextNotice(message.meta.contextUsage) : null
  const summaryRefreshError = message.meta?.generationState === 'completed' && !message.pending
    ? message.meta.summaryRefreshError : null
  const toolCalls = message.meta?.toolCalls
  const runningCount = toolCalls?.filter((call) => call.status === 'running').length ?? 0
  const errorCount = toolCalls?.filter((call) => call.status === 'error').length ?? 0
  const summaryText = toolCalls?.length
    ? runningCount > 0
      ? `工具调用 ${toolCalls.length} 个 · 执行中…`
      : errorCount > 0
        ? `工具调用 ${toolCalls.length} 个 · ${errorCount} 个失败`
        : `工具调用 ${toolCalls.length} 个 · 完成`
    : ''

  return (
    <>
      {reasoningText ? <ReasoningPanel reasoning={reasoningText} /> : null}
      {message.role === 'assistant' && !message.pending && (message.meta?.wireReasoning || message.meta?.wireContextEstimate) ? (
        <details className="tool-call-panel">
          <summary>实际请求参数与上下文统计</summary>
          <div className="tips">协议：{message.meta.protocol ?? '未知'} · 推理字段：{message.meta.wireReasoning ?? '未记录'}</div>
          {message.meta.wireContextEstimate ? <div className="tips">后端上下文估算：{message.meta.wireContextEstimate}</div> : null}
        </details>
      ) : null}
      {toolCalls?.length ? (
        <details className="tool-call-panel">
          <summary>🔧 {summaryText}</summary>
          <ul>
            {toolCalls.map((call, index) => (
              <li
                key={`${call.name}-${index}`}
                className={`tool-call-item tool-call-item--${call.status}`}
              >
                <span className="tool-call-name">{call.name}</span>
                <span className="tool-call-status">
                  {call.status === 'running'
                    ? '执行中…'
                    : call.status === 'done'
                      ? '完成'
                      : '失败'}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {message.role === 'assistant' ? (
        <div className="assistant-markdown">
          <InlineAssistantBody
            message={message}
            onSpeak={onSpeak}
            ttsStates={ttsStates}
            ttsErrors={ttsErrors}
          />
          {contextNotice ? <div className="tips" role="status">上下文提醒：{contextNotice}</div> : null}
          {summaryRefreshError ? <div className="tips" role="status">自动摘要更新失败：{summaryRefreshError}。已沿用上一版有效摘要及原始消息。</div> : null}
          {message.meta?.inlineActionReceipts?.length ? (
            <div className="message-inline-action-receipts" aria-label="轻量写入回执">
              {message.meta.inlineActionReceipts.map((receipt, index) => (
                <span
                  key={`${receipt.type}-${index}`}
                  className={`message-inline-action-receipt message-inline-action-receipt--${receipt.status}`}
                >
                  {receipt.status === 'done' ? '✓' : '⚠'} {receipt.label}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <p>{message.content}</p>
      )}
    </>
  )
})

const ChatPage = ({
  session,
  messages,
  hasOlderMessages = false,
  loadingOlderMessages = false,
  initializing = false,
  onLoadOlderMessages,
  theme = 'ios',
  onOpenDrawer,
  onSendMessage,
  onEditMessage,
  onBranchFromMessage,
  onRegenerateMessage,
  onInspectContext,
  onSetSessionSkills,
  onSetSessionHandoffEnabled,
  onSetMessageContextExcluded,
  onSetMessageSummaryProtected,
  onLikeMessage,
  onSwitchBranch,
  onDeleteMessage,
  onPreviewDeleteBranch,
  onDeleteBranch,
  isStreaming,
  isDetached = false,
  onStopStreaming,
  enabledModels,
  defaultModel,
  onSelectModel,
  onSelectConversationProfile,
  workflowPresetOptions,
  workflowPresetBinding,
  workflowDefaultPresetId,
  onSelectWorkflowPreset,
  defaultReasoning,
  onSelectReasoning,
  user,
  onReturnToGame,
}: ChatPageProps) => {
  const [draft, setDraft] = useState('')
  const [handoffUpdating, setHandoffUpdating] = useState(false)
  const [networkOnline, setNetworkOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine)
  const latestDraftRef = useRef('')
  const draftPersistTimerRef = useRef<number | null>(null)
  const [rpBridgeMessages, setRpBridgeMessages] = useState<ChatMessage[]>([])
  const [rpCollectMode, setRpCollectMode] = useState(false)
  const [rpCollectIds, setRpCollectIds] = useState<Set<string>>(() => new Set())
  const [fileArtifact, setFileArtifact] = useState<{ name: string; content: string } | null>(null)
  const [rpBridgeRooms, setRpBridgeRooms] = useState<RpSession[]>([])
  const [rpBridgeLoading, setRpBridgeLoading] = useState(false)
  const [rpBridgeNotice, setRpBridgeNotice] = useState<string | null>(null)
  const [pendingAssets, setPendingAssets] = useState<ChatAsset[]>([])
  const [referenceAssets, setReferenceAssets] = useState<ChatAsset[]>([])
  const [imageJobsById, setImageJobsById] = useState<Record<string, ImageJob>>({})
  const visibleImageJobIds = useMemo(
    () => [...new Set(messages.flatMap((message) => message.meta?.imageJobIds ?? []))],
    [messages],
  )
  const visibleImageJobKey = visibleImageJobIds.join('|')

  useEffect(() => {
    if (!visibleImageJobIds.length) {
      setImageJobsById({})
      return
    }
    let active = true
    let timer: number | null = null

    const refresh = async () => {
      try {
        const rows = await fetchImageJobs(visibleImageJobIds)
        if (!active) return
        setImageJobsById(Object.fromEntries(rows.map((job) => [job.id, job])))
        if (rows.some((job) => ['queued', 'submitting', 'processing', 'interrupted'].includes(job.status))) {
          timer = window.setTimeout(() => void refresh(), 3000)
        }
      } catch (error) {
        console.warn('读取异步生图任务失败', error)
        if (active) timer = window.setTimeout(() => void refresh(), 7000)
      }
    }

    void refresh()
    return () => {
      active = false
      if (timer !== null) window.clearTimeout(timer)
    }
  // The joined key is intentional: polling restarts only when the visible job set changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, visibleImageJobKey])
  useEffect(() => {
    let raw: string | null = null
    try {
      raw = sessionStorage.getItem('veyr.chat.pending-reference-assets.v1')
      if (raw) sessionStorage.removeItem('veyr.chat.pending-reference-assets.v1')
    } catch (error) {
      console.warn('读取待引用图片现场失败；聊天继续可用', error)
      return
    }
    if (!raw) return
    let ids: string[] = []
    try {
      const parsed = JSON.parse(raw)
      ids = Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string' && value.trim().length > 0) : []
    } catch {
      return
    }
    if (!ids.length) return
    void fetchChatAssets(ids)
      .then((rows) => {
        setReferenceAssets((current) => {
          const merged = new Map(current.map((asset) => [asset.id, asset]))
          for (const asset of rows) merged.set(asset.id, asset)
          return [...merged.values()]
        })
      })
      .catch((error) => console.warn('读取图像库引用失败', error))
  }, [session.id])
  const [assetUploading, setAssetUploading] = useState(false)
  const assetInputRef = useRef<HTMLInputElement | null>(null)
  const imageAssetInputRef = useRef<HTMLInputElement | null>(null)
  const reasoningNormalizationRef = useRef<string | null>(null)
  const [memoToggle, setMemoToggle] = useState(false)
  const [timelineToggle, setTimelineToggle] = useState(false)
  const [searchToggle, setSearchToggle] = useState(false)
  const [researchSourcesOnly, setResearchSourcesOnly] = useState(false)
  const [researchSourcesBusy, setResearchSourcesBusy] = useState(false)
  const [researchSourcesReady, setResearchSourcesReady] = useState(false)
  const [researchSourcesError, setResearchSourcesError] = useState('')
  const webSearchOwnerId = user?.id ?? null
  const [externalMcpToggle, setExternalMcpToggle] = useState(false)
  const [externalMcpDegraded, setExternalMcpDegraded] = useState(false)
  const [boundaryLayerToggle, setBoundaryLayerToggle] = useState(true)
  const [dailyToolsToggle, setDailyToolsToggle] = useState(false)
  const [archiveToolsToggle, setArchiveToolsToggle] = useState(false)
  const [replyQuotes, setReplyQuotes] = useState<MessageReplyQuote[]>([])
  const [likingMessageId, setLikingMessageId] = useState<string | null>(null)
  const recentLikeEligibleIds = useMemo(
    () => new Set(
      messages
        .filter((message) =>
          message.role === 'assistant'
          && !message.pending
          && message.content.trim().length > 0
        )
        .slice(-3)
        .map((message) => message.id),
    ),
    [messages],
  )
  const [openActionsId, setOpenActionsId] = useState<string | null>(null)
  const [actionsMenuPosition, setActionsMenuPosition] = useState<{ top: number; left: number } | null>(null)
  const [memoryNearbyMessage, setMemoryNearbyMessage] = useState<ChatMessage | null>(null)
  const [memoryBeforeTurns, setMemoryBeforeTurns] = useState(3)
  const [memoryAfterTurns, setMemoryAfterTurns] = useState(3)
  const [memoryNearbyExtracting, setMemoryNearbyExtracting] = useState(false)
  const [memoryNearbyNotice, setMemoryNearbyNotice] = useState<string | null>(null)
  const [openHeaderMenu, setOpenHeaderMenu] = useState(false)
  const [headerMenuPosition, setHeaderMenuPosition] = useState({ top: 0, right: 0 })
  const [openInjectionMenu, setOpenInjectionMenu] = useState(false)
  useEffect(() => {
    if (!openInjectionMenu || !webSearchOwnerId) return
    let active = true
    // Read only when the menu opens: no polling and no model call.
    void fetchWebResearchSourcePreference(webSearchOwnerId).then(enabled => {
      if (!active) return
      setResearchSourcesOnly(enabled)
      setResearchSourcesReady(true)
      setResearchSourcesError('')
    }).catch(() => {
      if (!active) return
      setResearchSourcesReady(false)
      setResearchSourcesError('读取来源筛选失败')
    })
    return () => { active = false }
  }, [openInjectionMenu, webSearchOwnerId])

  const toggleResearchSources = async () => {
    if (!webSearchOwnerId || !researchSourcesReady || researchSourcesBusy) return
    setResearchSourcesBusy(true)
    setResearchSourcesError('')
    try {
      setResearchSourcesOnly(await saveWebResearchSourcePreference(webSearchOwnerId, !researchSourcesOnly))
    } catch {
      setResearchSourcesError('来源筛选保存失败，仍使用原设置')
    } finally {
      setResearchSourcesBusy(false)
    }
  }
  const [injectionMenuPosition, setInjectionMenuPosition] = useState({ bottom: 0, left: 0 })
  const [pendingDelete, setPendingDelete] = useState<ChatMessage | null>(null)
  const [pendingBranchDelete, setPendingBranchDelete] = useState<{
    message: ChatMessage
    deleteCount: number
    siblingCount: number
  } | null>(null)
  const [branchDeletePreparingId, setBranchDeletePreparingId] = useState<string | null>(null)
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null)
  const [editMode, setEditMode] = useState<'inline' | 'branch' | null>(null)
  const [branchDraft, setBranchDraft] = useState('')
  const [branchSubmitting, setBranchSubmitting] = useState(false)
  const [contextInspectorOpen, setContextInspectorOpen] = useState(false)
  const [branchDiffOpen, setBranchDiffOpen] = useState(false)
  const [branchDiffLoading, setBranchDiffLoading] = useState(false)
  const [branchDiffError, setBranchDiffError] = useState<string | null>(null)
  const [branchDiffMessages, setBranchDiffMessages] = useState<ChatMessage[]>([])
  const [branchDiffOtherTipId, setBranchDiffOtherTipId] = useState('')
  const [contextInspectorLoading, setContextInspectorLoading] = useState(false)
  const [contextInspectorResult, setContextInspectorResult] = useState<ContextInspectorResult | null>(null)
  const [costInspectorRows, setCostInspectorRows] = useState<CostInspectorRow[]>([])
  const [contextInspectorError, setContextInspectorError] = useState<string | null>(null)
  const [contextInspectorExportStatus, setContextInspectorExportStatus] = useState<string | null>(null)
  const [chatSummaryOpen, setChatSummaryOpen] = useState(false)
  const [chatSummaryLoading, setChatSummaryLoading] = useState(false)
  const [chatSummarySaving, setChatSummarySaving] = useState(false)
  const [chatSummaryStatus, setChatSummaryStatus] = useState<ChatSummaryStatus | null>(null)
  const [chatSummaryText, setChatSummaryText] = useState('')
  const currentBranchTipId = useMemo(
    () => session.currentMessageId?.trim()
      || [...messages].reverse().find((message) => !message.pending)?.id
      || '',
    [messages, session.currentMessageId],
  )
  const branchDiffTips = useMemo(
    () => listChatBranchTips(branchDiffMessages),
    [branchDiffMessages],
  )
  const branchDiffAlternateTips = useMemo(
    () => branchDiffTips.filter((tip) => tip.id !== currentBranchTipId),
    [branchDiffTips, currentBranchTipId],
  )
  const branchDiffResult = useMemo(
    () => branchDiffOtherTipId
      ? diffChatBranches(branchDiffMessages, currentBranchTipId, branchDiffOtherTipId)
      : null,
    [branchDiffMessages, branchDiffOtherTipId, currentBranchTipId],
  )
  const [chatSummaryError, setChatSummaryError] = useState<string | null>(null)
  const [chatSummaryNote, setChatSummaryNote] = useState<string | null>(null)
  const [checkpointOpen, setCheckpointOpen] = useState(false)
  const [checkpoints, setCheckpoints] = useState<SessionCheckpoint[]>([])
  const [checkpointLoading, setCheckpointLoading] = useState(false)
  const [checkpointError, setCheckpointError] = useState<string | null>(null)
  const [skillLibraryOpen, setSkillLibraryOpen] = useState(false)
  const [skillTemplates, setSkillTemplates] = useState<SkillTemplate[]>([])
  const [skillHistoryName, setSkillHistoryName] = useState<string | null>(null)
  const [skillHistoryVersions, setSkillHistoryVersions] = useState<SkillTemplateVersion[]>([])
  const [skillHistoryLoading, setSkillHistoryLoading] = useState(false)
  const [skillLoading, setSkillLoading] = useState(false)
  const [skillSaving, setSkillSaving] = useState(false)
  const [skillError, setSkillError] = useState<string | null>(null)
  const [skillDraftName, setSkillDraftName] = useState('')
  const [skillDraftDescription, setSkillDraftDescription] = useState('')
  const [skillDraftContent, setSkillDraftContent] = useState('')
  const [skillEditingVersion, setSkillEditingVersion] = useState<number | null>(null)
  const [skillImportNote, setSkillImportNote] = useState<string | null>(null)
  const skillImportInputRef = useRef<HTMLInputElement | null>(null)
  const skillBundleInputRef = useRef<HTMLInputElement | null>(null)
  const [letters, setLetters] = useState<LetterEntry[]>([])
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const chatMessagesRef = useRef<HTMLElement | null>(null)
  const shouldStickToBottomRef = useRef(true)
  const actionsMenuRef = useRef<HTMLDivElement | null>(null)
  const actionTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const headerMenuRef = useRef<HTMLDivElement | null>(null)
  const headerMenuButtonRef = useRef<HTMLButtonElement | null>(null)
  const injectionMenuRef = useRef<HTMLDivElement | null>(null)
  const injectionButtonRef = useRef<HTMLButtonElement | null>(null)
  const { handleTtsClick, ttsStates, ttsErrors, ttsTextLimit } = useTtsPlayback()
  const navigate = useNavigate()
  const vossAdviceExposure = useMemo(
    () => detectVossAdviceExposure(messages),
    [messages],
  )

  useEffect(() => {
    const required = session.skillPromptNames ?? []
    const optional = session.optionalSkillPromptNames ?? []
    const missingDefaults = DEFAULT_CHAT_OPTIONAL_SKILL_NAMES.filter(
      (name) => !required.includes(name) && !optional.includes(name),
    )
    if (missingDefaults.length === 0) return
    void onSetSessionSkills(required, [...optional, ...missingDefaults]).catch(() => {
      // App-level handler surfaces persistence errors; chat remains usable without the default optional Skill.
    })
  }, [session.id, session.skillPromptNames, session.optionalSkillPromptNames, onSetSessionSkills])

  useEffect(() => {
    setReplyQuotes([])
    setBranchDiffOpen(false)
    setBranchDiffMessages([])
    setBranchDiffOtherTipId('')
    setBranchDiffError(null)
  }, [session.id])

  useEffect(() => {
    try {
      const pending = sessionStorage.getItem('veyr.chat.pending-draft.v1')
      if (!pending) return
      sessionStorage.removeItem('veyr.chat.pending-draft.v1')
      setDraft((current) => current.trim() ? `${current}\n\n${pending}` : pending)
    } catch (error) {
      console.warn('读取待发送草稿失败；保留当前输入框', error)
    }
  }, [session.id])

  useEffect(() => {
    const key = `veyr.chat.draft.${session.id}`
    try {
      const saved = localStorage.getItem(key)
      if (saved) setDraft((current) => current.trim() ? current : saved)
    } catch (error) {
      console.warn('读取聊天草稿失败；保留当前输入框', error)
    }
  }, [session.id])

  useEffect(() => {
    latestDraftRef.current = draft
    if (draftPersistTimerRef.current !== null) {
      window.clearTimeout(draftPersistTimerRef.current)
    }
    draftPersistTimerRef.current = window.setTimeout(() => {
      const key = `veyr.chat.draft.${session.id}`
      const current = latestDraftRef.current
      try {
        if (current.trim()) localStorage.setItem(key, current)
        else localStorage.removeItem(key)
      } catch (error) {
        console.warn('保存聊天草稿失败；输入框内容仍保留在内存中', error)
      }
      draftPersistTimerRef.current = null
    }, 350)
    return () => {
      if (draftPersistTimerRef.current !== null) {
        window.clearTimeout(draftPersistTimerRef.current)
        draftPersistTimerRef.current = null
      }
    }
  }, [draft, session.id])

  useEffect(() => {
    const sessionId = session.id
    return () => {
      const key = `veyr.chat.draft.${sessionId}`
      const current = latestDraftRef.current
      try {
        if (current.trim()) localStorage.setItem(key, current)
        else localStorage.removeItem(key)
      } catch (error) {
        console.warn('切换会话时保存草稿失败；不影响聊天页面继续运行', error)
      }
    }
  }, [session.id])

  const submitDraft = async () => {
    const trimmed = draft.trim()
    const preserveLibrarySequenceTrailingSpace =
      /(?:^|\s)书\s*[0-9一二两三四五六七八九十百]+\s+$/u.test(draft)
    const outgoingText = preserveLibrarySequenceTrailingSpace ? draft.trimStart() : trimmed
    if (!trimmed && pendingAssets.length === 0 && referenceAssets.length === 0) {
      return
    }
    const options: ChatInjectionOptions = {
      memoEnabled: memoToggle,
      timelineEnabled: timelineToggle,
      searchEnabled: searchToggle,
      specialSourceEnabled: searchToggle,
      externalMcpEnabled: externalMcpToggle,
      boundaryLayerEnabled: boundaryLayerToggle,
      dailyToolsEnabled: dailyToolsToggle,
      archiveToolsEnabled: archiveToolsToggle,
      attachmentIds: pendingAssets.map((asset) => asset.id),
      referenceAssetIds: referenceAssets.map((asset) => asset.id),
      replyQuotes,
    }
    shouldStickToBottomRef.current = true
    try {
      await onSendMessage(outgoingText || '（附件）', options)
    } catch (error) {
      console.warn('发送现场尚未保存，保留草稿、附件与本轮注入选项', error)
      return
    }
    setMemoToggle(false)
    setTimelineToggle(false)
    setSearchToggle(false)
    setExternalMcpToggle(false)
    setBoundaryLayerToggle(true)
    setDailyToolsToggle(false)
    setArchiveToolsToggle(false)
    latestDraftRef.current = ''
    try {
      localStorage.removeItem(`veyr.chat.draft.${session.id}`)
    } catch (error) {
      console.warn('清理已发送草稿缓存失败', error)
    }
    setDraft('')
    setPendingAssets([])
    setReferenceAssets([])
    setReplyQuotes([])
  }

  const handleAssetFiles = async (files: FileList | null) => {
    if (!files?.length || !user) return
    setAssetUploading(true)
    try {
      const selected = Array.from(files).slice(0, 5)
      for (const file of selected) {
        const asset = await uploadChatAsset(user.id, session.id, file)
        setPendingAssets((current) => current.some((item) => item.id === asset.id) ? current : [...current, asset])
      }
    } catch (error) {
      console.warn('上传聊天附件失败', error)
      window.alert(error instanceof Error ? error.message : '附件上传失败')
    } finally {
      setAssetUploading(false)
      if (assetInputRef.current) assetInputRef.current.value = ''
      if (imageAssetInputRef.current) imageAssetInputRef.current.value = ''
    }
  }

  const handleReferenceAsset = (asset: ChatAsset) => {
    setReferenceAssets((current) => current.some((item) => item.id === asset.id) ? current : [...current, asset])
  }

  const jumpToReplyTarget = (messageId: string) => {
    document.getElementById(`chat-message-${messageId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
  }

  const addMessageReplyQuote = (message: ChatMessage) => {
    const quotedContent = message.content.trim()
    if (message.pending || !quotedContent) return
    const quote: MessageReplyQuote = {
      messageId: message.id,
      role: message.role,
      label: message.role === 'assistant' ? 'Veyr' : '咪咪',
      content: message.content,
      createdAt: message.createdAt,
      ...(message.role === 'assistant' && message.meta?.model ? { model: message.meta.model } : {}),
    }
    setReplyQuotes((current) => appendReplyQuote(current, quote))
    setOpenActionsId(null)
    setActionsMenuPosition(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    await submitDraft()
  }

  const handleCopy = async (message: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(message.content)
    } catch (error) {
      console.warn('Unable to copy message', error)
    } finally {
      setOpenActionsId(null)
    }
  }

  const openRpBridge = async (message: ChatMessage | ChatMessage[]) => {
    if (!user) return
    const selected = Array.isArray(message) ? message : [message]
    if (!selected.length) return
    setOpenActionsId(null)
    setActionsMenuPosition(null)
    setRpBridgeMessages(selected)
    setRpBridgeLoading(true)
    setRpBridgeNotice(null)
    try {
      setRpBridgeRooms(await fetchRpSessions(user.id, false))
    } catch (error) {
      console.warn('读取 RP 房间失败', error)
      setRpBridgeNotice('暂时读取不到 RP 房间。')
    } finally {
      setRpBridgeLoading(false)
    }
  }

  const addMessagesToRpRoom = async (room: RpSession) => {
    if (!rpBridgeMessages.length) return
    setRpBridgeLoading(true)
    setRpBridgeNotice(null)
    try {
      const current = Array.isArray(room.settings?.chat_context_message_ids)
        ? room.settings.chat_context_message_ids.filter((value): value is string => typeof value === 'string')
        : []
      const next = [...new Set([...current, ...rpBridgeMessages.map((message) => message.id)])].slice(-128)
      const updated = await updateRpSessionDashboard(room.id, {
        settings: JSON.parse(JSON.stringify({ ...(room.settings ?? {}), chat_context_message_ids: next })),
      })
      setRpBridgeRooms((rooms) => rooms.map((item) => item.id === updated.id ? updated : item))
      setRpBridgeNotice(`已把 ${rpBridgeMessages.length} 条聊天消息作为引用上下文加入「${room.title || 'RP 房间'}」。`)
      setRpCollectIds(new Set())
      setRpCollectMode(false)
    } catch (error) {
      console.warn('加入 RP 上下文失败', error)
      setRpBridgeNotice('加入 RP 上下文失败，请稍后重试。')
    } finally {
      setRpBridgeLoading(false)
    }
  }

  const toggleRpCollectMessage = (messageId: string) => {
    setRpCollectIds((current) => {
      const next = new Set(current)
      if (next.has(messageId)) next.delete(messageId)
      else next.add(messageId)
      return next
    })
  }

  const openCollectedRpBridge = () => {
    const selected = messages.filter((message) => rpCollectIds.has(message.id))
    if (selected.length) void openRpBridge(selected)
  }

  const exportCurrentConversation = () => {
    const content = chatTranscriptMarkdown(session.title || 'Veyr 聊天', messages)
    setFileArtifact({ name: session.title || 'Veyr-聊天记录', content })
    setOpenHeaderMenu(false)
  }

  const handleDelete = (message: ChatMessage) => {
    setPendingDelete(message)
    setOpenActionsId(null)
  }

  const openMessageEditor = (message: ChatMessage, mode: 'inline' | 'branch') => {
    if (message.pending || isStreaming || (mode === 'branch' && message.role !== 'user')) {
      return
    }
    setEditingMessage(message)
    setEditMode(mode)
    setBranchDraft(message.content)
    setOpenActionsId(null)
    setActionsMenuPosition(null)
  }

  const handleConfirmEdit = async () => {
    if (!editingMessage || !editMode || branchSubmitting || !branchDraft.trim()) {
      return
    }
    setBranchSubmitting(true)
    try {
      if (editMode === 'branch') {
        await onBranchFromMessage(editingMessage.id, branchDraft)
      } else {
        await onEditMessage(editingMessage.id, branchDraft)
      }
      setEditingMessage(null)
      setEditMode(null)
      setBranchDraft('')
    } finally {
      setBranchSubmitting(false)
    }
  }

  const handleSwitchBranch = async (message: ChatMessage, direction: -1 | 1) => {
    if (message.pending || isStreaming) {
      return
    }
    setOpenActionsId(null)
    await onSwitchBranch(message.id, direction)
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    try {
      await onDeleteMessage(pendingDelete.id)
      setPendingDelete(null)
    } catch (error) {
      console.warn('删除消息失败，当前消息仍保留', error)
      window.alert(error instanceof Error ? error.message : '删除消息失败，当前消息仍保留。')
    }
  }

  const handleRequestBranchDelete = async (message: ChatMessage) => {
    if (message.pending || isStreaming || !message.parentMessageId || branchDeletePreparingId) {
      return
    }
    setOpenActionsId(null)
    setActionsMenuPosition(null)
    setBranchDeletePreparingId(message.id)
    try {
      const preview = await onPreviewDeleteBranch(message.id)
      setPendingBranchDelete({
        message,
        deleteCount: preview.deleteCount,
        siblingCount: preview.siblingCount,
      })
    } catch (error) {
      console.warn('计算分支删除范围失败', error)
      window.alert(error instanceof Error ? error.message : '无法计算分支删除范围')
    } finally {
      setBranchDeletePreparingId(null)
    }
  }

  const handleConfirmBranchDelete = async () => {
    if (!pendingBranchDelete || isStreaming) {
      return
    }
    const messageId = pendingBranchDelete.message.id
    setPendingBranchDelete(null)
    try {
      await onDeleteBranch(messageId)
    } catch (error) {
      console.warn('删除整个分支失败', error)
      window.alert(error instanceof Error ? error.message : '删除整个分支失败')
    }
  }

  const actionsLabel = useMemo(() => {
    return openActionsId ? '关闭操作菜单' : '打开操作菜单'
  }, [openActionsId])

  type InjectionOption = {
    key: string
    label: string
    active: boolean
    degraded?: boolean
    disabled?: boolean
    title?: string
    toggle: () => void
  }
  type InjectionGroup = {
    key: string
    label: string
    options: InjectionOption[]
  }

  const injectionGroups: InjectionGroup[] = [
    {
      key: 'context',
      label: '上下文',
      options: [
        { key: 'memo', label: '备忘录', active: memoToggle, toggle: () => setMemoToggle((current) => !current) },
        { key: 'timeline', label: '时间轴', active: timelineToggle, toggle: () => setTimelineToggle((current) => !current) },
      ],
    },
    {
      key: 'retrieval',
      label: '检索',
      options: [
        { key: 'search', label: '深度搜索', active: searchToggle, toggle: () => setSearchToggle((current) => !current) },
        { key: 'research-sources', label: '来源筛选', active: researchSourcesOnly,
          disabled: !webSearchOwnerId || !researchSourcesReady || researchSourcesBusy,
          title: researchSourcesError || '全账户 Web 渠道筛选，仅改变供应商选择，不会开启搜索',
          toggle: () => { void toggleResearchSources() } },
        {
          key: 'external-mcp',
          label: '外接',
          active: externalMcpToggle,
          degraded: externalMcpDegraded,
          toggle: () => setExternalMcpToggle((current) => !current),
        },
      ],
    },
    {
      key: 'records',
      label: '记录',
      options: [
        { key: 'daily', label: '日用', active: dailyToolsToggle, toggle: () => setDailyToolsToggle((current) => !current) },
        { key: 'archive', label: '记档', active: archiveToolsToggle, toggle: () => setArchiveToolsToggle((current) => !current) },
      ],
    },
    {
      key: 'prompt',
      label: '提示',
      options: [
        { key: 'boundaries', label: '界限', active: boundaryLayerToggle, toggle: () => setBoundaryLayerToggle((current) => !current) },
      ],
    },
  ]
  const injectionOptions = injectionGroups.flatMap((group) => group.options)

  const activeInjectionCount = injectionOptions.filter((option) => option.active && option.key !== 'boundaries' && option.key !== 'research-sources').length

  const handleInjectionSelect = (toggle: () => void) => {
    toggle()
    setOpenInjectionMenu(false)
  }

  const selectedConversationProfile = session.conversationProfileKey === 'app_chat_minimal'
    ? 'app_chat_minimal'
    : 'app_chat'
  const selectedConversationProfileLabel = selectedConversationProfile === 'app_chat_minimal'
    ? '极简 Veyr'
    : '完整 Veyr'
  const workflowDefaultPresetName = workflowDefaultPresetId
    ? workflowPresetOptions.find((preset) => preset.id === workflowDefaultPresetId)?.name ?? '已删除方案'
    : '自定义开关'
  const workflowPresetValue = workflowPresetBinding === undefined
    ? '__inherit__'
    : workflowPresetBinding === null
      ? '__custom__'
      : `preset:${workflowPresetBinding}`
  const workflowPresetLabel = workflowPresetBinding === undefined
    ? `继承：${workflowDefaultPresetName}`
    : workflowPresetBinding === null
      ? '自定义开关'
      : workflowPresetOptions.find((preset) => preset.id === workflowPresetBinding)?.name ?? '已删除方案'

  const sessionOverride = session.overrideModel?.trim() || null
  const selectedModel = sessionOverride ?? defaultModel
  const hasOverride = Boolean(sessionOverride && sessionOverride !== defaultModel)
  const rawSessionOverrideReasoning = session.overrideReasoning ?? null
  const sessionOverrideReasoning =
    rawSessionOverrideReasoning === null || rawSessionOverrideReasoning === defaultReasoning
      ? null
      : rawSessionOverrideReasoning
  const reasoningEnabled = sessionOverrideReasoning ?? defaultReasoning
  const reasoningHint = sessionOverrideReasoning === null ? '（默认）' : '（会话覆盖）'
  const literaryForgeMode: 'off' | 'required' | 'optional' =
    session.skillPromptNames?.includes(LITERARY_FORGE_SKILL_NAME)
      ? 'required'
      : session.optionalSkillPromptNames?.includes(LITERARY_FORGE_SKILL_NAME)
        ? 'optional'
        : 'off'
  const literaryForgeModeLabel =
    literaryForgeMode === 'required' ? '固定' : literaryForgeMode === 'optional' ? '自主' : '关闭'
  useEffect(() => {
    const rawOverride = session.overrideReasoning
    if (rawOverride === null || rawOverride === undefined || rawOverride !== defaultReasoning) {
      reasoningNormalizationRef.current = null
      return
    }
    const normalizationKey = `${session.id}:${String(rawOverride)}:${String(defaultReasoning)}`
    if (reasoningNormalizationRef.current === normalizationKey) {
      return
    }
    reasoningNormalizationRef.current = normalizationKey
    onSelectReasoning(null)
  }, [defaultReasoning, onSelectReasoning, session.id, session.overrideReasoning])

  const modelOptions = useMemo(() => {
    const unique = new Set<string>()
    enabledModels.forEach((model) => unique.add(model))
    unique.add(defaultModel)
    if (sessionOverride) {
      unique.add(sessionOverride)
    }
    return Array.from(unique)
  }, [defaultModel, enabledModels, sessionOverride])


  useEffect(() => {
    let active = true
    const loadLetters = async () => {
      try {
        const linkedLetters = await fetchLettersByConversation(session.id)
        if (!active) {
          return
        }
        setLetters(linkedLetters)
      } catch (error) {
        console.warn('无法加载关联来信', error)
        if (active) {
          setLetters([])
        }
      }
    }
    void loadLetters()
    return () => {
      active = false
    }
  }, [session.id])

  const timelineCacheRef = useRef<ChatTimelineCache | null>(null)
  const timelineItems = useMemo<ChatTimelineItem[]>(() => {
    const reconciled = reconcileChatTimeline(timelineCacheRef.current, messages, letters)
    timelineCacheRef.current = reconciled
    return reconciled.items
  }, [letters, messages])

  const latestTimelineKey = timelineItems.length > 0
    ? `${timelineItems[timelineItems.length - 1].type}:${timelineItems[timelineItems.length - 1].id}`
    : ''

  const handleMessagesScroll = () => {
    const container = chatMessagesRef.current
    if (!container) return
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight
    shouldStickToBottomRef.current = distanceFromBottom <= 96
  }

  useEffect(() => {
    if (!shouldStickToBottomRef.current) return
    const container = chatMessagesRef.current
    if (!container) return
    container.scrollTop = container.scrollHeight
  }, [latestTimelineKey])

  useEffect(() => {
    document.body.classList.add('chat-page-active')
    return () => {
      document.body.classList.remove('chat-page-active')
    }
  }, [])

  useEffect(() => {
    const refreshNetworkState = () => setNetworkOnline(navigator.onLine)
    window.addEventListener('online', refreshNetworkState)
    window.addEventListener('offline', refreshNetworkState)
    return () => {
      window.removeEventListener('online', refreshNetworkState)
      window.removeEventListener('offline', refreshNetworkState)
    }
  }, [])

  useEffect(() => {
    if (!openActionsId) {
      setActionsMenuPosition(null)
      return
    }

    const updateActionsMenuPosition = () => {
      const trigger = actionTriggerRefs.current[openActionsId]
      if (!trigger) {
        setActionsMenuPosition(null)
        return
      }

      const triggerRect = trigger.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight

      let left = triggerRect.right - MESSAGE_ACTIONS_MENU_WIDTH
      left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(left, viewportWidth - MESSAGE_ACTIONS_MENU_WIDTH - VIEWPORT_MARGIN),
      )

      let top = triggerRect.bottom + POPOVER_GAP
      if (top + MESSAGE_ACTIONS_MENU_HEIGHT > viewportHeight - VIEWPORT_MARGIN) {
        top = triggerRect.top - MESSAGE_ACTIONS_MENU_HEIGHT - POPOVER_GAP
      }
      top = Math.max(
        VIEWPORT_MARGIN,
        Math.min(top, viewportHeight - MESSAGE_ACTIONS_MENU_HEIGHT - VIEWPORT_MARGIN),
      )

      setActionsMenuPosition({ top, left })
    }

    updateActionsMenuPosition()

    const handleClick = (event: MouseEvent) => {
      const target = event.target as Node
      const trigger = actionTriggerRefs.current[openActionsId]
      if (trigger?.contains(target) || actionsMenuRef.current?.contains(target)) {
        return
      }
      setOpenActionsId(null)
    }

    window.addEventListener('resize', updateActionsMenuPosition)
    window.addEventListener('scroll', updateActionsMenuPosition, true)
    document.addEventListener('click', handleClick)

    return () => {
      window.removeEventListener('resize', updateActionsMenuPosition)
      window.removeEventListener('scroll', updateActionsMenuPosition, true)
      document.removeEventListener('click', handleClick)
    }
  }, [openActionsId])

  useEffect(() => {
    if (!openHeaderMenu) {
      return
    }

    const updateHeaderMenuPosition = () => {
      const triggerRect = headerMenuButtonRef.current?.getBoundingClientRect()
      if (!triggerRect) {
        return
      }
      setHeaderMenuPosition({
        top: triggerRect.bottom + 6,
        right: Math.max(window.innerWidth - triggerRect.right, 12),
      })
    }

    updateHeaderMenuPosition()
    window.addEventListener('resize', updateHeaderMenuPosition)
    window.addEventListener('scroll', updateHeaderMenuPosition, true)

    return () => {
      window.removeEventListener('resize', updateHeaderMenuPosition)
      window.removeEventListener('scroll', updateHeaderMenuPosition, true)
    }
  }, [openHeaderMenu])

  useEffect(() => {
    if (!openHeaderMenu) {
      return
    }
    const handleClick = (event: MouseEvent) => {
      if (!headerMenuRef.current) {
        return
      }
      if (headerMenuRef.current.contains(event.target as Node)) {
        return
      }
      setOpenHeaderMenu(false)
    }
    document.addEventListener('click', handleClick)
    return () => {
      document.removeEventListener('click', handleClick)
    }
  }, [openHeaderMenu])

  useEffect(() => {
    if (!openInjectionMenu) {
      return
    }

    const updateInjectionMenuPosition = () => {
      const triggerRect = injectionButtonRef.current?.getBoundingClientRect()
      if (!triggerRect) {
        return
      }
      setInjectionMenuPosition({
        bottom: Math.max(window.innerHeight - triggerRect.top + POPOVER_GAP, VIEWPORT_MARGIN),
        left: Math.max(triggerRect.left, VIEWPORT_MARGIN),
      })
    }

    updateInjectionMenuPosition()
    window.addEventListener('resize', updateInjectionMenuPosition)
    window.addEventListener('scroll', updateInjectionMenuPosition, true)

    const handleClick = (event: MouseEvent) => {
      const target = event.target as Node
      if (injectionButtonRef.current?.contains(target) || injectionMenuRef.current?.contains(target)) {
        return
      }
      setOpenInjectionMenu(false)
    }
    document.addEventListener('click', handleClick)

    return () => {
      window.removeEventListener('resize', updateInjectionMenuPosition)
      window.removeEventListener('scroll', updateInjectionMenuPosition, true)
      document.removeEventListener('click', handleClick)
    }
  }, [openInjectionMenu])

  const handleOpenBranchDiff = async () => {
    setOpenHeaderMenu(false)
    setBranchDiffOpen(true)
    setBranchDiffLoading(true)
    setBranchDiffError(null)
    try {
      const rows = user
        ? await fetchRemoteMessages(user.id, session.id)
        : messages.filter((message) => message.sessionId === session.id)
      const usable = rows.length > 0 ? rows : messages
      setBranchDiffMessages(usable)
      const tips = listChatBranchTips(usable)
      const alternate = tips.filter((tip) => tip.id !== currentBranchTipId)
      setBranchDiffOtherTipId((current) =>
        current && alternate.some((tip) => tip.id === current)
          ? current
          : alternate.at(-1)?.id ?? '',
      )
    } catch (error) {
      const localRows = messages.filter((message) => message.sessionId === session.id)
      setBranchDiffMessages(localRows)
      const tips = listChatBranchTips(localRows)
      setBranchDiffOtherTipId(tips.find((tip) => tip.id !== currentBranchTipId)?.id ?? '')
      setBranchDiffError(
        `完整分支读取失败，先显示当前已加载消息：${error instanceof Error ? error.message : String(error)}`,
      )
    } finally {
      setBranchDiffLoading(false)
    }
  }

  const handleOpenCheckpoints = async () => {
    setOpenHeaderMenu(false)
    setCheckpointOpen(true)
    setCheckpointLoading(true)
    setCheckpointError(null)
    try {
      setCheckpoints(await fetchSessionCheckpoints(session.id))
    } catch (error) {
      setCheckpoints([])
      setCheckpointError(error instanceof Error ? error.message : '当前进度读取失败')
    } finally {
      setCheckpointLoading(false)
    }
  }

  const handleOpenSkillLibrary = async () => {
    setOpenHeaderMenu(false)
    setSkillLibraryOpen(true)
    setSkillLoading(true)
    setSkillError(null)
    try {
      try {
        await ensureLiteraryForgeSkill()
      } catch (error) {
        console.warn('文风熔炉内置 Skill 自动补齐失败；继续读取现有 Skill Library', error)
      }
      setSkillTemplates(await listSkillTemplates())
    } catch (error) {
      setSkillError(error instanceof Error ? error.message : 'Skill Library 加载失败')
    } finally {
      setSkillLoading(false)
    }
  }

  const handleSetSkillMode = async (skillName: string, mode: 'off' | 'required' | 'optional') => {
    const required = new Set(session.skillPromptNames ?? [])
    const optional = new Set(session.optionalSkillPromptNames ?? [])
    const isVoiceLevel = VEYR_VOICE_LEVELS.includes(skillName as (typeof VEYR_VOICE_LEVELS)[number])

    if (isVoiceLevel && mode !== 'off') {
      required.delete('skill_veyr_voice')
      optional.delete('skill_veyr_voice')
      for (const name of VEYR_VOICE_LEVELS) {
        required.delete(name)
        optional.delete(name)
      }
    } else {
      required.delete(skillName)
      optional.delete(skillName)
    }

    if (mode === 'required') required.add(skillName)
    if (mode === 'optional') optional.add(skillName)
    try {
      await onSetSessionSkills([...required], [...optional])
    } catch {
      // App-level handler already surfaces the database error.
    }
  }

  const handleLiteraryForgeMode = async (mode: 'off' | 'required' | 'optional') => {
    if (mode !== 'off') {
      try {
        await ensureLiteraryForgeSkill()
      } catch (error) {
        console.warn('文风熔炉 Skill 自动补齐失败，将打开 Skill Library 处理', error)
        await handleOpenSkillLibrary()
        return
      }
    }
    await handleSetSkillMode(LITERARY_FORGE_SKILL_NAME, mode)
  }

  const handleDeleteSkill = async (skill: SkillTemplate) => {
    const confirmed = window.confirm(`确认删除 ${skill.name} 吗？它会从 Skill Library 消失，并从所有会话的必用/可选绑定中解除；历史版本仍保留用于恢复。`)
    if (!confirmed || skillSaving) return
    setSkillSaving(true)
    setSkillError(null)
    try {
      const retired = await retireSkillTemplate(skill.name, skill.version)
      setSkillTemplates((current) => current.filter((item) => item.name !== retired.name))
      if (skillDraftName === retired.name) {
        setSkillDraftName('')
        setSkillDraftDescription('')
        setSkillDraftContent('')
        setSkillEditingVersion(null)
      }
      setSkillImportNote(`已删除 ${retired.name}；已从 ${retired.unboundSessions} 个会话解绑。`)
    } catch (error) {
      setSkillError(error instanceof Error ? error.message : 'Skill 删除失败')
    } finally {
      setSkillSaving(false)
    }
  }

  const handleEditSkill = (skill: SkillTemplate) => {
    setSkillDraftName(skill.name)
    setSkillDraftDescription(skill.description)
    setSkillDraftContent(skill.content)
    setSkillEditingVersion(skill.version)
    setSkillImportNote(null)
  }

  const handleOpenSkillHistory = async (skill: SkillTemplate) => {
    setSkillHistoryName(skill.name)
    setSkillHistoryLoading(true)
    setSkillError(null)
    try {
      setSkillHistoryVersions(await listSkillTemplateVersions(skill.name))
    } catch (error) {
      setSkillHistoryVersions([])
      setSkillError(error instanceof Error ? error.message : 'Skill 历史版本读取失败')
    } finally {
      setSkillHistoryLoading(false)
    }
  }

  const handleOpenLegacyVoiceHistory = async () => {
    setSkillHistoryName('skill_veyr_voice')
    setSkillHistoryLoading(true)
    setSkillError(null)
    try {
      setSkillHistoryVersions(await listSkillTemplateVersions('skill_veyr_voice'))
    } catch (error) {
      setSkillHistoryVersions([])
      setSkillError(error instanceof Error ? error.message : '旧 Veyr Voice 历史读取失败')
    } finally {
      setSkillHistoryLoading(false)
    }
  }

  const handleLoadSkillHistoryVersion = (version: SkillTemplateVersion) => {
    const active = skillTemplates.find((item) => item.name === version.name)
    setSkillDraftName(version.name)
    setSkillDraftDescription(version.description)
    setSkillDraftContent(version.content)
    setSkillEditingVersion(active?.version ?? null)
    setSkillImportNote(`已载入 ${version.name} v${version.version} 的历史全文；发布会创建新版本，不改写旧记录。`)
  }

  const handleImportSkillFile = async (file: File | null) => {
    if (!file || skillSaving) return
    setSkillError(null)
    try {
      const imported = await readSkillImportFile(file)
      setSkillDraftName(imported.suggestedName)
      setSkillDraftDescription(imported.description)
      setSkillDraftContent(imported.content)
      setSkillEditingVersion(null)
      setSkillImportNote(`已从 ${imported.sourceLabel} 导入到编辑器；发布前仍可修改。`)
    } catch (error) {
      setSkillImportNote(null)
      setSkillError(error instanceof Error ? error.message : 'Skill 文件导入失败')
    } finally {
      if (skillImportInputRef.current) skillImportInputRef.current.value = ''
    }
  }

  const handleImportSkillBundle = async (file: File | null) => {
    if (!file || skillSaving) return
    setSkillSaving(true)
    setSkillError(null)
    setSkillImportNote(null)
    let importedCount = 0
    try {
      const drafts = await readVeyrSkillBundleFile(file)
      if (!drafts) throw new Error('这不是 Veyr Skill 包；单个 GPT / Agent 文件请使用旁边的导入按钮。')
      let nextTemplates = [...skillTemplates]
      for (const draft of drafts) {
        const current = nextTemplates.find((skill) => skill.name === draft.suggestedName)
        const saved = await publishSkillTemplate({
          name: draft.suggestedName,
          description: draft.description,
          content: draft.content,
          expectedActiveVersion: current?.version ?? null,
        })
        nextTemplates = [...nextTemplates.filter((skill) => skill.name !== saved.name), saved]
        importedCount += 1
      }
      nextTemplates.sort((left, right) => left.name.localeCompare(right.name))
      setSkillTemplates(nextTemplates)
      setSkillImportNote(`已恢复 ${importedCount} 个 Skill。`)
    } catch (error) {
      setSkillError(`${importedCount > 0 ? `已恢复 ${importedCount} 个；` : ''}${error instanceof Error ? error.message : 'Skill 包导入失败'}`)
    } finally {
      setSkillSaving(false)
      if (skillBundleInputRef.current) skillBundleInputRef.current.value = ''
    }
  }

  const handleExportSkills = () => {
    const payload = {
      format: 'veyr-skills-v1',
      exportedAt: new Date().toISOString(),
      skills: skillTemplates.map((skill) => ({
        name: skill.name,
        displayName: skill.name.replace(/^skill_/, ''),
        description: skill.description,
        version: skill.version,
        content: skill.content,
      })),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `veyr-skills-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    setSkillImportNote(`已导出 ${skillTemplates.length} 个 Skill。`)
  }

  const handlePublishSkill = async () => {
    if (!skillDraftName.trim() || !skillDraftContent.trim() || skillSaving) return
    setSkillSaving(true)
    setSkillError(null)
    try {
      const saved = await publishSkillTemplate({
        name: skillDraftName,
        description: skillDraftDescription,
        content: skillDraftContent,
        expectedActiveVersion: skillEditingVersion,
      })
      setSkillTemplates((current) => [...current.filter((skill) => skill.name !== saved.name), saved]
        .sort((left, right) => left.name.localeCompare(right.name)))
      setSkillDraftName('')
      setSkillDraftDescription('')
      setSkillDraftContent('')
      setSkillEditingVersion(null)
      setSkillImportNote(null)
    } catch (error) {
      setSkillError(error instanceof Error ? error.message : 'Skill 发布失败')
    } finally {
      setSkillSaving(false)
    }
  }

  const currentChatBranchTipMessageId = session.currentMessageId?.trim()
    || [...messages].reverse().find((message) => !message.pending)?.id
    || null

  const applyChatSummaryStatus = (status: ChatSummaryStatus) => {
    setChatSummaryStatus(status)
    setChatSummaryText(status.summaryText)
    setChatSummaryNote(status.note)
  }

  const handleOpenChatSummary = async () => {
    setOpenHeaderMenu(false)
    setChatSummaryOpen(true)
    setChatSummaryLoading(true)
    setChatSummaryError(null)
    setChatSummaryNote(null)
    try {
      const status = await fetchChatSummaryStatus(session.id, currentChatBranchTipMessageId)
      applyChatSummaryStatus(status)
    } catch (error) {
      setChatSummaryStatus(null)
      setChatSummaryText('')
      setChatSummaryError(error instanceof Error ? error.message : '摘要读取失败')
    } finally {
      setChatSummaryLoading(false)
    }
  }

  const handleSaveChatSummary = async () => {
    if (!chatSummaryText.trim() || chatSummarySaving) return
    setChatSummarySaving(true)
    setChatSummaryError(null)
    try {
      const status = await saveChatSummaryText(session.id, chatSummaryText, currentChatBranchTipMessageId)
      applyChatSummaryStatus(status)
    } catch (error) {
      setChatSummaryError(error instanceof Error ? error.message : '保存摘要失败')
    } finally {
      setChatSummarySaving(false)
    }
  }

  const handleSummarizeChatNow = async () => {
    if (chatSummarySaving) return
    setChatSummarySaving(true)
    setChatSummaryError(null)
    try {
      const status = await summarizeChatNow(session.id, currentChatBranchTipMessageId)
      applyChatSummaryStatus(status)
    } catch (error) {
      setChatSummaryError(error instanceof Error ? error.message : '立即摘要失败')
    } finally {
      setChatSummarySaving(false)
    }
  }

  const handleSummarizeChatThrough = async (message: ChatMessage) => {
    if (chatSummarySaving || isStreaming || message.pending || message.meta?.contextExcluded) return
    setOpenActionsId(null)
    setActionsMenuPosition(null)
    setChatSummaryOpen(true)
    setChatSummaryLoading(true)
    setChatSummaryError(null)
    setChatSummaryNote(null)
    try {
      const status = await summarizeChatNow(
        session.id,
        currentChatBranchTipMessageId,
        message.id,
      )
      applyChatSummaryStatus(status)
    } catch (error) {
      setChatSummaryStatus(null)
      setChatSummaryError(error instanceof Error ? error.message : '摘要到这里失败')
    } finally {
      setChatSummaryLoading(false)
    }
  }

  const handleRestoreChatSummary = async () => {
    if (chatSummarySaving) return
    setChatSummarySaving(true)
    setChatSummaryError(null)
    try {
      const status = await restoreChatSummary(session.id, currentChatBranchTipMessageId)
      applyChatSummaryStatus(status)
    } catch (error) {
      setChatSummaryError(error instanceof Error ? error.message : '恢复上一版摘要失败')
    } finally {
      setChatSummarySaving(false)
    }
  }

  const handleToggleChatSummaryPaused = async () => {
    if (chatSummarySaving || chatSummaryStatus?.pausedByCadence) return
    setChatSummarySaving(true)
    setChatSummaryError(null)
    try {
      const status = await setChatSummaryPaused(
        session.id,
        !(chatSummaryStatus?.branchPaused ?? false),
        currentChatBranchTipMessageId,
      )
      applyChatSummaryStatus(status)
    } catch (error) {
      setChatSummaryError(error instanceof Error ? error.message : '切换摘要状态失败')
    } finally {
      setChatSummarySaving(false)
    }
  }

  const handleExtractNearbyMemory = async () => {
    if (!memoryNearbyMessage || memoryNearbyExtracting) return
    const selected = selectNearbyMemoryMessages(messages, memoryNearbyMessage.id, memoryBeforeTurns, memoryAfterTurns)
    if (selected.length === 0) {
      setMemoryNearbyNotice('这条消息附近没有可提取的原文。')
      return
    }
    setMemoryNearbyExtracting(true)
    setMemoryNearbyNotice(null)
    let inserted = 0
    let skipped = 0
    try {
      for (let offset = 0; offset < selected.length; offset += MEMORY_EXTRACT_BATCH_MESSAGES) {
        const result = await invokeMemoryExtraction(
          selected.slice(offset, offset + MEMORY_EXTRACT_BATCH_MESSAGES),
          undefined,
          session.id,
          'chat_nearby',
        )
        inserted += result.inserted
        skipped += result.skipped
        if (result.pendingFull) {
          setMemoryNearbyNotice(`已提取到 Pending：新增 ${inserted} 条，跳过 ${skipped} 条。Pending 已到审阅阈值，后续批次暂停。`)
          return
        }
      }
      setMemoryNearbyNotice(`已提取到 Pending：新增 ${inserted} 条，跳过 ${skipped} 条。范围共 ${selected.length} 条消息。`)
    } catch (error) {
      setMemoryNearbyNotice(error instanceof Error ? error.message : '记忆提取失败')
    } finally {
      setMemoryNearbyExtracting(false)
    }
  }

  const handleOpenContextInspector = async () => {
    setOpenHeaderMenu(false)
    setContextInspectorOpen(true)
    setContextInspectorLoading(true)
    setContextInspectorError(null)
    setContextInspectorExportStatus(null)
    try {
      const [result, costs] = await Promise.all([
        onInspectContext({
        searchEnabled: searchToggle,
        specialSourceEnabled: searchToggle,
        externalMcpEnabled: externalMcpToggle,
        boundaryLayerEnabled: boundaryLayerToggle,
        dailyToolsEnabled: dailyToolsToggle,
        archiveToolsEnabled: archiveToolsToggle,
        attachmentIds: pendingAssets.map((asset) => asset.id),
        referenceAssetIds: referenceAssets.map((asset) => asset.id),
        draftText: draft,
        historyComplete: hasOlderMessages === false,
        }),
        fetchCostInspector().catch((error) => {
          console.warn('读取 Cost Inspector 失败', error)
          return []
        }),
      ])
      setContextInspectorResult(result)
      setCostInspectorRows(costs)
    } catch (error) {
      setContextInspectorResult(null)
      setContextInspectorError(error instanceof Error ? error.message : '上下文检查失败')
    } finally {
      setContextInspectorLoading(false)
    }
  }


  const handleCopyContextInspector = async () => {
    if (!contextInspectorResult) return
    try {
      await navigator.clipboard.writeText(contextInspectorPlainText(contextInspectorResult))
      setContextInspectorExportStatus('已复制完整上下文快照')
    } catch (error) {
      console.warn('复制上下文快照失败', error)
      setContextInspectorExportStatus('复制失败')
    }
  }

  const handleDownloadContextInspector = () => {
    if (!contextInspectorResult) return
    const payload = {
      exportedAt: new Date().toISOString(),
      sessionId: session.id,
      sessionTitle: session.title,
      inspector: contextInspectorResult,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `veyr-context-${session.id}-${Date.now()}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    setContextInspectorExportStatus('JSON 快照已导出')
  }

  return (
    <div
      className={`chat-page chat-page--${theme}${theme === 'ios' ? ' chat-polka-dots' : ''}`}
      data-theme={theme}
    >
      <header className="chat-header top-nav app-shell__header">
        <button type="button" className="ghost" onClick={onOpenDrawer}>
          会话
        </button>
        <div className="header-title">
          <h1 className="ui-title">{session.title}</h1>
          <span className="subtitle">单聊</span>
        </div>
        <div className="header-actions" ref={headerMenuRef}>
          {onReturnToGame ? (
            <button type="button" className="ghost return-to-game-button" onClick={onReturnToGame}>
              返回主机
            </button>
          ) : null}
          <button
            ref={headerMenuButtonRef}
            type="button"
            className="ghost"
            onClick={(event) => {
              event.stopPropagation()
              setOpenHeaderMenu((current) => !current)
            }}
          >
            聊天操作
          </button>
          {openHeaderMenu
            ? createPortal(
                <div
                  className="header-menu"
                  style={{ top: `${headerMenuPosition.top}px`, right: `${headerMenuPosition.right}px` }}
                >
                  <button
                    type="button"
                    disabled={handoffUpdating}
                    aria-pressed={session.crossThreadHandoffEnabled !== false}
                    onClick={async () => {
                      setHandoffUpdating(true)
                      try {
                        await onSetSessionHandoffEnabled(session.crossThreadHandoffEnabled === false)
                      } catch (error) {
                        console.warn('更新跨线程连续性失败', error)
                      } finally {
                        setHandoffUpdating(false)
                      }
                    }}
                  >
                    跨线程连续性：{session.crossThreadHandoffEnabled === false ? '关' : '开'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/snacks')
                    }}
                  >
                    语言练习
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/syzygy')
                    }}
                  >
                    Veyr 观察日志
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/memory-vault')
                    }}
                  >
                    记忆库
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/rp')
                    }}
                  >
                    RP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      setRpCollectMode(true)
                      setRpCollectIds(new Set())
                    }}
                  >
                    整理到 RP
                  </button>
                  <button type="button" onClick={exportCurrentConversation}>
                    当前会话存成文件
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenBranchDiff()}
                  >
                    分支对比
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenCheckpoints()}
                  >
                    当前进度
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenChatSummary()}
                  >
                    当前摘要
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenSkillLibrary()}
                  >
                    会话 Skills · 必用 {session.skillPromptNames?.length ?? 0} / 可选 {session.optionalSkillPromptNames?.length ?? 0}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenContextInspector()}
                  >
                    上下文检查
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/settings')
                    }}
                  >
                    设置
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/export')
                    }}
                  >
                    数据导出
                  </button>
                </div>,
                document.body,
              )
            : null}
        </div>
      </header>
      {!networkOnline ? (
        <div className="chat-network-status" role="status">
          网络已断开。草稿和已发送消息会保留；恢复连接后再重试，不会自动重复发送。
        </div>
      ) : null}
      {rpCollectMode ? (
        <div className="rp-collect-bar glass-card">
          <span>整理到 RP · 已选 {rpCollectIds.size} 条</span>
          <div>
            <button type="button" className="ghost" onClick={() => { setRpCollectMode(false); setRpCollectIds(new Set()) }}>取消</button>
            <button type="button" className="btn-primary" disabled={rpCollectIds.size === 0} onClick={openCollectedRpBridge}>选择 RP 房间</button>
          </div>
        </div>
      ) : null}
      <main
        ref={chatMessagesRef}
        className="chat-messages glass-panel"
        onScroll={handleMessagesScroll}
      >
        {hasOlderMessages ? (
          <div className="chat-load-older">
            <button
              type="button"
              className="ghost chat-load-older__button"
              disabled={loadingOlderMessages}
              onClick={() => {
                if (onLoadOlderMessages) void onLoadOlderMessages()
              }}
            >
              {loadingOlderMessages ? '正在加载更早消息…' : '加载更早消息'}
            </button>
          </div>
        ) : null}
        {timelineItems.length === 0 ? (
          <div className="empty-state">
            <p>{initializing ? '正在加载对话…' : '暂无消息，开始聊点什么吧。'}</p>
          </div>
        ) : (
          timelineItems.map((item) => {
            if (item.type === 'letter') {
              return (
                <div key={`letter-${item.id}`} className="timeline-letter-card">
                  <div className="timeline-letter-card__header">
                    <span className="timeline-letter-card__avatar" aria-hidden="true">
                      💌
                    </span>
                    <div className="timeline-letter-card__meta">
                      <span className="timeline-letter-card__model">{item.letter.model}</span>
                      <span className="timeline-letter-card__time">{formatTime(item.letter.createdAt)}</span>
                    </div>
                  </div>
                  <p className="timeline-letter-card__preview">{buildLetterPreview(item.letter.content)}</p>
                  <button
                    type="button"
                    className="timeline-letter-card__action"
                    onClick={() =>
                      navigate('/letters', {
                        state: { openLetterId: item.letter.id },
                      })
                    }
                  >
                    查看来信
                  </button>
                </div>
              )
            }

            const message = item.message
            const messageImageJobs = (message.meta?.imageJobIds ?? [])
              .flatMap((jobId) => imageJobsById[jobId] ? [imageJobsById[jobId]] : [])
            const completedImageJobAssetIds = messageImageJobs
              .filter((job) => job.status === 'success' && Boolean(job.assetId))
              .map((job) => job.assetId as string)
            const messageGalleryAssetIds = [...new Set([
              ...(message.meta?.attachmentIds ?? []),
              ...completedImageJobAssetIds,
            ])]
            const activeImageJobs = messageImageJobs.filter((job) =>
              job.status === 'queued' || job.status === 'submitting' || job.status === 'processing'
            )
            const interruptedImageJobs = messageImageJobs.filter((job) => job.status === 'interrupted')
            const failedImageJobs = messageImageJobs.filter((job) => job.status === 'fail')
            return (
              <div
                key={message.id}
                id={`chat-message-${message.id}`}
                className={`message ${message.role === 'user' ? 'out' : 'in'}${rpCollectIds.has(message.id) ? ' message--rp-selected' : ''}`}
              >
                {rpCollectMode ? (
                  <button type="button" className="rp-collect-check" aria-pressed={rpCollectIds.has(message.id)} onClick={() => toggleRpCollectMessage(message.id)}>
                    {rpCollectIds.has(message.id) ? '✓' : '○'}
                  </button>
                ) : null}
                <div className="bubble">
                  <ReplyQuoteStack
                    quotes={normalizeReplyQuotes(message.meta?.replyQuotes)}
                    onJump={jumpToReplyTarget}
                  />
                  <MessageContent
                    message={message}
                    onSpeak={(id, text) => void handleTtsClick(id, text)}
                    ttsStates={ttsStates}
                    ttsErrors={ttsErrors}
                  />
                  {message.role === 'assistant' && message.pending ? (
                    <div className="message-streaming-indicator" role="status" aria-live="polite">
                      <span className="message-streaming-dot" aria-hidden="true" />
                      <span>{message.content.trim() ? '正在继续生成…' : '正在生成…'}</span>
                    </div>
                  ) : null}
                  {message.role === 'assistant' && message.meta?.generationState === 'interrupted' ? (
                    <div className="message-output-status message-output-status--interrupted" role="status">
                      网络流已中断，已收到的内容仍保留。本轮未自动重新调用模型。
                      {message.meta.generationError ? ` · ${message.meta.generationError}` : ''}
                    </div>
                  ) : null}
                  {message.role === 'assistant' && message.meta?.generationState === 'failed' ? (
                    <div className="message-output-status message-output-status--blocked" role="status">
                      本轮生成失败{message.meta.generationError ? ` · ${message.meta.generationError}` : ''}
                    </div>
                  ) : null}
                  {message.role === 'assistant' && message.meta?.generationState === 'stopped' ? (
                    <div className="message-output-status" role="status">本轮由咪咪主动停止，和网络中断分开记录。</div>
                  ) : null}
                  {messageGalleryAssetIds.length ? (
                    <ChatAssetGallery assetIds={messageGalleryAssetIds} onReference={handleReferenceAsset} />
                  ) : null}
                  {activeImageJobs.length ? (
                    <div className="message-image-job-status">🎨 生成中…</div>
                  ) : null}
                  {interruptedImageJobs.length ? (
                    <div className="message-image-job-status">🎨 任务已提交，正在等待后台结果…</div>
                  ) : null}
                  {failedImageJobs.length ? (
                    <div className="message-image-job-status message-image-job-status--error">
                      生图失败：{failedImageJobs[0]?.error || failedImageJobs[0]?.providerStatus || '上游任务失败'}
                    </div>
                  ) : null}
                  {message.meta?.referenceAssetIds?.length ? (
                    <div className="message-reference-assets">
                      {message.meta.referenceAssetIds.map((assetId) => (
                        <span key={assetId} className="message-reference-chip">引用图/文件 · {assetId.slice(0, 8)}</span>
                      ))}
                    </div>
                  ) : null}
                  {message.meta?.summaryProtection?.active ? (
                    <div className="message-reference-chip" title="优先保留原文；必要时延迟压缩">◆ 重要消息</div>
                  ) : null}
                  {message.meta?.contextExcluded ? (
                    <div className="message-context-excluded" title="这条消息保留在聊天历史中，但不会发送给模型">
                      已排除上下文
                    </div>
                  ) : null}
                  {message.role === 'assistant' && !message.pending && message.meta?.outputTruncated ? (
                    <div className="message-output-status message-output-status--truncated" role="status">
                      输出达到本轮上限，回复可能在这里截断。
                    </div>
                  ) : null}
                  {message.role === 'assistant' && !message.pending && message.meta?.outputBlocked ? (
                    <div className="message-output-status message-output-status--blocked" role="status">
                      上游提前停止了本轮输出
                      {message.meta.finishReason ? ` · ${message.meta.finishReason}` : ''}
                    </div>
                  ) : null}
                  {message.role === 'assistant' && !message.pending && message.content.trim() ? (
                    <>
                      {message.meta?.model ? (
                        <div className="message-footer">
                          <span className="model-tag">
                            {message.meta.model === 'mock-model' ? '模拟模型' : message.meta.model}
                          </span>
                        </div>
                      ) : null}
                      {ttsErrors[message.id] ? (
                        <div className="message-tts-error">{ttsErrors[message.id]}</div>
                      ) : null}
                    </>
                  ) : null}
                </div>
                <div className="bubble-meta">
                  <span className="timestamp">{formatTime(message.createdAt)}</span>
                  <div className="message-actions">
                    <button
                      ref={(node) => {
                        actionTriggerRefs.current[message.id] = node
                      }}
                      type="button"
                      className="ghost action-trigger"
                      aria-expanded={openActionsId === message.id}
                      aria-label={actionsLabel}
                      onClick={() =>
                        setOpenActionsId((current) =>
                          current === message.id ? null : message.id,
                        )
                      }
                    >
                      •••
                    </button>
                  </div>
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </main>
      {openActionsId && actionsMenuPosition
        ? createPortal(
            <div
              className="actions-menu actions-menu-portal"
              role="menu"
              style={{ top: actionsMenuPosition.top, left: actionsMenuPosition.left }}
              ref={actionsMenuRef}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  if (targetMessage) void handleCopy(targetMessage)
                }}
              >
                复制
              </button>
              {(() => {
                const targetMessage = messages.find((message) => message.id === openActionsId)
                if (
                  !targetMessage
                  || targetMessage.role !== 'assistant'
                  || !recentLikeEligibleIds.has(targetMessage.id)
                ) {
                  return null
                }
                const liked = Boolean(targetMessage.meta?.likedByUserAt)
                const liking = likingMessageId === targetMessage.id
                return (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={liked || liking}
                    onClick={async () => {
                      setLikingMessageId(targetMessage.id)
                      try {
                        await onLikeMessage(targetMessage.id)
                        setOpenActionsId(null)
                        setActionsMenuPosition(null)
                      } catch (error) {
                        console.warn('喜欢反馈保存失败', error)
                      } finally {
                        setLikingMessageId(null)
                      }
                    }}
                  >
                    {liked ? '已喜欢' : liking ? '喜欢中…' : '喜欢'}
                  </button>
                )
              })()}
              <button
                type="button"
                role="menuitem"
                disabled={Boolean(messages.find((message) => message.id === openActionsId)?.pending)}
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  if (targetMessage) addMessageReplyQuote(targetMessage)
                }}
              >
                引用回复
              </button>
              {(() => {
                const targetMessage = messages.find((message) => message.id === openActionsId)
                if (!targetMessage || targetMessage.role !== 'assistant' || targetMessage.pending || !targetMessage.content.trim()) {
                  return null
                }
                const ttsState = ttsStates[targetMessage.id]
                const tooLong = targetMessage.content.trim().length > ttsTextLimit
                return (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={ttsState === 'loading' || tooLong}
                    title={tooLong ? '整条文本超过 2000 字符' : undefined}
                    onClick={() => {
                      setOpenActionsId(null)
                      setActionsMenuPosition(null)
                      void handleTtsClick(targetMessage.id, targetMessage.content)
                    }}
                  >
                    {ttsState === 'loading' ? '语音生成中…' : ttsState === 'playing' ? '暂停朗读' : '朗读本条'}
                  </button>
                )
              })()}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  setOpenActionsId(null)
                  setActionsMenuPosition(null)
                  if (targetMessage) setFileArtifact({ name: `${session.title || 'Veyr'}-${targetMessage.role === 'assistant' ? 'Veyr' : '咪咪'}`, content: targetMessage.content })
                }}
              >
                保存为文件
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isStreaming}
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  setOpenActionsId(null)
                  setActionsMenuPosition(null)
                  if (targetMessage) {
                    setMemoryNearbyMessage(targetMessage)
                    setMemoryBeforeTurns(3)
                    setMemoryAfterTurns(3)
                    setMemoryNearbyNotice(null)
                  }
                }}
              >
                记忆此处附近
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isStreaming}
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  setOpenActionsId(null)
                  setActionsMenuPosition(null)
                  if (targetMessage) {
                    void onSetMessageContextExcluded(targetMessage.id, !targetMessage.meta?.contextExcluded)
                  }
                }}
              >
                {messages.find((message) => message.id === openActionsId)?.meta?.contextExcluded
                  ? '恢复到上下文'
                  : '从上下文排除'}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isStreaming || Boolean(messages.find((message) => message.id === openActionsId)?.pending)}
                onClick={() => {
                  const target = messages.find((message) => message.id === openActionsId)
                  setOpenActionsId(null)
                  setActionsMenuPosition(null)
                  if (target) void onSetMessageSummaryProtected(target.id, !target.meta?.summaryProtection?.active)
                    .catch((error) => window.alert(error instanceof Error ? error.message : '重要消息标记保存失败'))
                }}
              >
                {messages.find((message) => message.id === openActionsId)?.meta?.summaryProtection?.active
                  ? '取消重要消息标记' : '标记重要消息'}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={
                  isStreaming
                  || Boolean(messages.find((message) => message.id === openActionsId)?.pending)
                  || Boolean(messages.find((message) => message.id === openActionsId)?.meta?.contextExcluded)
                }
                title={messages.find((message) => message.id === openActionsId)?.meta?.contextExcluded
                  ? '这条消息已从上下文排除，不能作为摘要边界'
                  : '将这条及更早的当前分支消息纳入连续摘要'}
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  if (targetMessage) void handleSummarizeChatThrough(targetMessage)
                }}
              >
                摘要到这里
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isStreaming}
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  if (targetMessage) openMessageEditor(targetMessage, 'inline')
                }}
              >
                编辑
              </button>
              {messages.find((message) => message.id === openActionsId)?.role === 'user' ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isStreaming}
                  onClick={() => {
                    const targetMessage = messages.find((message) => message.id === openActionsId)
                    if (targetMessage) openMessageEditor(targetMessage, 'branch')
                  }}
                >
                  编辑并分支
                </button>
              ) : null}
              {messages.find((message) => message.id === openActionsId)?.role === 'assistant' ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isStreaming}
                  onClick={() => {
                    const targetMessage = messages.find((message) => message.id === openActionsId)
                    setOpenActionsId(null)
                    setActionsMenuPosition(null)
                    if (targetMessage) void onRegenerateMessage(targetMessage.id)
                  }}
                >
                  重新生成
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                disabled={isStreaming}
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  if (targetMessage) void handleSwitchBranch(targetMessage, -1)
                }}
              >
                上一分支
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isStreaming}
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  if (targetMessage) void handleSwitchBranch(targetMessage, 1)
                }}
              >
                下一分支
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isStreaming}
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  if (targetMessage) void openRpBridge(targetMessage)
                }}
              >
                加入 RP 上下文
              </button>
              {messages.find((message) => message.id === openActionsId)?.parentMessageId ? (
                <button
                  type="button"
                  role="menuitem"
                  className="danger"
                  disabled={isStreaming || branchDeletePreparingId !== null}
                  onClick={() => {
                    const targetMessage = messages.find((message) => message.id === openActionsId)
                    if (targetMessage) void handleRequestBranchDelete(targetMessage)
                  }}
                >
                  删除此分支
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  const targetMessage = messages.find((message) => message.id === openActionsId)
                  if (targetMessage) handleDelete(targetMessage)
                }}
              >
                删除
              </button>
            </div>,
            document.body,
          )
        : null}
      <form className="chat-composer glass-card" onSubmit={handleSubmit}>
        <ReplyQuoteStack
          quotes={replyQuotes}
          className="reply-quote-stack--composer"
          onJump={jumpToReplyTarget}
          onRemove={(messageId) => setReplyQuotes((current) => current.filter((quote) => quote.messageId !== messageId))}
        />
        {isStreaming ? (
          <div className="streaming-status">
            <span>{isDetached ? '已交给云端 · 可以离开页面' : '生成中…'}</span>
            <button type="button" className="ghost stop-button" onClick={onStopStreaming}>
              停止生成
            </button>
          </div>
        ) : null}
        <div className="composer-toolbar">
          <label className="model-selector prompt-suite-selector">
            <span className="chip-label">模式</span>
            <span className="chip-value" title={selectedConversationProfileLabel}>
              {selectedConversationProfileLabel}
            </span>
            <span className="chip-chevron" aria-hidden="true">
              ˅
            </span>
            <select
              aria-label="选择 Veyr 模式"
              value={selectedConversationProfile}
              onChange={(event) => {
                const next = event.target.value === 'app_chat_minimal'
                  ? 'app_chat_minimal'
                  : 'app_chat'
                onSelectConversationProfile(next)
              }}
            >
              <option value="app_chat">完整 Veyr</option>
              <option value="app_chat_minimal">极简 Veyr</option>
            </select>
          </label>
          <label className="model-selector prompt-suite-selector">
            <span className="chip-label">工作流</span>
            <span className="chip-value" title={workflowPresetLabel}>{workflowPresetLabel}</span>
            <span className="chip-chevron" aria-hidden="true">˅</span>
            <select
              aria-label="选择当前会话工作流"
              value={workflowPresetValue}
              onChange={(event) => {
                const value = event.target.value
                if (value === '__inherit__') {
                  onSelectWorkflowPreset(undefined)
                  return
                }
                if (value === '__custom__') {
                  onSelectWorkflowPreset(null)
                  return
                }
                onSelectWorkflowPreset(value.startsWith('preset:') ? value.slice('preset:'.length) : undefined)
              }}
            >
              <option value="__inherit__">继承默认：{workflowDefaultPresetName}</option>
              <option value="__custom__">自定义开关</option>
              {workflowPresetOptions.map((preset) => (
                <option key={preset.id} value={`preset:${preset.id}`}>{preset.name}</option>
              ))}
            </select>
          </label>
          <label className="model-selector">
            <span className="chip-label">模型</span>
            <span className="chip-value" title={selectedModel}>
              {selectedModel}
            </span>
            <span className="chip-chevron" aria-hidden="true">
              ˅
            </span>
            <select
              aria-label="选择模型"
              value={selectedModel}
              onChange={(event) => {
                const next = event.target.value
                onSelectModel(next === defaultModel ? null : next)
              }}
            >
              {modelOptions.map((modelId) => (
                <option key={modelId} value={modelId}>
                  {modelId === defaultModel ? `默认：${modelId}` : modelId}
                </option>
              ))}
            </select>
          </label>
          <label className="composer-toggle">
            <input
              type="checkbox"
              checked={reasoningEnabled}
              onChange={(event) => {
                const nextReasoning = event.target.checked
                onSelectReasoning(nextReasoning === defaultReasoning ? null : nextReasoning)
              }}
            />
            <span>思考链</span>
            <span className="toggle-hint">{reasoningHint}</span>
          </label>
          <label className="model-selector literary-forge-selector">
            <span className="chip-label">熔炉</span>
            <span className="chip-value" title="文风熔炉模式">{literaryForgeModeLabel}</span>
            <span className="chip-chevron" aria-hidden="true">˅</span>
            <select
              aria-label="选择文风熔炉模式"
              value={literaryForgeMode}
              onChange={(event) => void handleLiteraryForgeMode(event.target.value as 'off' | 'required' | 'optional')}
            >
              <option value="off">关闭</option>
              <option value="optional">自主</option>
              <option value="required">固定</option>
            </select>
          </label>
        </div>
        <span className="model-hint">
          当前模式：{selectedConversationProfileLabel} · 工作流：{workflowPresetLabel} · 当前模型：{selectedModel}
          {hasOverride ? '（会话覆盖）' : '（默认）'}
        </span>
        {vossAdviceExposure.exposed ? (
          <div className="voss-advice-exposure" role="status">
            <div className="voss-advice-exposure__copy">
              <strong>🌳 橡父建议</strong>
              <span>这几轮出现了重复纠正，入口临时展开。</span>
            </div>
            <button type="button" onClick={() => navigate('/voss-advice')}>
              打开
            </button>
          </div>
        ) : null}
        {(pendingAssets.length > 0 || referenceAssets.length > 0) ? (
          <div className="composer-asset-chips">
            {pendingAssets.map((asset) => (
              <span key={asset.id} className="composer-asset-chip">
                📎 {asset.filename}
                <button type="button" aria-label={`移除 ${asset.filename}`} onClick={() => setPendingAssets((items) => items.filter((item) => item.id !== asset.id))}>×</button>
              </span>
            ))}
            {referenceAssets.map((asset) => (
              <span key={`ref-${asset.id}`} className="composer-asset-chip composer-asset-chip--reference">
                ↪ {asset.filename || asset.id.slice(0, 8)}
                <button type="button" aria-label="取消引用" onClick={() => setReferenceAssets((items) => items.filter((item) => item.id !== asset.id))}>×</button>
              </span>
            ))}
          </div>
        ) : null}
        <div className="composer-row">
          <input
            ref={imageAssetInputRef}
            type="file"
            multiple
            accept="image/*"
            className="chat-asset-input"
            onChange={(event) => void handleAssetFiles(event.target.files)}
          />
          <label
            className={`attachment-trigger chat-native-file-trigger${assetUploading ? ' is-disabled' : ''}`}
            aria-label="添加文件"
            title="添加 TXT / MD / PDF / DOCX / EPUB"
            aria-disabled={assetUploading}
          >
            {assetUploading ? '…' : '📎'}
            <input
              ref={assetInputRef}
              type="file"
              multiple
              accept=".txt,.md,.pdf,.docx,.epub,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip"
              className="chat-native-file-input"
              disabled={assetUploading}
              onChange={(event) => void handleAssetFiles(event.target.files)}
            />
          </label>
          <button
            type="button"
            className="attachment-trigger"
            aria-label="添加图片"
            title="添加图片"
            disabled={assetUploading}
            onClick={() => imageAssetInputRef.current?.click()}
          >
            🖼️
          </button>
          <button
            ref={injectionButtonRef}
            type="button"
            className={`injection-trigger${openInjectionMenu ? ' injection-trigger--open' : ''}${
              activeInjectionCount > 0 ? ' injection-trigger--active' : ''
            }`}
            aria-label="更多选项"
            aria-haspopup="menu"
            aria-expanded={openInjectionMenu}
            onClick={(event) => {
              event.stopPropagation()
              if (!openInjectionMenu) {
                const discovery = getRuntimeToolDiagnostics().mcpDiscovery
                setExternalMcpDegraded(Boolean(
                  discovery?.servers.some((server) =>
                    server.key.startsWith('external:')
                    && server.status === 'offline_degraded',
                  ),
                ))
              }
              setOpenInjectionMenu((current) => !current)
            }}
          >
            <span className="injection-trigger__icon" aria-hidden="true">
              +
            </span>
            {activeInjectionCount > 0 ? (
              <span className="injection-trigger__badge" aria-hidden="true">
                {activeInjectionCount}
              </span>
            ) : null}
          </button>
          <textarea
            className="textarea-glass"
            placeholder="输入你的消息"
            rows={2}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) {
                return
              }
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                void submitDraft()
              }
            }}
          />
          <button type="submit" className="btn-primary">
            发送
          </button>
        </div>
      </form>
      {openInjectionMenu
        ? createPortal(
            <div
              className="injection-menu"
              role="menu"
              ref={injectionMenuRef}
              style={{ bottom: `${injectionMenuPosition.bottom}px`, left: `${injectionMenuPosition.left}px` }}
            >
              {injectionGroups.map((group) => (
                <div className="injection-menu__group" key={group.key}>
                  <div className="injection-menu__group-label">{group.label}</div>
                  {group.options.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={option.active}
                      disabled={option.disabled}
                      title={option.title}
                      className={`injection-menu__item${option.active ? ' injection-menu__item--active' : ''}${
                        option.degraded ? ' injection-menu__item--degraded' : ''
                      }`}
                      onClick={() => option.key === 'research-sources' ? option.toggle() : handleInjectionSelect(option.toggle)}
                    >
                      <span className="injection-menu__label">{option.label}</span>
                      <span className="injection-menu__status">
                        {option.degraded ? (
                          <span
                            className="injection-menu__degraded-dot"
                            title="有外接服务暂时离线，普通聊天会静默跳过；可在 Settings 手动重试"
                            aria-label="有外接服务暂时离线"
                          />
                        ) : null}
                        {option.active ? (
                          <span className="injection-menu__check" aria-hidden="true">
                            ✓
                          </span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                  {group.key === 'retrieval' && researchSourcesError ? <small role="alert">{researchSourcesError}</small> : null}
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
      {editingMessage && editMode
        ? createPortal(
            <div className="branch-edit-backdrop" role="presentation">
              <section
                className="branch-edit-dialog glass-card"
                role="dialog"
                aria-modal="true"
                aria-label={editMode === 'branch' ? '编辑并建立分支' : '编辑消息'}
              >
                <h3>{editMode === 'branch' ? '编辑并建立新分支' : '编辑消息'}</h3>
                <p>
                  {editMode === 'branch'
                    ? '原消息和原回答会保留。确认后从这个位置建立另一条聊天路径。'
                    : '直接修改当前消息，不建立新分支；适合删去废话或缩短措辞。不会自动重建旧摘要。'}
                </p>
                <textarea
                  rows={7}
                  value={branchDraft}
                  onChange={(event) => setBranchDraft(event.target.value)}
                  disabled={branchSubmitting}
                  autoFocus
                />
                <div className="branch-edit-actions">
                  <button
                    type="button"
                    className="ghost"
                    disabled={branchSubmitting}
                    onClick={() => {
                      setEditingMessage(null)
                      setEditMode(null)
                      setBranchDraft('')
                    }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={branchSubmitting || !branchDraft.trim()}
                    onClick={() => void handleConfirmEdit()}
                  >
                    {branchSubmitting
                      ? (editMode === 'branch' ? '建立中…' : '保存中…')
                      : (editMode === 'branch' ? '建立分支' : '保存修改')}
                  </button>
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
      {chatSummaryOpen
        ? createPortal(
            <div className="checkpoint-backdrop" role="presentation" onClick={() => setChatSummaryOpen(false)}>
              <section
                className="checkpoint-dialog glass-card"
                role="dialog"
                aria-modal="true"
                aria-label="当前摘要"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="checkpoint-dialog__header">
                  <div>
                    <h3>当前摘要</h3>
                    <p>只属于当前聊天线程与当前分支。可以直接编辑；“立即摘要”会调用当前 Summarizer。</p>
                  </div>
                  <button type="button" className="ghost" onClick={() => setChatSummaryOpen(false)}>关闭</button>
                </div>
                {chatSummaryLoading ? <p className="tips">正在读取摘要…</p> : null}
                {chatSummaryError ? <p className="field-error">{chatSummaryError}</p> : null}
                {chatSummaryStatus ? (
                  <>
                    <p className="tips">
                      当前分支消息 {chatSummaryStatus.historyMessageCount} 条 · 已有摘要刷新间隔 {chatSummaryStatus.refreshMessages}
                      {chatSummaryStatus.pausedByCadence ? ' · 全局自动刷新已暂停' : ''}
                      {chatSummaryStatus.branchPaused ? ' · 当前分支已暂停' : ''}
                    </p>
                    {chatSummaryStatus.coveredMessageCount != null ? <p className="tips">
                      摘要覆盖 {chatSummaryStatus.coveredMessageCount} 条 · 摘要边界之后 {chatSummaryStatus.uncoveredMessageCount} 条原文
                      · 未摘要原文估算 {chatSummaryStatus.uncoveredTokens?.toLocaleString()} tokens
                    </p> : null}
                    <details>
                      <summary>重要消息（{chatSummaryStatus.protectedMessages?.length ?? 0} 条）</summary>
                      {(chatSummaryStatus.protectedMessages ?? []).map((item) => (
                        <div key={item.id} className="tips">
                          <span>{item.role === 'assistant' ? 'Veyr' : '咪咪'} · {item.compressed ? '高保真摘要' : '原文'} · {item.preview}</span>
                          <button type="button" className="ghost small" disabled={isStreaming || chatSummarySaving}
                            onClick={() => {
                              setChatSummarySaving(true)
                              void onSetMessageSummaryProtected(item.id, false)
                                .then(() => fetchChatSummaryStatus(session.id, currentChatBranchTipMessageId))
                                .then((status) => setChatSummaryStatus(status))
                                .catch((error) => setChatSummaryError(error instanceof Error ? error.message : '取消标记失败'))
                                .finally(() => setChatSummarySaving(false))
                            }}>取消标记</button>
                        </div>
                      ))}
                    </details>
                    <textarea
                      rows={12}
                      value={chatSummaryText}
                      onChange={(event) => setChatSummaryText(event.target.value)}
                      placeholder="尚未生成摘要。可以直接写入，或点击“立即摘要”。"
                      disabled={chatSummaryLoading || chatSummarySaving}
                    />
                    <div className="branch-edit-actions">
                      <button
                        type="button"
                        className="ghost"
                        disabled={chatSummarySaving || !chatSummaryText.trim()}
                        onClick={() => void handleSaveChatSummary()}
                      >
                        保存手工摘要
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        disabled={chatSummarySaving || !chatSummaryStatus.previousAvailable}
                        onClick={() => void handleRestoreChatSummary()}
                      >
                        恢复上一版
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        disabled={
                          chatSummarySaving
                          || chatSummaryStatus.pausedByCadence
                          || !chatSummaryStatus.summaryText.trim()
                        }
                        onClick={() => void handleToggleChatSummaryPaused()}
                      >
                        {chatSummaryStatus.pausedByCadence
                          ? '刷新间隔为 0'
                          : chatSummaryStatus.branchPaused
                            ? '恢复自动刷新'
                            : '暂停自动刷新'}
                      </button>
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={chatSummarySaving}
                        onClick={() => void handleSummarizeChatNow()}
                      >
                        {chatSummarySaving ? '处理中…' : '立即摘要到当前进度'}
                      </button>
                    </div>
                    {chatSummaryStatus.previousAvailable ? (
                      <p className="tips">
                        可恢复上一版
                        {chatSummaryStatus.previousSavedAt
                          ? ` · 保存于 ${new Date(chatSummaryStatus.previousSavedAt).toLocaleString()}`
                          : ''}
                        ；恢复时会连同当时的历史边界一起恢复。
                      </p>
                    ) : null}
                    {chatSummaryNote ? <p className="tips">{chatSummaryNote}</p> : null}
                  </>
                ) : null}
              </section>
            </div>,
            document.body,
          )
        : null}
      {checkpointOpen
        ? createPortal(
            <div className="checkpoint-backdrop" role="presentation" onClick={() => setCheckpointOpen(false)}>
              <section
                className="checkpoint-dialog glass-card"
                role="dialog"
                aria-modal="true"
                aria-label="当前进度"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="checkpoint-dialog__header">
                  <div>
                    <h3>当前进度</h3>
                    <p>由记忆抽取顺手更新，只属于这个聊天线程，不会自动塞回每轮上下文。</p>
                  </div>
                  <button type="button" className="ghost" onClick={() => setCheckpointOpen(false)}>关闭</button>
                </div>
                {checkpointLoading ? <p className="tips">正在读取…</p> : null}
                {checkpointError ? <p className="field-error">{checkpointError}</p> : null}
                {!checkpointLoading && !checkpointError && checkpoints.length === 0 ? (
                  <p className="tips">这个线程还没有自动记录的任务进度。</p>
                ) : null}
                <div className="checkpoint-list">
                  {checkpoints.map((checkpoint) => (
                    <article key={checkpoint.id} className="checkpoint-item">
                      <strong>{checkpoint.topic}</strong>
                      <span>{checkpoint.content}</span>
                      <time>{new Date(checkpoint.updatedAt).toLocaleString()}</time>
                    </article>
                  ))}
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
      {skillLibraryOpen
        ? createPortal(
            <div className="skill-library-backdrop" role="presentation">
              <section className="skill-library-dialog glass-card" role="dialog" aria-modal="true" aria-label="会话 Skills">
                <div className="skill-library-header">
                  <div>
                    <h3>会话 Skills</h3>
                    <p>必用 Skill 每轮必须读取；可选 Skill 由模型按需读取，每个用户回合最多 3 个。模型起始只看到名称与描述。</p>
                  </div>
                  <div className="skill-library-header-actions">
                    <button type="button" className="ghost" disabled={skillTemplates.length === 0} onClick={handleExportSkills}>导出 Skills</button>
                    <button type="button" className="ghost" onClick={() => setSkillLibraryOpen(false)}>关闭</button>
                  </div>
                </div>
                {skillLoading ? <p className="skill-library-status">正在读取 Skill Library…</p> : null}
                {skillError ? <p className="skill-library-error">{skillError}</p> : null}
                <div className="skill-library-tier-note">
                  <strong>文风熔炉建议设为「可选」：</strong>
                  <span>平时只保留一行目录提示；聊到一半说“开文风熔炉 / 调文风 / 按这段校准”，模型再自主读取完整 Skill。设为“必用”则每轮都会加载全文。</span>
                </div>
                <div className="skill-library-tier-note">
                  <strong>Veyr Voice 是累积层级：</strong>
                  <span>V1 ⊂ V2 ⊂ V3 ⊂ V4。越往后越厚；选择一个层级时会自动关闭其他 Voice 层级，避免重复注入。</span>
                  <button type="button" className="ghost" disabled={skillHistoryLoading} onClick={() => void handleOpenLegacyVoiceHistory()}>查看旧同名 Voice 历史</button>
                </div>
                <div className="skill-library-list">
                  {skillTemplates.map((skill) => {
                    const required = session.skillPromptNames?.includes(skill.name) ?? false
                    const optional = session.optionalSkillPromptNames?.includes(skill.name) ?? false
                    const enabled = required || optional
                    return (
                      <div key={skill.id} className={`skill-library-item${enabled ? ' skill-library-item--enabled' : ''}`}>
                        <div className="skill-library-summary">
                          <span>{skillDisplayName(skill.name)}</span>
                          <small>{skill.description} · v{skill.version}</small>
                        </div>
                        <div className="skill-library-mode-actions" aria-label={`${skillDisplayName(skill.name)} 使用方式`}>
                          <button type="button" className={required ? 'is-active' : ''} onClick={() => void handleSetSkillMode(skill.name, 'required')}>必用</button>
                          <button type="button" className={optional ? 'is-active' : ''} onClick={() => void handleSetSkillMode(skill.name, 'optional')}>可选</button>
                          <button type="button" className={!enabled ? 'is-active' : ''} onClick={() => void handleSetSkillMode(skill.name, 'off')}>关闭</button>
                        </div>
                        <div className="skill-library-item-actions">
                          <button type="button" className="ghost" disabled={skillSaving || skillHistoryLoading} onClick={() => void handleOpenSkillHistory(skill)}>历史版本</button>
                          <button type="button" className="ghost" disabled={skillSaving} onClick={() => handleEditSkill(skill)}>编辑</button>
                          <button type="button" className="ghost danger-text" disabled={skillSaving} onClick={() => void handleDeleteSkill(skill)}>删除</button>
                        </div>
                      </div>
                    )
                  })}
                  {!skillLoading && skillTemplates.length === 0 ? <p className="skill-library-empty">还没有 Skill，可以直接在下面创建。</p> : null}
                </div>
                {skillHistoryName ? (
                  <section className="skill-history-panel">
                    <div className="skill-history-heading">
                      <div>
                        <h4>{skillHistoryName} · 历史版本</h4>
                        <p>这里显示数据库里保留的全部版本。active 只表示当前模型实际读取哪一版，旧版全文仍可查看和载入。</p>
                      </div>
                      <button type="button" className="ghost" onClick={() => { setSkillHistoryName(null); setSkillHistoryVersions([]) }}>收起</button>
                    </div>
                    {skillHistoryLoading ? <p className="skill-library-status">正在读取历史版本…</p> : null}
                    {!skillHistoryLoading ? (
                      <div className="skill-history-list">
                        {skillHistoryVersions.map((version) => (
                          <details className="skill-history-version" key={version.id}>
                            <summary>
                              <span>v{version.version}{version.active ? ' · 当前 active' : ''}</span>
                              <span>{version.content.length.toLocaleString()} 字符</span>
                            </summary>
                            <pre>{version.content}</pre>
                            <div className="skill-library-item-actions">
                              <button type="button" className="ghost" disabled={skillSaving} onClick={() => handleLoadSkillHistoryVersion(version)}>载入此版到编辑器</button>
                            </div>
                          </details>
                        ))}
                      </div>
                    ) : null}
                  </section>
                ) : null}
                <div className="skill-library-editor">
                  <div className="skill-library-editor-heading">
                    <h4>{skillEditingVersion ? `发布新版本 · v${skillEditingVersion + 1}` : '新建 Skill'}</h4>
                    {!skillEditingVersion ? (
                      <>
                        <input
                          ref={skillImportInputRef}
                          className="skill-library-file-input"
                          type="file"
                          accept=".json,.txt,.md,application/json,text/plain,text/markdown"
                          onChange={(event) => void handleImportSkillFile(event.target.files?.[0] ?? null)}
                        />
                        <button type="button" className="ghost" disabled={skillSaving} onClick={() => skillImportInputRef.current?.click()}>
                          导入 GPT / Agent 文件
                        </button>
                        <input
                          ref={skillBundleInputRef}
                          className="skill-library-file-input"
                          type="file"
                          accept=".json,application/json"
                          onChange={(event) => void handleImportSkillBundle(event.target.files?.[0] ?? null)}
                        />
                        <button type="button" className="ghost" disabled={skillSaving} onClick={() => skillBundleInputRef.current?.click()}>
                          导入 Skill 包
                        </button>
                      </>
                    ) : null}
                  </div>
                  {skillImportNote ? <p className="skill-library-import-note">{skillImportNote}</p> : null}
                  <input
                    value={skillDraftName}
                    onChange={(event) => setSkillDraftName(event.target.value)}
                    placeholder="名称，例如 research / rp_reading（会自动补 skill_）"
                    disabled={skillSaving || skillEditingVersion !== null}
                  />
                  <input
                    value={skillDraftDescription}
                    onChange={(event) => setSkillDraftDescription(event.target.value)}
                    placeholder="简短描述：模型会先看到这一行，再决定是否读取正文"
                    maxLength={500}
                    disabled={skillSaving}
                  />
                  <textarea
                    rows={7}
                    value={skillDraftContent}
                    onChange={(event) => setSkillDraftContent(event.target.value)}
                    placeholder="这个 Skill 需要追加到 system prompt 的规则或工作方式"
                    disabled={skillSaving}
                  />
                  <div className="skill-library-editor-actions">
                    {skillEditingVersion ? (
                      <button type="button" className="ghost" onClick={() => {
                        setSkillDraftName('')
                        setSkillDraftDescription('')
                        setSkillDraftContent('')
                        setSkillEditingVersion(null)
                        setSkillImportNote(null)
                      }}>取消编辑</button>
                    ) : null}
                    <button type="button" className="btn-primary" disabled={skillSaving || !skillDraftName.trim() || !skillDraftContent.trim()} onClick={() => void handlePublishSkill()}>
                      {skillSaving ? '发布中…' : skillEditingVersion ? '发布新版本' : '创建 Skill'}
                    </button>
                  </div>
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
      {rpBridgeMessages.length ? (
        <div className="rp-bridge-backdrop" role="presentation" onClick={() => setRpBridgeMessages([])}>
          <section className="rp-bridge-dialog glass-card" role="dialog" aria-modal="true" aria-label="加入 RP 上下文" onClick={(event) => event.stopPropagation()}>
            <div className="rp-bridge-header">
              <div><h3>加入 RP 上下文</h3><p>保存原聊天消息 ID。RP 会在需要回复时读取原消息，不要求你复制粘贴。</p></div>
              <button type="button" className="ghost" onClick={() => setRpBridgeMessages([])}>关闭</button>
            </div>
            <div className="rp-bridge-preview-list">
              {rpBridgeMessages.slice(0, 4).map((message) => <blockquote key={message.id} className="rp-bridge-preview">{message.content.slice(0, 320)}{message.content.length > 320 ? '…' : ''}</blockquote>)}
              {rpBridgeMessages.length > 4 ? <p className="tips">另有 {rpBridgeMessages.length - 4} 条已选择消息。</p> : null}
            </div>
            {rpBridgeLoading ? <p className="tips">读取房间中…</p> : null}
            <div className="rp-bridge-room-list">
              {rpBridgeRooms.map((room) => {
                const ids = Array.isArray(room.settings?.chat_context_message_ids) ? room.settings.chat_context_message_ids : []
                const linked = rpBridgeMessages.every((message) => ids.includes(message.id))
                return <button key={room.id} type="button" className={linked ? 'is-linked' : ''} disabled={rpBridgeLoading || linked} onClick={() => void addMessagesToRpRoom(room)}><strong>{room.title || '未命名 RP 房间'}</strong><span>{linked ? '已引用' : `加入 ${rpBridgeMessages.length} 条`}</span></button>
              })}
            </div>
            {!rpBridgeLoading && rpBridgeRooms.length === 0 ? <p className="tips">还没有可用的 RP 房间。</p> : null}
            {rpBridgeNotice ? <p className="tips">{rpBridgeNotice}</p> : null}
          </section>
        </div>
      ) : null}

      <FileArtifactDialog open={fileArtifact !== null} initialName={fileArtifact?.name ?? 'Veyr-文件'} initialContent={fileArtifact?.content ?? ''} onClose={() => setFileArtifact(null)} />

      {branchDiffOpen
        ? createPortal(
            <div className="branch-diff-backdrop" role="presentation" onClick={() => setBranchDiffOpen(false)}>
              <section
                className="branch-diff-dialog glass-card"
                role="dialog"
                aria-modal="true"
                aria-label="分支对比"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="branch-diff-header">
                  <div>
                    <h3>分支对比</h3>
                    <p>只读比较。A 是当前分支；选择另一个叶节点作为 B。不会切换分支、写数据库或调用模型。</p>
                  </div>
                  <button type="button" className="ghost" onClick={() => setBranchDiffOpen(false)}>关闭</button>
                </div>
                {branchDiffLoading ? <p className="tips">正在读取当前会话的完整分支树…</p> : null}
                {branchDiffError ? <p className="context-inspector-error">{branchDiffError}</p> : null}
                {!branchDiffLoading && branchDiffAlternateTips.length === 0 ? (
                  <p className="branch-diff-empty">当前没有另一个可比较的分支叶节点。</p>
                ) : null}
                {branchDiffAlternateTips.length > 0 ? (
                  <>
                    <div className="branch-diff-picker">
                      <label>
                        <span>A · 当前分支</span>
                        <input
                          readOnly
                          value={currentBranchTipId
                            ? chatBranchTipLabel(
                                branchDiffTips.find((tip) => tip.id === currentBranchTipId)
                                  ?? {
                                    id: currentBranchTipId,
                                    createdAt: messages.at(-1)?.createdAt ?? '',
                                    role: messages.at(-1)?.role ?? 'assistant',
                                    preview: messages.at(-1)?.content.slice(0, 72) ?? currentBranchTipId,
                                    depth: messages.length,
                                  },
                                Math.max(0, branchDiffTips.findIndex((tip) => tip.id === currentBranchTipId)),
                              )
                            : '当前分支 tip 不可用'}
                        />
                      </label>
                      <label>
                        <span>B · 对比分支</span>
                        <select value={branchDiffOtherTipId} onChange={(event) => setBranchDiffOtherTipId(event.target.value)}>
                          {branchDiffAlternateTips.map((tip) => (
                            <option key={tip.id} value={tip.id}>
                              {chatBranchTipLabel(tip, branchDiffTips.findIndex((item) => item.id === tip.id))}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {branchDiffResult ? (
                      <>
                        <div className="branch-diff-common">
                          <strong>共同祖先</strong>
                          {branchDiffResult.commonAncestor ? (
                            <span>
                              {branchDiffResult.commonAncestor.role === 'user' ? '咪咪' : '维尔'} · {branchDiffResult.commonAncestor.content.replace(/\s+/gu, ' ').slice(0, 180)}
                              {branchDiffResult.commonAncestor.content.length > 180 ? '…' : ''}
                            </span>
                          ) : <span>没有可识别的共同祖先</span>}
                        </div>
                        <div className="branch-diff-columns">
                          {([
                            ['A · 当前分支', branchDiffResult.leftOnly],
                            ['B · 对比分支', branchDiffResult.rightOnly],
                          ] as const).map(([label, branchMessages]) => (
                            <section key={label} className="branch-diff-column">
                              <h4>{label} · 分叉后 {branchMessages.length} 条</h4>
                              {branchMessages.length === 0 ? <p className="tips">这一侧没有额外消息。</p> : branchMessages.map((message) => (
                                <article key={message.id} className={`branch-diff-message branch-diff-message--${message.role}`}>
                                  <header>
                                    <strong>{message.role === 'user' ? '咪咪' : '维尔'}</strong>
                                    <span>{formatTime(message.createdAt)}</span>
                                  </header>
                                  <pre>{message.content}</pre>
                                </article>
                              ))}
                            </section>
                          ))}
                        </div>
                      </>
                    ) : null}
                  </>
                ) : null}
              </section>
            </div>,
            document.body,
          )
        : null}

      {contextInspectorOpen
        ? createPortal(
            <div className="context-inspector-backdrop" role="presentation">
              <section className="context-inspector-dialog glass-card" role="dialog" aria-modal="true" aria-label="上下文检查">
                <div className="context-inspector-header">
                  <div>
                    <h3>上下文检查</h3>
                    <p>只读预览。不会调用聊天模型、不会重算摘要，也不会写入压缩缓存。</p>
                  </div>
                  <button type="button" className="ghost" onClick={() => setContextInspectorOpen(false)}>关闭</button>
                </div>
                {contextInspectorLoading ? <p className="context-inspector-status">正在读取当前分支…</p> : null}
                {contextInspectorError ? <p className="context-inspector-error">{contextInspectorError}</p> : null}
                {contextInspectorResult ? (
                  <>
                    <div className="context-inspector-grid">
                      <div><span>Provider</span><strong>{contextInspectorResult.provider.name}</strong></div>
                      <div><span>模型</span><strong>{contextInspectorResult.model.id}</strong></div>
                      <div><span>预计 token</span><strong>{contextInspectorResult.tokenEstimate.toLocaleString()}</strong></div>
                      <div><span>上下文上限</span><strong>{contextInspectorResult.model.contextLength.toLocaleString()}</strong></div>
                      <div><span>分支消息</span><strong>{contextInspectorResult.historyMessageCount}</strong></div>
                      <div><span>压缩</span><strong>{contextInspectorResult.compression.enabled ? contextInspectorResult.compression.source : '关闭'}</strong></div>
                    </div>
                    {contextInspectorResult.cacheBreakdown ? (
                      <div className="context-inspector-meta">
                        <span>稳定前缀：{contextInspectorResult.cacheBreakdown.stablePrefixTokens.toLocaleString()} tok</span>
                        <span>规范历史：{contextInspectorResult.cacheBreakdown.canonicalHistoryTokens.toLocaleString()} tok</span>
                        <span>本轮动态层：{contextInspectorResult.cacheBreakdown.turnContextTokens.toLocaleString()} tok</span>
                        <span>消息共同前缀：{contextInspectorResult.cacheBreakdown.reusablePrefixTokens.toLocaleString()} tok · 占消息 token {(contextInspectorResult.cacheBreakdown.reusablePrefixRatio * 100).toFixed(1)}%</span>
                        <span>首个变化层：{contextInspectorResult.cacheBreakdown.firstChangedLayer === 'stable-prefix'
                          ? '稳定前缀（需检查）'
                          : contextInspectorResult.cacheBreakdown.firstChangedLayer === 'turn-context'
                            ? '本轮动态上下文'
                            : contextInspectorResult.cacheBreakdown.firstChangedLayer === 'tail-context'
                              ? '历史尾部之后'
                              : '无变化'}</span>
                        <span>共同前缀消息：{contextInspectorResult.cacheBreakdown.commonPrefixMessageCount} 条</span>
                        <span>工具 schema：{contextInspectorResult.cacheBreakdown.toolSchemaExact && contextInspectorResult.cacheBreakdown.toolSchemaTokens !== null
                          ? `${contextInspectorResult.cacheBreakdown.toolSchemaTokens.toLocaleString()} tok`
                          : '只读快照不报伪精确值'}</span>
                      </div>
                    ) : null}
                    {!contextInspectorResult.exact ? (
                      <div className="context-inspector-notice">
                        下一次真实发送会触发重新摘要。Inspector 不调用摘要模型，所以这里展示的是重摘要前的源上下文，最终摘要文本会在真实发送时生成。
                      </div>
                    ) : null}
                    <div className="context-inspector-meta">
                      <span>视觉能力：{contextInspectorResult.model.capabilities.vision || contextInspectorResult.model.capabilities.image_input ? '可用' : '未启用'}</span>
                      <span>保留最近消息：{contextInspectorResult.compression.keepRecentMessages ?? '—'}</span>
                      <span>普通压缩阈值：{contextInspectorResult.compression.triggerLimit?.toLocaleString() ?? '—'}</span>
                       {contextInspectorResult.compression.importantTriggerLimit != null ? <>
                         <span>实际输入上限：{contextInspectorResult.compression.hardInputLimit?.toLocaleString()}</span>
                         <span>重要消息延迟压缩阈值：{contextInspectorResult.compression.importantTriggerLimit.toLocaleString()}</span>
                         <span>重要消息：{contextInspectorResult.compression.protectedMessageCount ?? 0} 条；本轮预计压缩 {contextInspectorResult.compression.protectedCompressionCount ?? 0} 条</span>
                         <span>当前估算：{contextInspectorResult.compression.activeTokens?.toLocaleString()}；预计压缩后：{contextInspectorResult.compression.projectedTokens?.toLocaleString()} tokens（最终注入前）</span>
                       </> : null}
                      <span>思考：{contextInspectorResult.reasoning.enabled
                        ? `${contextInspectorResult.reasoning.requestedEffort ?? 'auto'} → ${contextInspectorResult.reasoning.resolvedEffort ?? 'Provider 默认'}`
                        : '关闭'}</span>
                      <span>Profile：{contextInspectorResult.runtime?.profileKey ?? '—'}</span>
                      <span>Stable fingerprint：{contextInspectorResult.runtime?.compositionFingerprint?.slice(0, 16) || '—'}</span>
                      <span>额外 Veyr Base 继承：{contextInspectorResult.veyrBase?.enabled
                        ? `${contextInspectorResult.veyrBase.applied ? '已注入' : '未注入'} · depth ${contextInspectorResult.veyrBase.requestedDepth ?? '—'} → ${contextInspectorResult.veyrBase.resolvedDepth ?? '—'} · role ${contextInspectorResult.veyrBase.preferredRole ?? '—'} → ${contextInspectorResult.veyrBase.resolvedRole ?? '—'}`
                        : (contextInspectorResult.runtime?.profileKey === 'app_chat' || contextInspectorResult.runtime?.profileKey === 'app_chat_minimal')
                          ? '关闭（完整 Chat 已含 Core）'
                          : '关闭'}</span>
                      <span>Relay Shield：{contextInspectorResult.relayShield?.mode === 'lite'
                        ? `Lite · ${contextInspectorResult.relayShield.applied ? '本轮已包裹' : '当前表面跳过'} · +≈${Math.round(contextInspectorResult.relayShield.estimatedTokens)} tokens`
                        : '关闭'}</span>
                    </div>
                    {contextInspectorResult.veyrState ? (
                      <div className="context-inspector-meta">
                        {contextInspectorResult.veyrState.affect ? (
                          <>
                            <span>情绪：{veyrMoodLabel(contextInspectorResult.veyrState.affect.mood)} · {Math.round(contextInspectorResult.veyrState.affect.moodIntensity)}/100{contextInspectorResult.veyrState.affect.unresolved ? ' · 有未结事项' : ''}</span>
                            <span>亲近 {Math.round(contextInspectorResult.veyrState.affect.warmth)} · 活泼 {Math.round(contextInspectorResult.veyrState.affect.playfulness)} · 好奇 {Math.round(contextInspectorResult.veyrState.affect.curiosity)}</span>
                            <span>守护 {Math.round(contextInspectorResult.veyrState.affect.protectiveness)} · 欲望 {Math.round(contextInspectorResult.veyrState.affect.desire)} · 愉快 {Math.round(contextInspectorResult.veyrState.affect.pleasure)}</span>
                            <span>主动 {Math.round(contextInspectorResult.veyrState.affect.initiative)} · 坚定 {Math.round(contextInspectorResult.veyrState.affect.conviction)}</span>
                            <span>情绪事件：{contextInspectorResult.veyrState.affectDiagnostic?.event ?? 'none'} · 来源 {contextInspectorResult.veyrState.affectDiagnostic?.source ?? 'unknown'}</span>
                            <span>事件诊断：{contextInspectorResult.veyrState.affectDiagnostic?.reason ?? '旧消息没有诊断记录'}</span>
                          </>
                        ) : <span>情绪：尚无已保存状态</span>}
                        <span>回应护轨：{contextInspectorResult.veyrState.responsePattern
                          ? Object.entries(contextInspectorResult.veyrState.responsePattern.scores)
                              .filter(([, score]) => score > 0)
                              .map(([name, score]) => `${name} ${score}/3`)
                              .join(' · ') || '清空'
                          : '尚无状态'}</span>
                      </div>
                    ) : null}
                    <div className="context-inspector-messages">
                      <h4>Cost · 最近 30 天</h4>
                      {costInspectorRows.length === 0 ? <p className="tips">尚无 usage 记录。</p> : costInspectorRows.slice(0, 24).map((row, index) => (
                        <details key={`${row.day}-${row.module}-${row.provider}-${row.model}-${index}`}>
                          <summary>
                            <span>{row.day ?? '未知日期'} · {row.module ?? 'other'}</span>
                            <span>{row.provider ?? 'unknown'} / {row.model ?? 'unknown'} · {row.calls} 次</span>
                          </summary>
                          <pre>{[
                            `成功状态：${row.success === null ? '未记录' : row.success ? '成功' : '失败'}`,
                            `输入 / 输出：${row.promptTokens.toLocaleString()} / ${row.completionTokens.toLocaleString()} tokens`,
                            `缓存命中：${(row.cacheHitRatio * 100).toFixed(1)}% · cached ${row.cachedTokens.toLocaleString()} · write ${row.cacheWriteTokens.toLocaleString()}`,
                            `预计未缓存输入：${row.uncachedInputTokens.toLocaleString()} tokens`,
                            `Provider cost：$${row.costUsd.toFixed(6)} · tool rounds ${row.toolRounds}`,
                            `payload / history / prompt / tools / retrieval：${row.requestPayloadBytes} / ${row.historyBytes} / ${row.systemPromptBytes} / ${row.toolSchemaBytes} / ${row.retrievalBytes} bytes`,
                            `context / TTFT / total：${row.averageContextBuildMs ?? '—'} / ${row.averageProviderTtftMs ?? '—'} / ${row.averageTotalLatencyMs ?? '—'} ms`,
                          ].join('\n')}</pre>
                        </details>
                      ))}
                    </div>
                    {contextInspectorResult.runtime ? (
                      <div className="context-inspector-messages">
                        <h4>Prompt 层</h4>
                        {contextInspectorResult.runtime.promptLayers.map((layer, index) => (
                          <details key={`${layer.slot}-${layer.name}-${index}`}>
                            <summary>
                              <span>{index + 1}. {layer.slot}</span>
                              <span>{layer.name}{layer.version === null ? ' · legacy' : ` · v${layer.version}`} · {layer.characters?.toLocaleString() ?? '—'} chars / {layer.estimatedTokens?.toLocaleString() ?? '—'} tok</span>
                            </summary>
                            <pre>{layer.source}</pre>
                          </details>
                        ))}
                        <div className="context-inspector-meta">
                          <span>Skills：{contextInspectorResult.runtime.skillNames.length
                            ? contextInspectorResult.runtime.skillNames.join('、')
                            : '无'}</span>
                          {contextInspectorResult.runtime.skillPolicy ? (
                            <>
                              <span>必用 Skills：{contextInspectorResult.runtime.skillPolicy.requiredNames.join('、') || '无'}</span>
                              <span>可选 Skills：{contextInspectorResult.runtime.skillPolicy.optionalNames.join('、') || '无'}</span>
                              {(() => {
                                const receipt = adultSkillReceipt(contextInspectorResult)
                                return (
                                  <span>
                                    成人 Skill 收据：
                                    必用 {receipt.required ? '✓' : '×'} ·
                                    目录 {receipt.catalogRequired ? '✓' : '×'} ·
                                    Prompt层 {receipt.promptLayerLoaded ? '✓' : '×'} ·
                                    正文 {receipt.bodyPresent ? '✓' : '×'} ·
                                    动态重复已移除 {receipt.dynamicDuplicateAbsent ? '✓' : '×'}
                                  </span>
                                )
                              })()}
                            </>
                          ) : null}
                          {contextInspectorResult.runtime.toolSelection ? (
                            <>
                              <span>日用：{contextInspectorResult.runtime.toolSelection.dailyEnabled ? 'ON' : 'OFF'} · {contextInspectorResult.runtime.toolSelection.dailyToolNames.join('、') || '无'}</span>
                              <span>记档：{contextInspectorResult.runtime.toolSelection.archiveEnabled ? 'ON' : 'OFF'} · {contextInspectorResult.runtime.toolSelection.archiveToolNames.join('、') || '无'}</span>
                              <span>搜索：{contextInspectorResult.runtime.toolSelection.searchMode.toUpperCase()} · {contextInspectorResult.runtime.toolSelection.searchToolNames.join('、') || (contextInspectorResult.runtime.toolSelection.finalToolNames.includes('search_router') ? '由 search_router 按需展开' : '无额外搜索工具')}</span>
                              {contextInspectorResult.runtime.toolSelection.searchReason ? <span>搜索原因：{contextInspectorResult.runtime.toolSelection.searchReason}</span> : null}
                              <span>已展开来源：{contextInspectorResult.runtime.toolSelection.searchRouterSources.join('、') || '尚无'}</span>
                              <span>意图门控：{contextInspectorResult.runtime.toolSelection.intentGatedToolNames.join('、') || '无'}</span>
                              <span>跨线程自动召回：{contextInspectorResult.runtime.toolSelection.archiveRecallToolNames.join('、') || '无'}</span>
                              <span>常驻：{contextInspectorResult.runtime.toolSelection.alwaysOnToolNames.join('、') || '无'}</span>
                              <span>最终发送：{contextInspectorResult.runtime.toolSelection.finalToolNames.join('、') || '无'}</span>
                            </>
                          ) : null}
                          <span>工具：{contextInspectorResult.runtime.toolNames.length
                            ? contextInspectorResult.runtime.toolNames.join('、')
                            : contextInspectorResult.runtime.toolsNote ?? '无'}</span>
                        </div>
                      </div>
                    ) : null}
                    <div className="context-inspector-actions">
                      <button type="button" className="ghost" onClick={() => void handleCopyContextInspector()}>复制完整快照</button>
                      <button type="button" className="ghost" onClick={handleDownloadContextInspector}>导出 JSON</button>
                      {contextInspectorExportStatus ? <span>{contextInspectorExportStatus}</span> : null}
                    </div>
                    <div className="context-inspector-messages">
                      {contextInspectorResult.messages.map((message) => (
                        <details key={`${message.index}-${message.role}`}>
                          <summary>
                            <span>{message.index + 1}. {message.role}</span>
                            <span>{message.content.length.toLocaleString()} 字符</span>
                          </summary>
                          <pre>{message.content || '(empty)'}</pre>
                        </details>
                      ))}
                    </div>
                  </>
                ) : null}
              </section>
            </div>,
            document.body,
          )
        : null}
      {memoryNearbyMessage
        ? createPortal(
            <div className="checkpoint-backdrop" role="presentation" onClick={() => {
              if (!memoryNearbyExtracting) setMemoryNearbyMessage(null)
            }}>
              <section className="checkpoint-dialog glass-card memory-nearby-dialog" role="dialog" aria-modal="true" aria-label="记忆此处附近" onClick={(event) => event.stopPropagation()}>
                <div className="checkpoint-dialog__header">
                  <div>
                    <h3>记忆此处附近</h3>
                    <p>以这条消息为中心读取原始聊天。任一侧设为 0，就从本条开始或到本条结束。</p>
                  </div>
                  <button type="button" className="ghost" disabled={memoryNearbyExtracting} onClick={() => setMemoryNearbyMessage(null)}>关闭</button>
                </div>
                <div className="memory-nearby-grid">
                  <label>前面几轮<input type="number" min="0" max={MEMORY_NEARBY_MAX_TURNS} value={memoryBeforeTurns} onChange={(event) => setMemoryBeforeTurns(Math.min(MEMORY_NEARBY_MAX_TURNS, Math.max(0, Number.parseInt(event.target.value || '0', 10))))} /></label>
                  <label>后面几轮<input type="number" min="0" max={MEMORY_NEARBY_MAX_TURNS} value={memoryAfterTurns} onChange={(event) => setMemoryAfterTurns(Math.min(MEMORY_NEARBY_MAX_TURNS, Math.max(0, Number.parseInt(event.target.value || '0', 10))))} /></label>
                </div>
                <p className="tips">本条消息始终包含在范围内。提取结果只进入 Pending。</p>
                {memoryNearbyNotice ? <p className="tips">{memoryNearbyNotice}</p> : null}
                <div className="context-inspector-actions">
                  <button type="button" className="btn-primary" disabled={memoryNearbyExtracting} onClick={() => void handleExtractNearbyMemory()}>
                    {memoryNearbyExtracting ? '提取中…' : '提取到 Pending'}
                  </button>
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
      <ConfirmDialog
        open={pendingBranchDelete !== null}
        title="删除从这里开始的整个分支？"
        description={pendingBranchDelete
          ? `起点：“${buildLetterPreview(pendingBranchDelete.message.content || '（空消息）')}”。这条消息本身和它后面的所有分支共 ${pendingBranchDelete.deleteCount} 条会删除。${pendingBranchDelete.siblingCount > 0 ? `同级其他分支 ${pendingBranchDelete.siblingCount} 条会保留。` : '这里没有同级分支，删除后会回到上一条消息。'}它之前的消息会保留。`
          : undefined}
        confirmLabel={pendingBranchDelete ? `删除这 ${pendingBranchDelete.deleteCount} 条` : '删除整个分支'}
        onCancel={() => setPendingBranchDelete(null)}
        onConfirm={() => void handleConfirmBranchDelete()}
      />
      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除这条消息？"
        description="此操作会从当前会话中移除这条消息。"
        confirmLabel="删除"
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}

export default ChatPage
