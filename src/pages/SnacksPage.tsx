import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import type { MouseEvent } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import MarkdownRenderer from '../components/MarkdownRenderer'
import WorkflowSurfaceControl from '../components/WorkflowSurfaceControl'
import type {
  LanguagePracticeAssistType,
  LanguagePracticeMode,
  SnackPost,
  SnackReply,
  RpNpcCard,
  WikiEntry,
} from '../types'
import {
  createSnackPost,
  createSnackReply,
  fetchDeletedSnackReplies,
  fetchDeletedSnackPosts,
  fetchSnackPosts,
  fetchSnackReplies,
  fetchSnackRepliesByPost,
  fetchRpNpcCards,
  fetchRpSessions,
  listWikiEntries,
  restoreSnackReply,
  restoreSnackPost,
  softDeleteSnackPost,
  softDeleteSnackReply,
} from '../storage/supabaseSync'
import { supabase } from '../supabase/client'
import {
  LANGUAGE_PRACTICE_ASSISTS,
  LANGUAGE_PRACTICE_MODES,
  buildLanguagePracticePrompt,
} from '../lib/languagePractice'
import { buildInputDecoderPrompt, type InputDecoderConfig } from '../lib/inputDecoder'
import {
  keepInputDecoderCandidate,
  loadInputDecoderConfig,
  rejectInputDecoderPattern,
  rememberInputDecoderCandidate,
  saveInputDecoderConfig,
} from '../storage/inputDecoder'
import { loadMiniVeyrContinuity } from '../storage/runtimePrompts'
import { callMcpTool, listMcpTools, type McpAuth, type McpToolDefinition } from '../lib/mcpTools'
import {
  SEARCH_ROUTER_TOOL_NAME,
  createSearchRouterTool,
  parseSearchRouterArguments,
  selectSearchSourceTools,
} from '../lib/searchRouting'
import './SnacksPage.css'
import { extractLlmUsage, logLlmUsage } from '../utils/llmUsage'
import { resolveWorkflowInstructionLayers, type WorkflowInstructionConfig } from '../lib/workflowInstructions'
import { buildWikiCompanionPrompt } from '../lib/companionCharacters'

type SnacksPageProps = {
  user: User | null
  entryMode?: 'phone' | 'game'
  snackAiConfig: {
    model: string
    temperature: number
    topP: number
    maxTokens: number
  }
  workflowInstructionConfig: WorkflowInstructionConfig
}

type PracticeMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }>
  tool_call_id?: string
}

type PracticeModelResult = {
  content: string
  reasoningText?: string
  model: string
  provider: string
  protocol?: string
  toolCalls: NonNullable<PracticeMessage['tool_calls']>
}

const maxLength = 1000
type PracticeCompanion = 'none' | 'veyr' | `rp:${string}` | `wiki:${string}`

const PRACTICE_WORD_COUNTS: Array<3 | 4 | 5> = [3, 4, 5]
const practicePreferenceKey = (userId: string) => `veyr-language-practice-options:${userId}`

const createPendingReplyId = (postId: string) =>
  `pending-${postId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const formatChineseTime = (timestamp: string) =>
  new Date(timestamp).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

const getReplyPreview = (reply: SnackReply | undefined) => {
  if (!reply) {
    return '暂无回复'
  }
  return reply.content.length > 30 ? `${reply.content.slice(0, 30)}…` : reply.content
}

const SnacksPage = ({ user, snackAiConfig, workflowInstructionConfig, entryMode = 'phone' }: SnacksPageProps) => {
  const navigate = useNavigate()
  const [draft, setDraft] = useState('')
  const [posts, setPosts] = useState<SnackPost[]>([])
  const [repliesByPost, setRepliesByPost] = useState<Record<string, SnackReply[]>>({})
  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({})
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [publishing, setPublishing] = useState(false)
  const [submittingReplyPostId, setSubmittingReplyPostId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<SnackPost | null>(null)
  const [pendingDeleteReply, setPendingDeleteReply] = useState<SnackReply | null>(null)
  const [showTrash, setShowTrash] = useState(false)
  const [trashPosts, setTrashPosts] = useState<SnackPost[]>([])
  const [trashReplies, setTrashReplies] = useState<SnackReply[]>([])
  const [trashLoading, setTrashLoading] = useState(false)
  const [restoringPostId, setRestoringPostId] = useState<string | null>(null)
  const [restoringReplyId, setRestoringReplyId] = useState<string | null>(null)
  const [deletingPermanentPostId, setDeletingPermanentPostId] = useState<string | null>(null)
  const [deletingPermanentReplyId, setDeletingPermanentReplyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [generatingPostId, setGeneratingPostId] = useState<string | null>(null)
  const [exerciseMode, setExerciseMode] = useState<LanguagePracticeMode>('free_write')
  const [assistType, setAssistType] = useState<LanguagePracticeAssistType>('auto')
  const [wordCount, setWordCount] = useState<3 | 4 | 5>(3)
  const [practiceCompanion, setPracticeCompanion] = useState<PracticeCompanion>('none')
  const [practiceNpcCards, setPracticeNpcCards] = useState<RpNpcCard[]>([])
  const [practiceWikiPeople, setPracticeWikiPeople] = useState<WikiEntry[]>([])
  const [searchEnabled, setSearchEnabled] = useState(false)
  const [practiceReasoning, setPracticeReasoning] = useState(false)
  const [decoderConfig, setDecoderConfig] = useState<InputDecoderConfig>({
    confirmed_patterns: [],
    candidate_patterns: [],
    disabled_patterns: [],
    markers: [],
  })
  const [showDecoderLearning, setShowDecoderLearning] = useState(false)
  const [decoderRaw, setDecoderRaw] = useState('')
  const [decoderMeaning, setDecoderMeaning] = useState('')
  const [decoderCause, setDecoderCause] = useState('')
  const [decoderMarker, setDecoderMarker] = useState('')
  const [decoderMarkerMeaning, setDecoderMarkerMeaning] = useState('')
  const replyInputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({})

  const refreshPosts = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await fetchSnackPosts()
      setPosts(list)
      const postIds = list.map((post) => post.id)
      const replies = await fetchSnackReplies(postIds)
      const nextReplies: Record<string, SnackReply[]> = {}
      replies.forEach((reply) => {
        if (!nextReplies[reply.postId]) {
          nextReplies[reply.postId] = []
        }
        nextReplies[reply.postId].push(reply)
      })
      setRepliesByPost(nextReplies)
    } catch (loadError) {
      console.warn('加载语言练习失败', loadError)
      setError('加载失败，请稍后重试。')
    } finally {
      setLoading(false)
    }
  }, [])

  const refreshTrashPosts = useCallback(async () => {
    setTrashLoading(true)
    setError(null)
    try {
      const [postList, replyList] = await Promise.all([fetchDeletedSnackPosts(), fetchDeletedSnackReplies()])
      setTrashPosts(postList)
      setTrashReplies(replyList)
    } catch (loadError) {
      console.warn('加载回收站失败', loadError)
      setError('回收站加载失败，请稍后重试。')
    } finally {
      setTrashLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshPosts()
  }, [refreshPosts])

  useEffect(() => {
    if (!user) return
    try {
      setPracticeReasoning(window.localStorage.getItem(`veyr-language-practice-reasoning:${user.id}`) === '1')
    } catch {
      setPracticeReasoning(false)
    }
    void loadInputDecoderConfig(user.id)
      .then(setDecoderConfig)
      .catch((loadError) => console.warn('读取 Input Decoder 配置失败', loadError))
  }, [user])

  useEffect(() => {
    if (!user) {
      setPracticeNpcCards([])
      return
    }
    try {
      const stored = window.localStorage.getItem(practicePreferenceKey(user.id))
      if (stored) {
        const parsed = JSON.parse(stored) as { wordCount?: unknown; companion?: unknown; assistType?: unknown }
        if (parsed.wordCount === 3 || parsed.wordCount === 4 || parsed.wordCount === 5) {
          setWordCount(parsed.wordCount)
        }
        if (typeof parsed.companion === 'string') {
          setPracticeCompanion(parsed.companion as PracticeCompanion)
        }
        if (typeof parsed.assistType === 'string') {
          setAssistType(parsed.assistType as LanguagePracticeAssistType)
        }
      }
    } catch {
      // Current practice options are allowed to fall back to defaults.
    }

    let cancelled = false
    void Promise.all([
      fetchRpSessions(user.id, false),
      fetchRpSessions(user.id, true),
      listWikiEntries(),
    ])
      .then(async ([activeRooms, archivedRooms, wikiEntries]) => {
        const groups = await Promise.all(
          [...activeRooms, ...archivedRooms].map((room) => fetchRpNpcCards(room.id, user.id)),
        )
        return { groups, wikiEntries }
      })
      .then(({ groups, wikiEntries }) => {
        if (cancelled) return
        const byId = new Map<string, RpNpcCard>()
        groups.flat().forEach((card) => byId.set(card.id, card))
        setPracticeNpcCards([...byId.values()])
        setPracticeWikiPeople(
          wikiEntries
            .filter((entry) => entry.entryType === 'person')
            .sort((a, b) => a.title.localeCompare(b.title)),
        )
      })
      .catch((loadError) => console.warn('读取语言陪练角色失败', loadError))
    return () => {
      cancelled = true
    }
  }, [user])

  useEffect(() => {
    if (!user) return
    try {
      window.localStorage.setItem(
        practicePreferenceKey(user.id),
        JSON.stringify({ wordCount, companion: practiceCompanion, assistType }),
      )
    } catch {
      // Local preference persistence is best-effort.
    }
  }, [assistType, practiceCompanion, user, wordCount])

  useEffect(() => {
    if (!user) return
    try {
      window.localStorage.setItem(
        `veyr-language-practice-reasoning:${user.id}`,
        practiceReasoning ? '1' : '0',
      )
    } catch {
      // Local preference persistence is best-effort.
    }
  }, [practiceReasoning, user])

  useEffect(() => {
    if (showTrash) {
      void refreshTrashPosts()
    }
  }, [refreshTrashPosts, showTrash])

  useEffect(() => {
    const refreshCurrentView = () => {
      if (showTrash) {
        void refreshTrashPosts()
      } else {
        void refreshPosts()
      }
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshCurrentView()
      }
    }
    const onFocus = () => {
      refreshCurrentView()
    }

    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
    }
  }, [refreshPosts, refreshTrashPosts, showTrash])

  const trimmed = draft.trim()
  const publishContent = trimmed || (
    exerciseMode === 'random_word'
      ? `请给我${wordCount}个随机词作为这次词→句练习的起点；词性可以混合，我不需要全部使用。`
      : ''
  )
  const draftTooLong = trimmed.length > maxLength
  const publishDisabled = !user || publishing || publishContent.length === 0 || draftTooLong
  const draftHint = useMemo(() => `${trimmed.length}/${maxLength}`, [trimmed.length])

  const handlePublish = async () => {
    if (!user || publishDisabled) {
      return
    }
    setPublishing(true)
    setError(null)
    setNotice(null)
    try {
      const created = await createSnackPost(publishContent, {
        exerciseMode,
        assistType,
      })
      setPosts((current) => [created, ...current])
      setDraft('')
    } catch (publishError) {
      console.warn('保存语言练习失败', publishError)
      setError('发布失败，请稍后重试。')
    } finally {
      setPublishing(false)
    }
  }

  const handleAddDecoderCandidate = async () => {
    if (!user || !decoderRaw.trim() || !decoderMeaning.trim()) return
    try {
      const next = await rememberInputDecoderCandidate(user.id, {
        raw: decoderRaw,
        meaning: decoderMeaning,
        cause: decoderCause,
      })
      setDecoderConfig(next)
      setDecoderRaw('')
      setDecoderMeaning('')
      setDecoderCause('')
      setNotice('已加入 Decoder 候选；尚未永久确认。')
    } catch (saveError) {
      console.warn('保存 Decoder 候选失败', saveError)
      setError('保存 Decoder 候选失败，请稍后重试。')
    }
  }

  const handleKeepDecoderCandidate = async (raw: string, meaning: string) => {
    if (!user) return
    try {
      const next = await keepInputDecoderCandidate(user.id, raw, meaning)
      setDecoderConfig(next)
      setNotice('这条解释已确认。')
    } catch (saveError) {
      console.warn('确认 Decoder 候选失败', saveError)
      setError('确认 Decoder 候选失败，请稍后重试。')
    }
  }

  const handleRejectDecoderPattern = async (raw: string) => {
    if (!user) return
    try {
      const next = await rejectInputDecoderPattern(user.id, raw)
      setDecoderConfig(next)
      setNotice('这条原始模式已停用。')
    } catch (saveError) {
      console.warn('停用 Decoder 模式失败', saveError)
      setError('停用 Decoder 模式失败，请稍后重试。')
    }
  }

  const handleAddDecoderMarker = async () => {
    if (!user || !decoderMarker.trim() || !decoderMarkerMeaning.trim()) return
    const marker = decoderMarker.trim().slice(0, 24)
    const meaning = decoderMarkerMeaning.trim().slice(0, 240)
    try {
      const nextMarkers = [
        ...decoderConfig.markers.filter((item) => item.marker !== marker),
        { marker, meaning },
      ].slice(-32)
      const next = await saveInputDecoderConfig(user.id, {
        ...decoderConfig,
        markers: nextMarkers,
      })
      setDecoderConfig(next)
      setDecoderMarker('')
      setDecoderMarkerMeaning('')
      setNotice('已保存这个 inline marker；普通 Chat 和语言练习都会读取。')
    } catch (saveError) {
      console.warn('保存 Decoder marker 失败', saveError)
      setError('保存 marker 失败，请稍后重试。')
    }
  }

  const handleDeleteDecoderMarker = async (marker: string) => {
    if (!user) return
    try {
      const next = await saveInputDecoderConfig(user.id, {
        ...decoderConfig,
        markers: decoderConfig.markers.filter((item) => item.marker !== marker),
      })
      setDecoderConfig(next)
      setNotice('这个 marker 已删除。')
    } catch (saveError) {
      console.warn('删除 Decoder marker 失败', saveError)
      setError('删除 marker 失败，请稍后重试。')
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete || !user) {
      return
    }
    try {
      await softDeleteSnackPost(pendingDelete.id)
      setPosts((current) => current.filter((post) => post.id !== pendingDelete.id))
      setNotice('已移入回收站')
      setPendingDelete(null)
    } catch (deleteError) {
      console.warn('删除语言练习失败', deleteError)
      setError('删除失败，请重试；若仍失败请稍后再试。')
      setPendingDelete(null)
    }
  }

  const handleDeleteReply = async () => {
    if (!pendingDeleteReply) {
      return
    }
    try {
      await softDeleteSnackReply(pendingDeleteReply.id)
      setRepliesByPost((current) => ({
        ...current,
        [pendingDeleteReply.postId]: (current[pendingDeleteReply.postId] ?? []).filter(
          (reply) => reply.id !== pendingDeleteReply.id,
        ),
      }))
      setNotice('已移入回收站')
      setPendingDeleteReply(null)
    } catch (deleteError) {
      console.warn('删除零食回复失败', deleteError)
      setError('删除回复失败，请稍后重试。')
      setPendingDeleteReply(null)
    }
  }

  const handleRestore = async (postId: string) => {
    setRestoringPostId(postId)
    setError(null)
    try {
      await restoreSnackPost(postId)
      setTrashPosts((current) => current.filter((post) => post.id !== postId))
      setNotice('恢复成功')
      await refreshPosts()
    } catch (restoreError) {
      console.warn('恢复语言练习失败', restoreError)
      setError('恢复失败，请稍后重试。')
    } finally {
      setRestoringPostId(null)
    }
  }

  const handleRestoreReply = async (reply: SnackReply) => {
    setRestoringReplyId(reply.id)
    setError(null)
    try {
      await restoreSnackReply(reply.id)
      setTrashReplies((current) => current.filter((item) => item.id !== reply.id))
      setNotice('恢复成功')
      if (posts.some((post) => post.id === reply.postId)) {
        const refreshed = await fetchSnackRepliesByPost(reply.postId)
        setRepliesByPost((current) => ({
          ...current,
          [reply.postId]: refreshed,
        }))
      }
    } catch (restoreError) {
      console.warn('恢复零食回复失败', restoreError)
      setError('恢复回复失败，请稍后重试。')
    } finally {
      setRestoringReplyId(null)
    }
  }

  const handlePermanentDeletePost = async (postId: string) => {
    if (!supabase || deletingPermanentPostId) {
      return
    }
    setDeletingPermanentPostId(postId)
    setError(null)
    setNotice(null)
    try {
      const { error: repliesError } = await supabase.from('snack_replies').delete().eq('post_id', postId)
      if (repliesError) {
        throw repliesError
      }

      const { error: postError } = await supabase.from('snack_posts').delete().eq('id', postId)
      if (postError) {
        throw postError
      }

      setNotice('已彻底删除')
      await refreshTrashPosts()
    } catch (deleteError) {
      console.error(deleteError)
      setNotice('彻底删除失败')
      setError('彻底删除失败，请稍后重试。')
    } finally {
      setDeletingPermanentPostId(null)
    }
  }

  const handlePermanentDeleteReply = async (replyId: string) => {
    if (!supabase || deletingPermanentReplyId) {
      return
    }
    setDeletingPermanentReplyId(replyId)
    setError(null)
    setNotice(null)
    try {
      const { error } = await supabase.from('snack_replies').delete().eq('id', replyId)
      if (error) {
        throw error
      }

      setNotice('已彻底删除')
      await refreshTrashPosts()
    } catch (deleteError) {
      console.error(deleteError)
      setNotice('彻底删除失败')
      setError('彻底删除失败，请稍后重试。')
    } finally {
      setDeletingPermanentReplyId(null)
    }
  }

  const handlePermanentDeletePostClick = (e: MouseEvent<HTMLButtonElement>, postId: string) => {
    e.preventDefault()
    e.stopPropagation()
    console.log('[recycle] permanent delete clicked', { module: 'snack', kind: 'post', id: postId })
    const ok = window.confirm('确定彻底删除？此操作不可恢复。')
    if (!ok) {
      return
    }
    void handlePermanentDeletePost(postId)
  }

  const handlePermanentDeleteReplyClick = (e: MouseEvent<HTMLButtonElement>, replyId: string) => {
    e.preventDefault()
    e.stopPropagation()
    console.log('[recycle] permanent delete clicked', { module: 'snack', kind: 'reply', id: replyId })
    const ok = window.confirm('确定彻底删除？此操作不可恢复。')
    if (!ok) {
      return
    }
    void handlePermanentDeleteReply(replyId)
  }

  const toggleExpanded = (postId: string) => {
    setExpandedPostIds((current) => ({
      ...current,
      [postId]: !current[postId],
    }))
  }

  const expandAndFocusReply = (postId: string) => {
    setExpandedPostIds((current) => ({ ...current, [postId]: true }))
    setTimeout(() => {
      replyInputRefs.current[postId]?.focus()
    }, 0)
  }

  const handleReplyDraftChange = (postId: string, value: string) => {
    setReplyDrafts((current) => ({
      ...current,
      [postId]: value,
    }))
  }

  const handleSubmitReply = async (postId: string) => {
    const content = (replyDrafts[postId] ?? '').trim()
    if (!user || submittingReplyPostId || content.length === 0) {
      return
    }
    const pendingId = createPendingReplyId(postId)
    const pendingReply: SnackReply = {
      id: pendingId,
      postId,
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
      userId: user.id,
      isDeleted: false,
      meta: {},
    }

    setSubmittingReplyPostId(postId)
    setError(null)
    setRepliesByPost((current) => ({
      ...current,
      [postId]: [...(current[postId] ?? []), pendingReply],
    }))
    setReplyDrafts((current) => ({ ...current, [postId]: '' }))

    try {
      const reply = await createSnackReply(postId, 'user', content, {})
      setRepliesByPost((current) => ({
        ...current,
        [postId]: (current[postId] ?? []).map((item) => (item.id === pendingId ? reply : item)),
      }))
    } catch (submitError) {
      console.warn('提交追问失败', submitError)
      setRepliesByPost((current) => ({
        ...current,
        [postId]: (current[postId] ?? []).filter((item) => item.id !== pendingId),
      }))
      setError('发送失败，请稍后重试。')
    } finally {
      setSubmittingReplyPostId(null)
    }
  }


  const buildRequestBody = (
    messagesPayload: PracticeMessage[],
    tools?: McpToolDefinition[],
  ) => {
    const workflowLayers = resolveWorkflowInstructionLayers(
      workflowInstructionConfig,
      'surface:language-practice',
    )
    const requestBody: Record<string, unknown> = {
      model: snackAiConfig.model,
      modelId: snackAiConfig.model,
      module: 'language-practice',
      messages: [
        ...workflowLayers.prefixMessages,
        ...workflowLayers.exampleMessages,
        ...messagesPayload,
      ],
      temperature: snackAiConfig.temperature,
      top_p: snackAiConfig.topP,
      max_tokens: snackAiConfig.maxTokens,
      reasoning: practiceReasoning,
      stream: false,
      ...(workflowLayers.tailReminder.trim()
        ? { workflowTailReminder: workflowLayers.tailReminder }
        : {}),
      ...(workflowLayers.assistantPrefill?.trim()
        ? { workflowAssistantPrefill: workflowLayers.assistantPrefill }
        : {}),
    }
    if (tools?.length) {
      requestBody.tools = tools
      requestBody.tool_choice = 'auto'
    }
    return requestBody
  }

  const requestPracticeModel = async (
    messagesPayload: PracticeMessage[],
    auth: McpAuth,
    tools?: McpToolDefinition[],
  ): Promise<PracticeModelResult> => {
    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/openrouter-chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        apikey: auth.anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildRequestBody(messagesPayload, tools)),
    })
    if (!response.ok) throw new Error(await response.text())

    const providerHeader = response.headers.get('x-veyr-provider')
    const protocolHeader = response.headers.get('x-veyr-provider-protocol')
    const modelHeader = response.headers.get('x-veyr-model')
    let actualProvider = 'unknown'
    let actualProtocol: string | undefined
    let headerModel: string | undefined
    if (providerHeader) {
      try { actualProvider = decodeURIComponent(providerHeader) } catch { actualProvider = providerHeader }
    }
    if (protocolHeader) actualProtocol = protocolHeader
    if (modelHeader) {
      try { headerModel = decodeURIComponent(modelHeader) } catch { headerModel = modelHeader }
    }

    const payload = (await response.json()) as Record<string, unknown>
    logLlmUsage(
      {
        module: 'language-practice',
        conversationId: null,
        model: headerModel ?? (typeof payload.model === 'string' ? payload.model : snackAiConfig.model),
      },
      extractLlmUsage(payload),
    )
    const choice = (payload.choices as unknown[] | undefined)?.[0] as Record<string, unknown> | undefined
    const message = ((choice?.message as Record<string, unknown>) ?? choice ?? {}) as Record<string, unknown>
    const content = typeof message.content === 'string'
      ? message.content
      : typeof choice?.text === 'string' ? choice.text : ''

    const rawToolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
    const toolCalls = rawToolCalls.flatMap((value, index) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return []
      const row = value as Record<string, unknown>
      const fn = row.function && typeof row.function === 'object' && !Array.isArray(row.function)
        ? row.function as Record<string, unknown>
        : null
      const name = typeof fn?.name === 'string' ? fn.name : ''
      if (!name) return []
      const rawArguments = fn?.arguments
      const argumentsText = typeof rawArguments === 'string'
        ? rawArguments
        : JSON.stringify(rawArguments ?? {})
      return [{
        id: typeof row.id === 'string' && row.id ? row.id : `practice-tool-${index}`,
        type: 'function' as const,
        function: { name, arguments: argumentsText },
      }]
    })

    const reasoningCandidates = [
      message.reasoning,
      message.thinking,
      message.reasoning_content,
      message.thinking_content,
      choice?.reasoning,
      choice?.thinking,
      payload.reasoning,
      payload.thinking,
    ]
    const reasoningText = reasoningCandidates
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .join('')

    return {
      content,
      reasoningText: reasoningText || undefined,
      model: headerModel ?? (typeof payload.model === 'string' ? payload.model : snackAiConfig.model),
      provider: actualProvider,
      protocol: actualProtocol,
      toolCalls,
    }
  }

  const requestOpenRouter = async (messagesPayload: PracticeMessage[]): Promise<PracticeModelResult> => {
    if (!supabase) throw new Error('Supabase 客户端未配置')
    const { data } = await supabase.auth.getSession()
    const accessToken = data.session?.access_token
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
    if (!accessToken || !anonKey) throw new Error('登录状态异常或环境变量未配置')
    const auth: McpAuth = { accessToken, anonKey }

    if (!searchEnabled) {
      const result = await requestPracticeModel(messagesPayload, auth)
      return { ...result, content: result.content || '（空回复）' }
    }

    // Internal step 1 of the same user turn: choose one source, then continue immediately.
    let routed = await requestPracticeModel(messagesPayload, auth, [createSearchRouterTool()])
    let routerCall = routed.toolCalls.find((call) => call.function.name === SEARCH_ROUTER_TOOL_NAME)
    if (!routerCall) {
      routed = await requestPracticeModel([
        ...messagesPayload,
        {
          role: 'system',
          content: 'Search is enabled for this user turn. Call search_router now; do not answer the practice request before selecting a source.',
        },
      ], auth, [createSearchRouterTool()])
      routerCall = routed.toolCalls.find((call) => call.function.name === SEARCH_ROUTER_TOOL_NAME)
    }
    if (!routerCall) throw new Error('本轮已经开启查证，但模型没有执行 search_router。')

    const route = parseSearchRouterArguments(routerCall.function.arguments)
    const routedMessages: PracticeMessage[] = [
      ...messagesPayload,
      {
        role: 'assistant',
        content: routed.content,
        tool_calls: [routerCall],
      },
      {
        role: 'tool',
        tool_call_id: routerCall.id,
        content: route.source
          ? `已选择检索来源：${route.source}${route.reason ? `；${route.reason}` : ''}`
          : '没有选择到有效检索来源，请直接根据已有信息回答，并说明未查证。',
      },
    ]
    if (!route.source) {
      throw new Error('本轮已经开启查证，但 search_router 没有返回有效来源。')
    }

    const allTools = await listMcpTools(auth)
    const sourceTools = selectSearchSourceTools(allTools, route.source)
    if (sourceTools.length === 0) {
      throw new Error(`本轮已经选择 ${route.source} 查证，但对应的真实检索工具当前不可用。`)
    }

    // Internal step 2 of the same user turn: a real source tool must run before prose can finalize.
    const allowedNames = new Set(sourceTools.map((tool) => tool.function.name))
    let searched = await requestPracticeModel(routedMessages, auth, sourceTools)
    let actualCalls = searched.toolCalls
      .filter((call) => allowedNames.has(call.function.name))
      .slice(0, 2)
    if (actualCalls.length === 0) {
      searched = await requestPracticeModel([
        ...routedMessages,
        {
          role: 'system',
          content: `The source has already been selected. Call one real retrieval tool now: ${[...allowedNames].join(', ')}. Do not answer the user before a real tool returns evidence.`,
        },
      ], auth, sourceTools)
      actualCalls = searched.toolCalls
        .filter((call) => allowedNames.has(call.function.name))
        .slice(0, 2)
    }
    if (actualCalls.length === 0) {
      throw new Error('检索来源已经选定，但模型没有执行真实检索工具；已阻止把路由结果当成查证完成。')
    }

    const searchedMessages: PracticeMessage[] = [
      ...routedMessages,
      {
        role: 'assistant',
        content: searched.content,
        tool_calls: actualCalls,
      },
    ]
    const results = await Promise.all(actualCalls.map(async (call) => ({
      call,
      result: await callMcpTool(auth, call.function.name, call.function.arguments),
    })))
    if (!results.some(({ result }) => result.ok)) {
      throw new Error('真实检索工具已经执行，但没有一个成功返回证据；本轮不会把失败结果冒充查证完成。')
    }
    for (const { call, result } of results) {
      searchedMessages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: result.text,
      })
    }
    searchedMessages.push({
      role: 'system',
      content: '检索阶段结束。现在根据工具结果完成语言练习回应；不要继续调用工具。',
    })

    const finalResult = await requestPracticeModel(searchedMessages, auth)
    return { ...finalResult, content: finalResult.content || '（空回复）' }
  }

  const handleGenerateReply = async (post: SnackPost, finalReflection = false) => {
    if (!user || !supabase || generatingPostId) return

    setExpandedPostIds((current) => ({ ...current, [post.id]: true }))
    setGeneratingPostId(post.id)
    setError(null)
    const pendingAssistantId = createPendingReplyId(post.id)
    const pendingAssistantReply: SnackReply = {
      id: pendingAssistantId,
      postId: post.id,
      role: 'assistant',
      content: '生成中…',
      createdAt: new Date().toISOString(),
      userId: user.id,
      isDeleted: false,
      meta: {
        model: snackAiConfig.model,
      },
    }
    setRepliesByPost((current) => ({
      ...current,
      [post.id]: [...(current[post.id] ?? []), pendingAssistantReply],
    }))

    try {
      const continuity = await loadMiniVeyrContinuity(user.id)
      const decoderPrompt = buildInputDecoderPrompt(decoderConfig, post.content)
      const selectedNpc = practiceCompanion.startsWith('rp:')
        ? practiceNpcCards.find((card) => card.id === practiceCompanion.slice(3))
        : undefined
      const selectedWiki = practiceCompanion.startsWith('wiki:')
        ? practiceWikiPeople.find((entry) => entry.id === practiceCompanion.slice(5))
        : undefined
      const companionLabel = practiceCompanion === 'veyr'
        ? 'Veyr'
        : selectedNpc?.displayName ?? selectedWiki?.title ?? '无'
      const companionPrompt = practiceCompanion === 'veyr'
        ? continuity.identity
        : selectedNpc?.systemPrompt
          ?? (selectedWiki ? buildWikiCompanionPrompt(selectedWiki, 'language') : '')
      const practicePrompt = buildLanguagePracticePrompt({
        mode: post.exerciseMode,
        assistType: post.assistType,
        miniVeyrIdentity: continuity.identity,
        userBackground: continuity.userBackground,
        decoderPrompt,
        wordCount,
        companionLabel,
        companionPrompt,
        finalReflection,
      })
      const existingReplies = (repliesByPost[post.id] ?? []).filter(
        (reply) => reply.content && reply.content !== '生成中…',
      )
      const messagesPayload: PracticeMessage[] = [
        { role: 'system', content: practicePrompt },
      ]
      for (const reply of existingReplies.slice(-4)) {
        messagesPayload.push({
          role: reply.role,
          content: reply.content,
        })
      }
      messagesPayload.push({
        role: 'user',
        content: [
          `练习模式：${LANGUAGE_PRACTICE_MODES.find((item) => item.value === post.exerciseMode)?.label ?? post.exerciseMode}`,
          `这轮怎么帮：${LANGUAGE_PRACTICE_ASSISTS.find((item) => item.value === post.assistType)?.label ?? post.assistType}`,
          `本轮词数：${wordCount}`,
          `陪练角色：${companionLabel}`,
          finalReflection ? '本轮动作：最后感想' : '本轮动作：继续练习',
          `练习内容：${post.content}`,
        ].join('\n'),
      })

      const result = await requestOpenRouter(messagesPayload)

      setRepliesByPost((current) => ({
        ...current,
        [post.id]: (current[post.id] ?? []).map((item) =>
          item.id === pendingAssistantId ? { ...item, content: result.content } : item,
        ),
      }))

      await createSnackReply(post.id, 'assistant', result.content, {
        provider: result.provider,
        protocol: result.protocol,
        model: result.model,
        reasoning_text: result.reasoningText,
        companion: companionLabel === '无' ? 'Veyr' : companionLabel,
      })
      const latestReplies = await fetchSnackRepliesByPost(post.id)
      setRepliesByPost((current) => ({
        ...current,
        [post.id]: latestReplies,
      }))
    } catch (generateError) {
      console.warn('生成语言练习回复失败', generateError)
      setRepliesByPost((current) => ({
        ...current,
        [post.id]: (current[post.id] ?? []).filter((item) => item.id !== pendingAssistantId),
      }))
      setError('生成失败，请稍后重试。')
    } finally {
      setGeneratingPostId(null)
    }
  }

  if (!user) {
    return null
  }

  return (
    <div className={`snacks-page app-shell__content ${entryMode === 'game' ? 'game-feature-page' : ''}`}>
      <header className="snacks-header">
        {entryMode === 'phone' ? (
          <button type="button" className="ghost" onClick={() => navigate('/')}>
            返回聊天
          </button>
        ) : (
          <span className="snacks-header-spacer" aria-hidden="true" />
        )}
        <h1 className="ui-title">{showTrash ? '练习回收站' : '语言练习'}</h1>
        <button
          type="button"
          className="ghost compact-action"
          onClick={() => {
            setShowTrash((current) => !current)
            setNotice(null)
          }}
        >
          {showTrash ? '返回列表' : '回收站'}
        </button>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="tips">{notice}</p> : null}

      {showTrash ? (
        <main className="snacks-feed">
          {trashLoading ? <p className="tips">回收站加载中…</p> : null}
          {!trashLoading && trashPosts.length === 0 && trashReplies.length === 0 ? <p className="tips">回收站是空的。</p> : null}
          {trashPosts.map((post) => (
            <article key={post.id} className="post-card">
              <p className="post-content">{post.content}</p>
              <div className="post-footer">
                <span>{formatChineseTime(post.updatedAt || post.createdAt)}</span>
                <div className="post-actions">
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => void handleRestore(post.id)}
                    disabled={restoringPostId === post.id}
                  >
                    {restoringPostId === post.id ? '恢复中…' : '恢复'}
                  </button>
                  <button
                    type="button"
                    className="ghost danger"
                    onClick={(e) => handlePermanentDeletePostClick(e, post.id)}
                    disabled={deletingPermanentPostId === post.id}
                  >
                    {deletingPermanentPostId === post.id ? '删除中…' : '彻底删除'}
                  </button>
                </div>
              </div>
            </article>
          ))}
          {trashReplies.map((reply) => (
            <article key={reply.id} className="post-card">
              <div className="post-header">
                <span className="feed-badge">已删除练习回复</span>
              </div>
              <p className="post-content">{reply.content}</p>
              <div className="post-footer">
                <span>{formatChineseTime(reply.createdAt)}</span>
                <div className="post-actions">
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => void handleRestoreReply(reply)}
                    disabled={restoringReplyId === reply.id}
                  >
                    {restoringReplyId === reply.id ? '恢复中…' : '恢复'}
                  </button>
                  <button
                    type="button"
                    className="ghost danger"
                    onClick={(e) => handlePermanentDeleteReplyClick(e, reply.id)}
                    disabled={deletingPermanentReplyId === reply.id}
                  >
                    {deletingPermanentReplyId === reply.id ? '删除中…' : '彻底删除'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </main>
      ) : (
        <>
          <section className="language-practice-intro" aria-label="语言练习说明">
            <div>
              <h2>语言练习</h2>
              <p>碎句、找词、词→句和自由写都可以直接放进来。先回应你真正写了什么，再一起把表达长出来。</p>
            </div>
            <span>3–5 词 · 可换陪练</span>
          </section>

          <WorkflowSurfaceControl
            userId={user.id}
            config={workflowInstructionConfig}
            surfaceKeys={['surface:language-practice']}
            label="语言练习工作流"
          />

          <section className="language-practice-controls">
            <div className="practice-control-group">
              <span className="practice-control-label">练习模式</span>
              <div className="practice-chip-row">
                {LANGUAGE_PRACTICE_MODES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={exerciseMode === item.value ? 'practice-chip selected' : 'practice-chip'}
                    aria-pressed={exerciseMode === item.value}
                    onClick={() => setExerciseMode(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="tips">
                {LANGUAGE_PRACTICE_MODES.find((item) => item.value === exerciseMode)?.hint}
              </p>
            </div>

            {(exerciseMode === 'random_word' || exerciseMode === 'theme_word') ? (
              <div className="practice-control-group">
                <span className="practice-control-label">每轮词数</span>
                <div className="practice-chip-row">
                  {PRACTICE_WORD_COUNTS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      className={wordCount === count ? 'practice-chip selected' : 'practice-chip'}
                      aria-pressed={wordCount === count}
                      onClick={() => setWordCount(count)}
                    >
                      {count} 个
                    </button>
                  ))}
                </div>
                <p className="tips">词性可以混合，任选其中一部分写即可，不要求全部用上。</p>
              </div>
            ) : null}

            <div className="practice-control-group">
              <label className="practice-control-label" htmlFor="practice-companion">陪练角色</label>
              <select
                id="practice-companion"
                className="practice-role-select"
                value={practiceCompanion}
                onChange={(event) => setPracticeCompanion(event.target.value as PracticeCompanion)}
              >
                <option value="none">无 · 纯语言辅助</option>
                <option value="veyr">Veyr</option>
                {practiceNpcCards.map((card) => (
                  <option key={`rp:${card.id}`} value={`rp:${card.id}`}>RP · {card.displayName}</option>
                ))}
                {practiceWikiPeople.map((entry) => (
                  <option key={`wiki:${entry.id}`} value={`wiki:${entry.id}`}>Wiki · {entry.title}</option>
                ))}
              </select>
              <p className="tips">陪练只负责回应、给一点角色化感想，不会把练习强行变成 RP。</p>
            </div>

            <div className="practice-control-group">
              <span className="practice-control-label">这轮怎么帮（可不指定）</span>
              <div className="practice-chip-row">
                {LANGUAGE_PRACTICE_ASSISTS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={assistType === item.value ? 'practice-chip selected' : 'practice-chip'}
                    aria-pressed={assistType === item.value}
                    onClick={() => setAssistType(item.value)}
                    title={item.hint}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="tips">
                {LANGUAGE_PRACTICE_ASSISTS.find((item) => item.value === assistType)?.hint}
              </p>
              <p className="tips">这是整轮的帮助方式，不是给你的表达判型；局部需求仍可用 Decoder 里的自定义 marker。</p>
            </div>

            <div className="practice-switch-row">
              <button
                type="button"
                role="switch"
                aria-checked={searchEnabled}
                className={searchEnabled ? 'practice-switch enabled' : 'practice-switch'}
                onClick={() => setSearchEnabled((current) => !current)}
              >
                搜索 {searchEnabled ? '开' : '关'}
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={practiceReasoning}
                className={practiceReasoning ? 'practice-switch enabled' : 'practice-switch'}
                onClick={() => setPracticeReasoning((current) => !current)}
              >
                思考 {practiceReasoning ? '开' : '关'}
              </button>
              <button
                type="button"
                className="practice-switch"
                aria-expanded={showDecoderLearning}
                onClick={() => setShowDecoderLearning((current) => !current)}
              >
                Decoder {showDecoderLearning ? '收起' : '学习'}
              </button>
            </div>
            <p className="tips">搜索只在这里手动打开时才会调用；思考开关属于语言练习自己，不继承任何 Chat 线程。</p>

            {showDecoderLearning ? (
              <div className="decoder-learning">
                <div className="decoder-learning-grid">
                  <label>
                    <span>原始输入</span>
                    <input
                      value={decoderRaw}
                      onChange={(event) => setDecoderRaw(event.target.value)}
                      placeholder="例如：wo si sh"
                    />
                  </label>
                  <label>
                    <span>你确认的意思</span>
                    <input
                      value={decoderMeaning}
                      onChange={(event) => setDecoderMeaning(event.target.value)}
                      placeholder="例如：我是谁"
                    />
                  </label>
                  <label>
                    <span>原因（可选）</span>
                    <input
                      value={decoderCause}
                      onChange={(event) => setDecoderCause(event.target.value)}
                      placeholder="例如：拼音未上屏 + 尾音残缺"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void handleAddDecoderCandidate()}
                  disabled={!decoderRaw.trim() || !decoderMeaning.trim()}
                >
                  加入候选
                </button>
                <p className="tips">一次解释只进入候选；Keep 后才进入 confirmed。当前 confirmed {decoderConfig.confirmed_patterns.length} 条。</p>
                {decoderConfig.candidate_patterns.length > 0 ? (
                  <div className="decoder-candidate-list">
                    {decoderConfig.candidate_patterns.slice(0, 8).map((item) => (
                      <div key={`${item.raw}::${item.meaning}`} className="decoder-candidate-row">
                        <span>“{item.raw}” → “{item.meaning}”{item.cause ? ` · ${item.cause}` : ''}</span>
                        <div className="post-actions">
                          <button
                            type="button"
                            className="ghost"
                            onClick={() => void handleKeepDecoderCandidate(item.raw, item.meaning)}
                          >
                            Keep
                          </button>
                          <button
                            type="button"
                            className="ghost danger"
                            onClick={() => void handleRejectDecoderPattern(item.raw)}
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="decoder-learning-grid">
                  <label>
                    <span>inline marker</span>
                    <input
                      value={decoderMarker}
                      onChange={(event) => setDecoderMarker(event.target.value)}
                      placeholder="例如：🔎 或你自己的符号"
                    />
                  </label>
                  <label>
                    <span>这个 marker 的含义</span>
                    <input
                      value={decoderMarkerMeaning}
                      onChange={(event) => setDecoderMarkerMeaning(event.target.value)}
                      placeholder="例如：这里帮我找词，给至少三个真正不同的方向"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void handleAddDecoderMarker()}
                  disabled={!decoderMarker.trim() || !decoderMarkerMeaning.trim()}
                >
                  保存 marker
                </button>
                <p className="tips">marker 由咪咪自己定义；同一个 marker 在一段文字里出现多次时分别处理。没有定义过的 emoji 保持普通原文含义。</p>
                {decoderConfig.markers.length > 0 ? (
                  <div className="decoder-candidate-list">
                    {decoderConfig.markers.map((item) => (
                      <div key={item.marker} className="decoder-candidate-row">
                        <span>{item.marker} → {item.meaning}</span>
                        <button
                          type="button"
                          className="ghost danger"
                          onClick={() => void handleDeleteDecoderMarker(item.marker)}
                        >
                          删除
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="snacks-composer">
            {decoderConfig.markers.length > 0 ? (
              <div className="practice-chip-row" aria-label="快速插入 marker">
                {decoderConfig.markers.slice(0, 8).map((item) => (
                  <button
                    key={`quick-marker-${item.marker}`}
                    type="button"
                    className="practice-chip"
                    title={item.meaning}
                    onClick={() => setDraft((current) =>
                      `${current}${current && !/\s$/u.test(current) ? ' ' : ''}${item.marker}`
                    )}
                  >
                    {item.marker}
                  </button>
                ))}
              </div>
            ) : null}
            <textarea
              rows={3}
              placeholder={
                exerciseMode === 'random_word'
                  ? '可以留空，让 Veyr 给一个随机词；也可以先写你想从哪里开始。'
                  : exerciseMode === 'word_finding'
                    ? '描述你想找的那个词：意思、语感、节奏、场景，都可以碎碎地写。'
                    : '把想说的句子、词、片段或想法放这里。'
              }
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={maxLength + 10}
            />
            <div className="composer-footer">
              <span className={draftTooLong ? 'danger' : ''}>{draftHint}</span>
              <div className="post-actions">
                <button
                  type="button"
                  className="primary"
                  onClick={handlePublish}
                  disabled={publishDisabled}
                >
                  {publishing ? '保存中…' : '保存练习'}
                </button>
              </div>
            </div>
            {exerciseMode === 'random_word' && !trimmed ? <p className="tips">随机词模式可以直接保存，不需要先输入。</p> : null}
            {draftTooLong ? <p className="error">内容不能超过 1000 字。</p> : null}
          </section>

          <main className="snacks-feed">
            {loading ? <p className="tips">加载中…</p> : null}
            {!loading && posts.length === 0 ? <p className="tips">还没有练习。可以从自由写开始，也可以让 Veyr 给一个随机词。</p> : null}
            {posts.map((post) => {
              const replies = repliesByPost[post.id] ?? []
              const isExpanded = expandedPostIds[post.id] ?? false
              const isGenerating = generatingPostId === post.id
              const latestReply = replies.at(-1)
              const replyDraft = replyDrafts[post.id] ?? ''
              const modeLabel = LANGUAGE_PRACTICE_MODES.find((item) => item.value === post.exerciseMode)?.label ?? '自由写'
              const assistLabel = LANGUAGE_PRACTICE_ASSISTS.find((item) => item.value === post.assistType)?.label
                ?? (post.assistType === 'sentence' ? '旧版·句式'
                  : post.assistType === 'word' ? '旧版·找词'
                    : post.assistType === 'knowledge' ? '旧版·知识'
                      : post.assistType === 'tone' ? '旧版·语感'
                        : post.assistType === 'imagery' ? '旧版·意象'
                          : post.assistType === 'usage' ? '旧版·用法'
                            : post.assistType)
              return (
                <article key={post.id} className="post-card">
                  <div className="post-header">
                    <span className="feed-badge">{modeLabel}{post.assistType !== 'auto' ? ` · ${assistLabel}` : ''}</span>
                  </div>
                  <p className="post-content">{post.content}</p>
                  <div className="post-footer">
                    <span>{formatChineseTime(post.createdAt)}</span>
                    <div className="post-actions">
                      <button type="button" className="ghost danger" onClick={() => setPendingDelete(post)}>
                        删除
                      </button>
                    </div>
                  </div>

                  <div className="reply-collapsed-row">
                    <button
                      type="button"
                      className="reply-toggle"
                      onClick={() => toggleExpanded(post.id)}
                      aria-expanded={isExpanded}
                    >
                      <span className="reply-toggle-main">回复（{replies.length}）</span>
                      <span className="reply-preview">{getReplyPreview(latestReply)}</span>
                      <span className="reply-chevron">{isExpanded ? '▾' : '▸'}</span>
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => void handleGenerateReply(post)}
                      disabled={generatingPostId !== null}
                      title="按当前陪练设置回应这条练习"
                    >
                      继续练习
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => void handleGenerateReply(post, true)}
                      disabled={generatingPostId !== null}
                      title="让当前陪练只给这一轮的最后感想"
                    >
                      最后感想
                    </button>
                    <button type="button" className="ghost" onClick={() => expandAndFocusReply(post.id)}>
                      回复
                    </button>
                  </div>

                  {isExpanded ? (
                    <div className="reply-list">
                      {replies.map((reply) => (
                        <div key={reply.id} className={`reply-bubble ${reply.role === 'assistant' ? 'assistant' : 'user'}`}>
                          <div className="reply-content-wrap">
                            <div className="reply-role">
                              {reply.role === 'assistant' ? (
                                <>
                                  <span>{reply.meta?.companion || 'Veyr'}</span>
                                  <span className="reply-model-badge">{reply.meta?.model || '未知模型'}</span>
                                </>
                              ) : (
                                <span>你</span>
                              )}
                            </div>
                            {reply.role === 'assistant' ? (
                              <div className="assistant-markdown">
                                <MarkdownRenderer content={reply.content} />
                              </div>
                            ) : (
                              <p>{reply.content}</p>
                            )}
                            <span className="reply-time">{formatChineseTime(reply.createdAt)}</span>
                          </div>
                          <button type="button" className="ghost danger" onClick={() => setPendingDeleteReply(reply)}>
                            删除
                          </button>
                        </div>
                      ))}
                      {isGenerating ? <div className="reply-bubble pending">生成中…</div> : null}

                      <div className="reply-composer">
                        <textarea
                          ref={(node) => {
                            replyInputRefs.current[post.id] = node
                          }}
                          rows={2}
                          placeholder="继续写、补充、纠正，或者直接说哪里不对…"
                          value={replyDraft}
                          onChange={(event) => handleReplyDraftChange(post.id, event.target.value)}
                        />
                        <button
                          type="button"
                          className="primary"
                          onClick={() => void handleSubmitReply(post.id)}
                          disabled={submittingReplyPostId === post.id || replyDraft.trim().length === 0}
                        >
                          {submittingReplyPostId === post.id ? '发送中…' : '发送'}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </article>
              )
            })}
          </main>

          <ConfirmDialog
            open={pendingDelete !== null}
            title="确定删除这条练习吗？"
            confirmLabel="删除"
            cancelLabel="取消"
            onCancel={() => setPendingDelete(null)}
            onConfirm={handleDelete}
          />
          <ConfirmDialog
            open={pendingDeleteReply !== null}
            title="确定删除这条回复吗？"
            confirmLabel="删除"
            cancelLabel="取消"
            onCancel={() => setPendingDeleteReply(null)}
            onConfirm={handleDeleteReply}
          />
        </>
      )}
    </div>
  )
}

export default SnacksPage
