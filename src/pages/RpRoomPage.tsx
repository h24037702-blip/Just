import { useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate, useParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import ConfirmDialog from '../components/ConfirmDialog'
import MarkdownRenderer from '../components/MarkdownRenderer'
import ReasoningPanel from '../components/ReasoningPanel'
import FileArtifactDialog from '../components/FileArtifactDialog'
import ReplyQuoteStack from '../components/ReplyQuoteStack'
import { useEnabledModels } from '../hooks/useEnabledModels'
import { stripSpeakerPrefix } from '../utils/rpMessage'
import { extractLlmUsage, logLlmUsage } from '../utils/llmUsage'
import { listSkillTemplates, publishSkillTemplate, type SkillTemplate } from '../storage/skills'
import { readSkillImportFile } from '../lib/skillImport'
import { getRpSiblingState, selectRpBranchPath } from '../lib/rpBranching'
import { appendReplyQuote, buildReplyQuotePrompt, normalizeReplyQuotes } from '../lib/messageReplyQuotes'
import { callMcpTool, listMcpTools, type McpToolDefinition } from '../lib/mcpTools'
import { resolveWorkflowInstructionLayers, type WorkflowInstructionConfig } from '../lib/workflowInstructions'
import { supabase } from '../supabase/client'
import { fetchRpSummaryStatus, restoreRpSummary, saveRpSummaryText, summarizeRpNow } from '../storage/rpContinuity'
import { listLibraryFileStatuses, type LibraryFileStatus } from '../storage/libraryFiles'
import {
  createRpMessage,
  createRpNpcCard,
  deleteRpMessage,
  deleteRpNpcCard,
  fetchRpMessages,
  fetchRpNpcCards,
  fetchRemoteMessagesByIds,
  fetchRpSessionById,
  switchRpMessageSibling,
  updateRpNpcCard,
  updateRpSessionDashboard,
} from '../storage/supabaseSync'
import type { ChatMessage, MessageReplyQuote, ReasoningEffort, RpMessage, RpNpcCard, RpSession } from '../types'
import './ChatPage.css'
import './RpRoomPage.css'

type RpRoomPageProps = {
  user: User | null
  mode?: 'chat' | 'dashboard'
  rpReasoningEnabled: boolean
  rpReasoningEffort: ReasoningEffort
  onDisableRpReasoning: () => Promise<void>
  workflowInstructionConfig: WorkflowInstructionConfig
}

type NpcFormState = {
  displayName: string
  systemPrompt: string
  model: string
  temperature: string
  topP: string
  apiBaseUrl: string
  enabled: boolean
}

const NPC_MAX_ENABLED = 3
const RP_PINNED_LIBRARY_MAX = 6
const RP_PINNED_LIBRARY_PREVIEW_CHUNKS = 2
const RP_PINNED_LIBRARY_PREVIEW_CHARS = 3500
const RP_LIBRARY_TOOL_NAMES = new Set(['library_read', 'library_search', 'library_neighbors'])
const RP_ROOM_KEEP_RECENT_MESSAGES_DEFAULT = 10
const RP_ROOM_KEEP_RECENT_MESSAGES_MIN = 1
const RP_ROOM_KEEP_RECENT_MESSAGES_MAX = 200
const RP_ROOM_CONTEXT_TOKEN_LIMIT_DEFAULT = 32000
const RP_ROOM_CONTEXT_TOKEN_LIMIT_MIN = 8000
const RP_ROOM_CONTEXT_TOKEN_LIMIT_MAX = 128000
const MESSAGE_ACTIONS_MENU_WIDTH = 140
const MESSAGE_ACTIONS_MENU_HEIGHT = 308
const RP_HISTORY_REVEAL_STEP = 40
const POPOVER_GAP = 6
const VIEWPORT_MARGIN = 8

const createEmptyNpcForm = (): NpcFormState => ({
  displayName: '',
  systemPrompt: '',
  model: '',
  temperature: '',
  topP: '',
  apiBaseUrl: '',
  enabled: false,
})

const readRoomKeepRecentMessages = (value: unknown) => {
  const numericValue = Number(value)
  if (Number.isNaN(numericValue)) {
    return RP_ROOM_KEEP_RECENT_MESSAGES_DEFAULT
  }
  const normalized = Math.floor(numericValue)
  return Math.min(Math.max(normalized, RP_ROOM_KEEP_RECENT_MESSAGES_MIN), RP_ROOM_KEEP_RECENT_MESSAGES_MAX)
}


const formatTime = (timestamp: string) =>
  new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })

const readRoomContextTokenLimit = (value: unknown) => {
  const numericValue = Number(value)
  if (Number.isNaN(numericValue)) {
    return RP_ROOM_CONTEXT_TOKEN_LIMIT_DEFAULT
  }
  const normalized = Math.floor(numericValue)
  return Math.min(Math.max(normalized, RP_ROOM_CONTEXT_TOKEN_LIMIT_MIN), RP_ROOM_CONTEXT_TOKEN_LIMIT_MAX)
}

const RpRoomPage = ({ user, mode = 'chat', rpReasoningEnabled, rpReasoningEffort, onDisableRpReasoning, workflowInstructionConfig }: RpRoomPageProps) => {
  const { sessionId } = useParams()
  const navigate = useNavigate()
  const [room, setRoom] = useState<RpSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [messages, setMessages] = useState<RpMessage[]>([])
  const [allMessages, setAllMessages] = useState<RpMessage[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [branchEditingMessage, setBranchEditingMessage] = useState<RpMessage | null>(null)
  const [branchEditText, setBranchEditText] = useState('')
  const [draft, setDraft] = useState('')
  const [replyQuotes, setReplyQuotes] = useState<MessageReplyQuote[]>([])
  const [sending, setSending] = useState(false)
  const [triggeringNpcReply, setTriggeringNpcReply] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<RpMessage | null>(null)
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null)
  const [openActionsId, setOpenActionsId] = useState<string | null>(null)
  const [fileArtifact, setFileArtifact] = useState<{ name: string; content: string } | null>(null)
  const [actionsMenuPosition, setActionsMenuPosition] = useState<{ top: number; left: number } | null>(null)
  const [playerDisplayNameInput, setPlayerDisplayNameInput] = useState('玩家')
  const [playerAvatarUrlInput, setPlayerAvatarUrlInput] = useState('')
  const [worldbookTextInput, setWorldbookTextInput] = useState('')
  const [keepRecentMessagesInput, setKeepRecentMessagesInput] = useState(String(RP_ROOM_KEEP_RECENT_MESSAGES_DEFAULT))
  const [contextTokenLimitInput, setContextTokenLimitInput] = useState(String(RP_ROOM_CONTEXT_TOKEN_LIMIT_DEFAULT))
  const [rpSummaryText, setRpSummaryText] = useState('')
  const [rpSummaryPromptInput, setRpSummaryPromptInput] = useState('')
  const [rpCanonStateInput, setRpCanonStateInput] = useState('')
  const [rpSummaryPaused, setRpSummaryPaused] = useState(false)
  const [rpSummaryLoading, setRpSummaryLoading] = useState(false)
  const [rpSummarySaving, setRpSummarySaving] = useState(false)
  const [rpSummaryNote, setRpSummaryNote] = useState<string | null>(null)
  const [rpSummaryPreviousAvailable, setRpSummaryPreviousAvailable] = useState(false)
  const [rpSummaryPreviousSavedAt, setRpSummaryPreviousSavedAt] = useState<string | null>(null)
  const [rpSummaryBoundaryMessageId, setRpSummaryBoundaryMessageId] = useState<string | null>(null)
  const [rpOldHistoryExpanded, setRpOldHistoryExpanded] = useState(false)
  const [rpOldHistoryVisibleCount, setRpOldHistoryVisibleCount] = useState(RP_HISTORY_REVEAL_STEP)
  const [savingRoomSettings, setSavingRoomSettings] = useState(false)
  const [savingWorldbook, setSavingWorldbook] = useState(false)
  const [npcCards, setNpcCards] = useState<RpNpcCard[]>([])
  const [npcLoading, setNpcLoading] = useState(false)
  const [editingNpcId, setEditingNpcId] = useState<string | null>(null)
  const [npcForm, setNpcForm] = useState<NpcFormState>(createEmptyNpcForm)
  const [npcNameError, setNpcNameError] = useState<string | null>(null)
  const [savingNpc, setSavingNpc] = useState(false)
  const [pendingDeleteNpc, setPendingDeleteNpc] = useState<RpNpcCard | null>(null)
  const [deletingNpcId, setDeletingNpcId] = useState<string | null>(null)
  const [selectedNpcId, setSelectedNpcId] = useState('')
  const [skillTemplates, setSkillTemplates] = useState<SkillTemplate[]>([])
  const [skillLoading, setSkillLoading] = useState(false)
  const [skillSaving, setSkillSaving] = useState(false)
  const [skillNotice, setSkillNotice] = useState<string | null>(null)
  const skillImportRef = useRef<HTMLInputElement | null>(null)
  const [availableTools, setAvailableTools] = useState<McpToolDefinition[]>([])
  const [toolLoading, setToolLoading] = useState(false)
  const [libraryFiles, setLibraryFiles] = useState<LibraryFileStatus[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [libraryNotice, setLibraryNotice] = useState<string | null>(null)
  const [linkedChatMessages, setLinkedChatMessages] = useState<ChatMessage[]>([])
  const [linkedChatLoading, setLinkedChatLoading] = useState(false)
  const { enabledModelIds, enabledModelOptions } = useEnabledModels(user)
  const playerName = room?.playerDisplayName?.trim() ? room.playerDisplayName.trim() : '玩家'
  const isDashboardPage = mode === 'dashboard'
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const timelineBottomRef = useRef<HTMLDivElement | null>(null)
  const actionsMenuRef = useRef<HTMLDivElement | null>(null)
  const actionTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const messagesRef = useRef<RpMessage[]>([])

  useEffect(() => {
    setReplyQuotes([])
  }, [sessionId])

  useEffect(() => {
    if (!sessionId) return
    try {
      const saved = localStorage.getItem(`veyr.rp.draft.${sessionId}`)
      if (saved) setDraft((current) => current.trim() ? current : saved)
    } catch (storageError) {
      console.warn('读取 RP 草稿缓存失败；继续使用当前内存草稿', storageError)
    }
  }, [sessionId])

  useEffect(() => {
    if (!sessionId) return
    const key = `veyr.rp.draft.${sessionId}`
    try {
      if (draft.trim()) localStorage.setItem(key, draft)
      else localStorage.removeItem(key)
    } catch (storageError) {
      console.warn('保存 RP 草稿缓存失败；当前编辑内容仍保留在页面中', storageError)
    }
  }, [draft, sessionId])

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const enabledNpcCount = useMemo(() => npcCards.filter((card) => card.enabled).length, [npcCards])
  const enabledNpcCards = useMemo(() => npcCards.filter((card) => card.enabled), [npcCards])
  const selectedNpcCard = useMemo(
    () => enabledNpcCards.find((card) => card.id === selectedNpcId) ?? null,
    [enabledNpcCards, selectedNpcId],
  )

  const selectedSkillNames = useMemo(() => {
    const value = room?.settings?.rp_skill_names
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  }, [room?.settings])

  const rpToolsEnabled = room?.settings?.rp_tools_enabled === true
  const selectedToolNames = useMemo(() => {
    const value = room?.settings?.rp_tool_names
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  }, [room?.settings])

  const pinnedLibraryFileIds = useMemo(() => {
    const value = room?.settings?.rp_library_file_ids
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string').slice(0, RP_PINNED_LIBRARY_MAX)
      : []
  }, [room?.settings])

  const pinnedLibraryFiles = useMemo(
    () => pinnedLibraryFileIds
      .map((id) => libraryFiles.find((file) => file.id === id))
      .filter((file): file is LibraryFileStatus => Boolean(file)),
    [libraryFiles, pinnedLibraryFileIds],
  )

  const linkedChatMessageIds = useMemo(() => {
    const value = room?.settings?.chat_context_message_ids
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  }, [room?.settings])

  const readReasoningText = (meta?: Record<string, unknown>) => {
    if (!meta) {
      return ''
    }
    const reasoningText = meta['reasoning_text']
    if (typeof reasoningText === 'string') {
      return reasoningText
    }
    const reasoning = meta['reasoning']
    return typeof reasoning === 'string' ? reasoning : ''
  }

  const resizeComposer = () => {
    const textarea = textareaRef.current
    if (!textarea) {
      return
    }
    textarea.style.height = 'auto'
    const nextHeight = Math.min(textarea.scrollHeight, 144)
    textarea.style.height = `${nextHeight}px`
  }

  useEffect(() => {
    const loadRoom = async () => {
      if (!user || !sessionId) {
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      try {
        const data = await fetchRpSessionById(sessionId, user.id)
        if (!data) {
          setError('房间不存在，或你无权访问该房间。')
          setRoom(null)
          return
        }
        setRoom(data)
      } catch (loadError) {
        console.warn('加载 RP 房间失败', loadError)
        setError('加载房间失败，请稍后重试。')
      } finally {
        setLoading(false)
      }
    }

    void loadRoom()
  }, [sessionId, user])

  useEffect(() => {
    if (!room) {
      return
    }
    setPlayerDisplayNameInput(room.playerDisplayName?.trim() || '玩家')
    setPlayerAvatarUrlInput(room.playerAvatarUrl ?? '')
    setWorldbookTextInput(room.worldbookText ?? '')
    setKeepRecentMessagesInput(String(readRoomKeepRecentMessages(room.rpKeepRecentMessages)))
    setContextTokenLimitInput(String(readRoomContextTokenLimit(room.rpContextTokenLimit)))
    setRpSummaryPromptInput(typeof room.settings?.rp_summary_prompt === 'string' ? room.settings.rp_summary_prompt : '')
    setRpCanonStateInput(typeof room.settings?.rp_canon_state === 'string' ? room.settings.rp_canon_state : '')
    setRpSummaryPaused(room.settings?.rp_summary_paused === true)
  }, [room])

  useEffect(() => {
    if (!room) return
    let active = true
    setRpSummaryLoading(true)
    setRpSummaryNote(null)
    void fetchRpSummaryStatus(room.id, room.currentMessageId)
      .then((status) => {
        if (!active) return
        setRpSummaryText(status.summaryText)
        setRpSummaryPaused(status.paused)
        setRpSummaryPromptInput(status.customPrompt)
        setRpCanonStateInput(status.canonState)
        setRpSummaryPreviousAvailable(status.previousAvailable)
        setRpSummaryPreviousSavedAt(status.previousSavedAt)
        setRpSummaryBoundaryMessageId(status.compressedUpToMessageId)
        setRpSummaryNote(status.note)
      })
      .catch((summaryError) => {
        if (!active) return
        console.warn('读取 RP 连续摘要失败', summaryError)
        setRpSummaryBoundaryMessageId(null)
        setRpSummaryNote(summaryError instanceof Error ? summaryError.message : '读取 RP 连续摘要失败')
      })
      .finally(() => { if (active) setRpSummaryLoading(false) })
    return () => { active = false }
  }, [room?.id, room?.currentMessageId])

  useEffect(() => {
    setRpOldHistoryExpanded(false)
    setRpOldHistoryVisibleCount(RP_HISTORY_REVEAL_STEP)
  }, [room?.id, room?.currentMessageId, rpSummaryBoundaryMessageId])

  useEffect(() => {
    const loadMessages = async () => {
      if (!user || !room) {
        setAllMessages([])
        setMessages([])
        return
      }
      setMessagesLoading(true)
      setError(null)
      try {
        const rows = await fetchRpMessages(room.id, user.id)
        setAllMessages(rows)
        setMessages(selectRpBranchPath(rows, room.currentMessageId))
      } catch (loadError) {
        console.warn('加载 RP 时间线失败', loadError)
        setError('加载时间线失败，请稍后重试。')
      } finally {
        setMessagesLoading(false)
      }
    }

    void loadMessages()
  }, [room, user])

  useEffect(() => {
    const loadNpcCards = async () => {
      if (!user || !room) {
        setNpcCards([])
        return
      }
      setNpcLoading(true)
      try {
        const rows = await fetchRpNpcCards(room.id, user.id)
        setNpcCards(rows)
      } catch (loadError) {
        console.warn('加载 NPC 角色卡失败', loadError)
        setError('加载 NPC 角色卡失败，请稍后重试。')
      } finally {
        setNpcLoading(false)
      }
    }

    void loadNpcCards()
  }, [room, user])

  useEffect(() => {
    if (!user || !room) return
    let active = true
    setSkillLoading(true)
    void listSkillTemplates()
      .then((rows) => { if (active) setSkillTemplates(rows) })
      .catch((loadError) => { console.warn('加载 RP Skills 失败', loadError) })
      .finally(() => { if (active) setSkillLoading(false) })
    return () => { active = false }
  }, [room, user])

  useEffect(() => {
    if (!user || !room || !supabase) return
    let active = true
    setToolLoading(true)
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const accessToken = data.session?.access_token
        const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
        if (!accessToken || !anonKey) return
        const rows = await listMcpTools({ accessToken, anonKey })
        if (active) setAvailableTools(rows)
      } catch (loadError) {
        console.warn('加载 RP 工具列表失败', loadError)
      } finally {
        if (active) setToolLoading(false)
      }
    })()
    return () => { active = false }
  }, [room, user])

  useEffect(() => {
    if (!user || !room) {
      setLibraryFiles([])
      return
    }
    let active = true
    setLibraryLoading(true)
    setLibraryNotice(null)
    void listLibraryFileStatuses()
      .then((rows) => {
        if (active) setLibraryFiles(rows)
      })
      .catch((loadError) => {
        if (!active) return
        console.warn('加载 RP 固定资料库失败', loadError)
        setLibraryNotice(loadError instanceof Error ? loadError.message : '加载资料库失败')
      })
      .finally(() => {
        if (active) setLibraryLoading(false)
      })
    return () => {
      active = false
    }
  }, [room, user])

  useEffect(() => {
    if (!user || linkedChatMessageIds.length === 0) {
      setLinkedChatMessages([])
      return
    }
    let active = true
    setLinkedChatLoading(true)
    void fetchRemoteMessagesByIds(user.id, linkedChatMessageIds)
      .then((rows) => { if (active) setLinkedChatMessages(rows) })
      .catch((loadError) => { console.warn('读取 RP 引用聊天消息失败', loadError) })
      .finally(() => { if (active) setLinkedChatLoading(false) })
    return () => { active = false }
  }, [linkedChatMessageIds, user])

  useEffect(() => {
    resizeComposer()
  }, [draft])

  useEffect(() => {
    timelineBottomRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, messagesLoading])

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
      left = Math.max(VIEWPORT_MARGIN, Math.min(left, viewportWidth - MESSAGE_ACTIONS_MENU_WIDTH - VIEWPORT_MARGIN))

      let top = triggerRect.bottom + POPOVER_GAP
      if (top + MESSAGE_ACTIONS_MENU_HEIGHT > viewportHeight - VIEWPORT_MARGIN) {
        top = triggerRect.top - MESSAGE_ACTIONS_MENU_HEIGHT - POPOVER_GAP
      }
      top = Math.max(VIEWPORT_MARGIN, Math.min(top, viewportHeight - MESSAGE_ACTIONS_MENU_HEIGHT - VIEWPORT_MARGIN))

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
    if (!selectedNpcId) {
      return
    }
    if (!enabledNpcCards.some((card) => card.id === selectedNpcId)) {
      setSelectedNpcId('')
    }
  }, [enabledNpcCards, selectedNpcId])

  const persistRoomSettingsPatch = async (patch: Record<string, unknown>) => {
    if (!room) return
    const nextSettings = { ...(room.settings ?? {}), ...patch }
    const updated = await updateRpSessionDashboard(room.id, {
      settings: JSON.parse(JSON.stringify(nextSettings)),
    })
    setRoom(updated)
  }

  const handleSaveRpContinuitySettings = async () => {
    if (!room || rpSummarySaving) return
    setRpSummarySaving(true)
    setRpSummaryNote(null)
    try {
      await persistRoomSettingsPatch({
        rp_summary_prompt: rpSummaryPromptInput,
        rp_canon_state: rpCanonStateInput,
        rp_summary_paused: rpSummaryPaused,
      })
      setRpSummaryNote('RP 连续性设置已保存。')
    } catch (saveError) {
      console.warn('保存 RP 连续性设置失败', saveError)
      setRpSummaryNote(saveError instanceof Error ? saveError.message : '保存 RP 连续性设置失败')
    } finally {
      setRpSummarySaving(false)
    }
  }

  const handleToggleRpSummaryPaused = async () => {
    if (!room || rpSummarySaving) return
    const next = !rpSummaryPaused
    setRpSummarySaving(true)
    setRpSummaryNote(null)
    try {
      await persistRoomSettingsPatch({ rp_summary_paused: next })
      setRpSummaryPaused(next)
      setRpSummaryNote(next
        ? '自动摘要已暂停；现有摘要保持不变，摘要边界之后的消息继续原样进入上下文。'
        : '自动摘要已恢复。')
    } catch (saveError) {
      console.warn('切换 RP 摘要暂停状态失败', saveError)
      setRpSummaryNote(saveError instanceof Error ? saveError.message : '切换摘要状态失败')
    } finally {
      setRpSummarySaving(false)
    }
  }

  const handleSaveRpSummary = async () => {
    if (!room || rpSummarySaving) return
    if (!rpSummaryText.trim()) {
      setRpSummaryNote('当前摘要为空；先手动总结一次，或写入摘要正文。')
      return
    }
    setRpSummarySaving(true)
    setRpSummaryNote(null)
    try {
      const status = await saveRpSummaryText(room.id, rpSummaryText, room.currentMessageId)
      setRpSummaryText(status.summaryText)
      setRpSummaryBoundaryMessageId(status.compressedUpToMessageId)
      setRpSummaryPreviousAvailable(status.previousAvailable)
      setRpSummaryPreviousSavedAt(status.previousSavedAt)
      setRpSummaryNote(status.note ?? 'RP 摘要已保存。')
    } catch (saveError) {
      console.warn('保存 RP 摘要失败', saveError)
      setRpSummaryNote(saveError instanceof Error ? saveError.message : '保存 RP 摘要失败')
    } finally {
      setRpSummarySaving(false)
    }
  }

  const handleSummarizeRpNow = async () => {
    if (!room || rpSummarySaving) return
    setRpSummarySaving(true)
    setRpSummaryNote('正在调用 Summarizer 更新连续摘要…')
    try {
      // Save the room-level rules first so this manual summary uses the visible
      // prompt/canon settings instead of a stale server copy.
      await persistRoomSettingsPatch({
        rp_summary_prompt: rpSummaryPromptInput,
        rp_canon_state: rpCanonStateInput,
        rp_summary_paused: rpSummaryPaused,
      })
      const status = await summarizeRpNow(room.id, room.currentMessageId)
      setRpSummaryText(status.summaryText)
      setRpSummaryBoundaryMessageId(status.compressedUpToMessageId)
      setRpSummaryPreviousAvailable(status.previousAvailable)
      setRpSummaryPreviousSavedAt(status.previousSavedAt)
      setRpSummaryNote(status.note ?? (status.updated ? 'RP 摘要已更新。' : '当前没有需要更新的摘要内容。'))
    } catch (summaryError) {
      console.warn('手动生成 RP 摘要失败', summaryError)
      setRpSummaryNote(summaryError instanceof Error ? summaryError.message : '手动生成 RP 摘要失败')
    } finally {
      setRpSummarySaving(false)
    }
  }

  const handleRestoreRpSummary = async () => {
    if (!room || rpSummarySaving || !rpSummaryPreviousAvailable) return
    setRpSummarySaving(true)
    setRpSummaryNote(null)
    try {
      const status = await restoreRpSummary(room.id, room.currentMessageId)
      setRpSummaryText(status.summaryText)
      setRpSummaryBoundaryMessageId(status.compressedUpToMessageId)
      setRpSummaryPreviousAvailable(status.previousAvailable)
      setRpSummaryPreviousSavedAt(status.previousSavedAt)
      setRpSummaryNote(status.note ?? '已恢复上一版剧情摘要。')
    } catch (restoreError) {
      console.warn('恢复 RP 摘要失败', restoreError)
      setRpSummaryNote(restoreError instanceof Error ? restoreError.message : '恢复 RP 摘要失败')
    } finally {
      setRpSummarySaving(false)
    }
  }

  const handleToggleRpSkill = async (skillName: string) => {
    if (!room || skillSaving) return
    const next = selectedSkillNames.includes(skillName)
      ? selectedSkillNames.filter((name) => name !== skillName)
      : [...selectedSkillNames, skillName]
    setSkillSaving(true)
    setSkillNotice(null)
    try {
      await persistRoomSettingsPatch({ rp_skill_names: next })
      setSkillNotice('房间 Skills 已更新。')
    } catch (saveError) {
      console.warn('保存 RP Skills 失败', saveError)
      setError('保存 RP Skills 失败，请稍后重试。')
    } finally {
      setSkillSaving(false)
    }
  }

  const handleImportRpSkill = async (file: File | null) => {
    if (!file || skillSaving) return
    setSkillSaving(true)
    setSkillNotice(null)
    try {
      const draft = await readSkillImportFile(file)
      const saved = await publishSkillTemplate({ name: draft.suggestedName, content: draft.content })
      setSkillTemplates((current) => [...current.filter((item) => item.name !== saved.name), saved].sort((a, b) => a.name.localeCompare(b.name)))
      const next = selectedSkillNames.includes(saved.name) ? selectedSkillNames : [...selectedSkillNames, saved.name]
      await persistRoomSettingsPatch({ rp_skill_names: next })
      setSkillNotice(`已导入并启用 ${saved.name}。`)
    } catch (importError) {
      console.warn('导入 RP Skill 失败', importError)
      setError(importError instanceof Error ? importError.message : '导入 RP Skill 失败')
    } finally {
      setSkillSaving(false)
      if (skillImportRef.current) skillImportRef.current.value = ''
    }
  }

  const handleToggleRpTools = async () => {
    if (!room) return
    try {
      await persistRoomSettingsPatch({ rp_tools_enabled: !rpToolsEnabled })
      setNotice(!rpToolsEnabled ? 'RP 工具调用已启用。' : 'RP 工具调用已关闭。')
    } catch (saveError) {
      console.warn('保存 RP 工具开关失败', saveError)
      setError('保存 RP 工具开关失败。')
    }
  }

  const handleToggleRpToolName = async (toolName: string) => {
    if (!room) return
    const next = selectedToolNames.includes(toolName)
      ? selectedToolNames.filter((name) => name !== toolName)
      : [...selectedToolNames, toolName]
    try {
      await persistRoomSettingsPatch({ rp_tool_names: next })
    } catch (saveError) {
      console.warn('保存 RP 工具选择失败', saveError)
      setError('保存 RP 工具选择失败。')
    }
  }

  const handleRemoveLinkedChatMessage = async (messageId: string) => {
    if (!room) return
    const next = linkedChatMessageIds.filter((id) => id !== messageId)
    try {
      await persistRoomSettingsPatch({ chat_context_message_ids: next })
      setNotice('已从这个 RP 房间移除聊天引用。')
    } catch (saveError) {
      console.warn('移除 RP 聊天引用失败', saveError)
      setError('移除聊天引用失败。')
    }
  }

  const handleTogglePinnedLibraryFile = async (fileId: string) => {
    if (!room) return
    const alreadyPinned = pinnedLibraryFileIds.includes(fileId)
    if (!alreadyPinned && pinnedLibraryFileIds.length >= RP_PINNED_LIBRARY_MAX) {
      setLibraryNotice(`每个 RP 房间最多固定 ${RP_PINNED_LIBRARY_MAX} 个资料库文件。`)
      return
    }
    const next = alreadyPinned
      ? pinnedLibraryFileIds.filter((id) => id !== fileId)
      : [...pinnedLibraryFileIds, fileId]
    setLibraryNotice(null)
    try {
      await persistRoomSettingsPatch({ rp_library_file_ids: next })
      setLibraryNotice(alreadyPinned ? '已从这个 RP 房间取消固定。' : '已固定到这个 RP 房间。')
    } catch (saveError) {
      console.warn('保存 RP 固定资料库失败', saveError)
      setLibraryNotice(saveError instanceof Error ? saveError.message : '保存固定资料库失败')
    }
  }

  const loadPinnedLibraryContext = async () => {
    if (!pinnedLibraryFileIds.length) return [] as string[]
    if (!supabase) throw new Error('Supabase 客户端未配置')
    const { data } = await supabase.auth.getSession()
    const accessToken = data.session?.access_token
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
    if (!accessToken || !anonKey) throw new Error('固定资料库读取认证信息缺失')

    return await Promise.all(pinnedLibraryFileIds.map(async (fileId) => {
      const knownFile = pinnedLibraryFiles.find((file) => file.id === fileId)
      const result = await callMcpTool(
        { accessToken, anonKey },
        'library_read',
        JSON.stringify({
          file_id: fileId,
          start_chunk: 0,
          limit: RP_PINNED_LIBRARY_PREVIEW_CHUNKS,
        }),
      )
      if (!result.ok) {
        throw new Error(`固定资料库「${knownFile?.fileName ?? fileId}」读取失败：${result.text}`)
      }

      let parsed: {
        file?: { file_name?: unknown }
        chunks?: Array<{ content?: unknown }>
      }
      try {
        parsed = JSON.parse(result.text) as typeof parsed
      } catch {
        throw new Error(`固定资料库「${knownFile?.fileName ?? fileId}」返回了无法解析的内容`)
      }

      const fileName = typeof parsed.file?.file_name === 'string'
        ? parsed.file.file_name
        : knownFile?.fileName ?? fileId
      const excerpt = (Array.isArray(parsed.chunks) ? parsed.chunks : [])
        .map((chunk) => typeof chunk.content === 'string' ? chunk.content.trim() : '')
        .filter(Boolean)
        .join('\n\n')
        .slice(0, RP_PINNED_LIBRARY_PREVIEW_CHARS)

      if (!excerpt) {
        throw new Error(`固定资料库「${fileName}」目前没有可读正文；请先完成解析或取消固定。`)
      }
      return `【固定资料库：${fileName}｜file_id: ${fileId}】\n${excerpt}`
    }))
  }

  const discussRpMessageInChat = (message: RpMessage) => {
    const excerpt = stripSpeakerPrefix(message.content).trim()
    const prompt = [
      `我想讨论 RP 房间「${room?.title || '未命名房间'}」里的这一段：`,
      '',
      `【${message.role}】${excerpt}`,
      '',
      '请把它作为引用材料继续和我讨论，不要自动续写 RP，除非我明确要求。',
    ].join('\n')
    try {
      sessionStorage.setItem('veyr.chat.pending-draft.v1', prompt)
    } catch (storageError) {
      console.warn('暂存 RP 讨论内容失败', storageError)
      setError('无法暂存这段 RP 内容到聊天；当前 RP 页面和消息保持不变。')
      return
    }
    setOpenActionsId(null)
    navigate('/chat')
  }

  const jumpToReplyTarget = (messageId: string) => {
    document.getElementById(`rp-message-${messageId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
  }

  const addMessageReplyQuote = (message: RpMessage) => {
    if (!message.content.trim()) return
    const model = typeof message.meta?.model === 'string' ? message.meta.model : undefined
    const quote: MessageReplyQuote = {
      messageId: message.id,
      role: message.role,
      label: message.role,
      content: stripSpeakerPrefix(message.content),
      createdAt: message.createdAt,
      ...(model ? { model } : {}),
    }
    setReplyQuotes((current) => appendReplyQuote(current, quote))
    setOpenActionsId(null)
    setActionsMenuPosition(null)
  }

  const handleSend = async (mode: 'player' | 'narration' = 'player') => {
    if (!room || !user || sending || triggeringNpcReply) {
      return
    }
    const content = draft.trim()
    if (!content) {
      return
    }
    setSending(true)
    setError(null)
    setNotice(null)
    try {
      const role = mode === 'narration' ? '旁白' : playerName
      const parentMessageId = messages.at(-1)?.id ?? null
      const outgoingReplyQuotes = normalizeReplyQuotes(replyQuotes)
      const message = await createRpMessage(room.id, user.id, role, content, {
        meta: {
          ...(mode === 'narration' ? { kind: 'narration' } : {}),
          ...(outgoingReplyQuotes.length ? { replyQuotes: outgoingReplyQuotes } : {}),
        },
        parentMessageId,
        useCurrentParent: false,
      })
      const nextAllMessages = [...allMessages, message]
      setAllMessages(nextAllMessages)
      setMessages(selectRpBranchPath(nextAllMessages, message.id))
      setRoom((current) => current ? {
        ...current,
        currentMessageId: message.id,
        rootMessageId: current.rootMessageId ?? message.id,
      } : current)
      setDraft('')
      setReplyQuotes([])
      setNotice('发送成功')
    } catch (sendError) {
      console.warn('发送 RP 消息失败', sendError)
      setError('发送失败，请稍后重试。')
    } finally {
      setSending(false)
    }
  }

  const requestNpcReply = async (payload: {
    conversationId?: string
    branchTipMessageId?: string | null
    modelId: string
    temperature?: number
    topP?: number
    messagesPayload: Array<Record<string, unknown>>
    onDelta?: (delta: { content?: string; reasoning?: string }) => void
    stream?: boolean
    reasoning?: boolean
    reasoningEffort?: ReasoningEffort
    rpKeepRecentMessages?: number
    bypassReasoning?: boolean
    tools?: McpToolDefinition[]
  }) => {
    if (!supabase) {
      throw new Error('Supabase 客户端未配置')
    }
    const { data } = await supabase.auth.getSession()
    const accessToken = data.session?.access_token
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
    if (!accessToken || !anonKey) {
      throw new Error('登录状态异常或环境变量未配置')
    }

    const workflowLayers = resolveWorkflowInstructionLayers(
      workflowInstructionConfig,
      `surface:rp-room:${payload.conversationId ?? room?.id ?? sessionId ?? 'unknown'}`,
    )
    const workflowMessages = [
      ...workflowLayers.prefixMessages,
      ...workflowLayers.exampleMessages,
      ...payload.messagesPayload,
    ]

    const requestBody: Record<string, unknown> = {
      model: payload.modelId,
      modelId: payload.modelId,
      module: 'rp-room',
      debug: import.meta.env.DEV,
      messages: workflowMessages,
      stream: payload.stream ?? true,
      ...(workflowLayers.tailReminder.trim()
        ? { workflowTailReminder: workflowLayers.tailReminder }
        : {}),
      ...(workflowLayers.assistantPrefill?.trim()
        ? { workflowAssistantPrefill: workflowLayers.assistantPrefill }
        : {}),
    }
    if (payload.conversationId) requestBody.conversationId = payload.conversationId
    if (payload.branchTipMessageId) requestBody.branchTipMessageId = payload.branchTipMessageId
    if (payload.tools?.length) requestBody.tools = payload.tools
    if (typeof payload.temperature === 'number') {
      requestBody.temperature = payload.temperature
    }
    if (typeof payload.topP === 'number') {
      requestBody.top_p = payload.topP
    }
    if (typeof payload.rpKeepRecentMessages === 'number') {
      requestBody.rpKeepRecentMessages = payload.rpKeepRecentMessages
    }
    if (payload.reasoning && !payload.bypassReasoning) {
      requestBody.reasoning = { effort: payload.reasoningEffort ?? 'auto' }
    }

    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/openrouter-chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    })

    if (response.status === 402 && !payload.bypassReasoning) {
      const retryPayload = { ...payload, bypassReasoning: true }
      setNotice('余额不足以启用思考链，已自动关闭以继续回复')
      if (rpReasoningEnabled) {
        try {
          await onDisableRpReasoning()
        } catch (disableError) {
          console.warn('自动关闭 RP 思考链失败', disableError)
        }
      }
      return requestNpcReply(retryPayload)
    }

    if (!response.ok) {
      throw new Error(await response.text())
    }

    if (import.meta.env.DEV) {
      const cacheWriteStatus = response.headers.get('x-rp-compression-cache-write')
      if (cacheWriteStatus === 'failed') {
        const encodedError = response.headers.get('x-rp-compression-cache-error') ?? ''
        const errorMessage = encodedError ? decodeURIComponent(encodedError) : '未知错误'
        console.error('RP compression_cache upsert failed', errorMessage)
        setNotice(`RP压缩缓存写入失败：${errorMessage}`)
      } else if (cacheWriteStatus === 'success') {
        setNotice('RP压缩缓存写入成功')
      }
    }

    const collectReasoning = (source: Record<string, unknown> | null | undefined): string => {
      if (!source) {
        return ''
      }
      const fields = ['reasoning', 'thinking', 'reasoning_content', 'thinking_content'] as const
      return fields
        .map((key) => source[key])
        .filter((value): value is string => typeof value === 'string' && value.length > 0)
        .join('')
    }

    const contentType = response.headers.get('content-type') ?? ''
    const isEventStream = contentType.includes('text/event-stream')
    if (!isEventStream) {
      const openRouterPayload = (await response.json()) as Record<string, unknown>
      logLlmUsage(
        {
          module: 'rp-room',
          conversationId: payload.conversationId,
          model: typeof openRouterPayload.model === 'string' ? openRouterPayload.model : payload.modelId,
        },
        extractLlmUsage(openRouterPayload),
      )
      const choice = (openRouterPayload?.choices as unknown[] | undefined)?.[0] as Record<string, unknown> | undefined
      const message = ((choice?.message as Record<string, unknown>) ?? choice ?? {}) as Record<string, unknown>
      const content =
        typeof message.content === 'string'
          ? message.content
          : typeof choice?.text === 'string'
            ? choice.text
            : ''
      const reasoning = [collectReasoning(message), collectReasoning(choice), collectReasoning(openRouterPayload)]
        .filter(Boolean)
        .join('')
      const toolCalls = Array.isArray(message.tool_calls)
        ? message.tool_calls.flatMap((item, index) => {
            if (!item || typeof item !== 'object') return []
            const candidate = item as { id?: unknown; function?: { name?: unknown; arguments?: unknown } }
            const name = typeof candidate.function?.name === 'string' ? candidate.function.name : ''
            if (!name) return []
            return [{
              id: typeof candidate.id === 'string' && candidate.id ? candidate.id : `rp_tool_${index}`,
              name,
              argumentsText: typeof candidate.function?.arguments === 'string'
                ? candidate.function.arguments
                : JSON.stringify(candidate.function?.arguments ?? {}),
            }]
          })
        : []
      return {
        content: content || (toolCalls.length ? '' : '（空回复）'),
        reasoning,
        model: typeof openRouterPayload.model === 'string' ? openRouterPayload.model : payload.modelId,
        toolCalls,
      }
    }

    if (!response.body) {
      throw new Error('响应体为空')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let finalContent = ''
    let finalReasoning = ''
    let actualModel = payload.modelId
    let streamUsage: Record<string, unknown> | null = null
    let done = false

    while (!done) {
      const { value, done: readerDone } = await reader.read()
      if (readerDone) {
        break
      }
      buffer += decoder.decode(value, { stream: true })
      const events = buffer.split('\n\n')
      buffer = events.pop() ?? ''

      for (const event of events) {
        const dataLine = event
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.replace(/^data:\s*/, ''))
          .join('\n')

        if (!dataLine) {
          continue
        }
        if (dataLine === '[DONE]') {
          done = true
          break
        }
        try {
          const payloadLine = JSON.parse(dataLine) as Record<string, unknown>
          if (typeof payloadLine.model === 'string') {
            actualModel = payloadLine.model
          }
          // OpenRouter 在流末尾的 chunk 携带 usage。
          streamUsage = extractLlmUsage(payloadLine) ?? streamUsage
          const choice = ((payloadLine.choices as unknown[] | undefined)?.[0] as Record<string, unknown> | undefined) ?? {}
          const delta = (choice.delta as Record<string, unknown> | undefined) ?? {}
          const contentDelta = typeof delta.content === 'string' ? delta.content : ''
          const reasoningDelta =
            typeof delta.reasoning === 'string' && delta.reasoning.length > 0
              ? delta.reasoning
              : collectReasoning(delta)
          if (contentDelta) {
            finalContent += contentDelta
          }
          if (reasoningDelta) {
            finalReasoning += reasoningDelta
          }
          if (contentDelta || reasoningDelta) {
            payload.onDelta?.({ content: contentDelta || undefined, reasoning: reasoningDelta || undefined })
          }
        } catch (streamError) {
          console.warn('解析 RP 流式响应失败', streamError)
        }
      }
    }

    logLlmUsage(
      { module: 'rp-room', conversationId: payload.conversationId, model: actualModel },
      streamUsage,
    )

    return {
      content: finalContent || '（空回复）',
      reasoning: finalReasoning,
      model: actualModel,
      toolCalls: [] as Array<{ id: string; name: string; argumentsText: string }>,
    }
  }

  const handleTriggerNpcReply = async (options?: {
    npcCard?: RpNpcCard
    baseMessages?: RpMessage[]
    parentMessageId?: string | null
  }) => {
    const activeNpcCard = options?.npcCard ?? selectedNpcCard
    const sourceMessages = options?.baseMessages ?? messages
    const requestBranchTip = options && 'parentMessageId' in options
      ? options.parentMessageId ?? null
      : sourceMessages.at(-1)?.id ?? null
    if (!room || !user || !activeNpcCard || triggeringNpcReply || sending) {
      return
    }
    if (!activeNpcCard.enabled) {
      setError('所选 NPC 已禁用，请重新选择。')
      return
    }
    const modelId =
      typeof activeNpcCard.modelConfig.model_id === 'string'
        ? activeNpcCard.modelConfig.model_id
        : typeof activeNpcCard.modelConfig.model === 'string'
          ? activeNpcCard.modelConfig.model
          : ''
    if (!modelId.trim()) {
      setError('请先为该NPC选择模型')
      return
    }

    const normalizedWorldbook = room.worldbookText?.trim() ?? ''
    const modelMessages = [] as Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
    modelMessages.push({
      role: 'system',
      content: [
        '你将收到格式为“【名字】内容”的对话记录；这些标签是唯一且真实的说话者归属依据。',
        `你必须且只能以【${activeNpcCard.displayName}】身份回复。`,
        '严格沿用角色卡、世界书、当前正典和此前已发生剧情。角色只知道其经历与现场能够知道的事，不获得作者视角。',
        '保留前文已经成立的真话、谎言、误解、秘密、关系、伤势、物品、空间位置与时间顺序；新信息确实改变旧状态时才更新。',
        '不要替其他角色补写、改写或伪造带标签台词，也不要替玩家决定行动、思想或感受。让角色以自己的性格和语体作出反应，不把角色变成旁白或规则讲解员。',
      ].join(''),
    })
    modelMessages.push({ role: 'system', content: activeNpcCard.systemPrompt?.trim() ?? '' })
    const canonState = typeof room.settings?.rp_canon_state === 'string'
      ? room.settings.rp_canon_state.trim()
      : ''
    if (canonState) {
      modelMessages.push({
        role: 'system',
        content: `【RP 正典 / 当前状态】\n${canonState}\n\n这是本房间由用户维护的当前有效剧情事实。若它与更旧的对话片段冲突，以此处当前状态为准；不要自行改写这层内容。`,
      })
    }
    if (normalizedWorldbook) {
      modelMessages.push({ role: 'system', content: `世界书：${normalizedWorldbook}` })
    }
    for (const skillName of selectedSkillNames) {
      const skill = skillTemplates.find((item) => item.name === skillName)
      if (skill?.content.trim()) {
        modelMessages.push({ role: 'system', content: `【Skill: ${skill.name}】\n${skill.content.trim()}` })
      }
    }
    if (linkedChatMessages.length) {
      const linkedContext = linkedChatMessages
        .slice(-24)
        .map((message) => `【${message.role === 'assistant' ? '普通聊天中的 Veyr' : '普通聊天中的用户'}】${message.content}`)
        .join('\n\n')
      modelMessages.push({
        role: 'system',
        content: `【来自普通聊天的引用上下文】\n以下内容通过原消息 ID 关联到本 RP 房间，用于延续此前讨论；它们不是本房间已经发生的剧情。\n${linkedContext}`,
      })
    }
    const latestUserLikeMessage = [...sourceMessages].reverse().find((item) => {
      const isNarration = item.role === '旁白' || item.meta?.kind === 'narration'
      return item.role === playerName || isNarration
    })
    const latestReplyQuotePrompt = buildReplyQuotePrompt(latestUserLikeMessage?.meta?.replyQuotes)
    if (latestReplyQuotePrompt) {
      modelMessages.push({ role: 'system', content: latestReplyQuotePrompt })
    }
    const latestUserContent = latestUserLikeMessage
      ? `【${latestUserLikeMessage.role}】${stripSpeakerPrefix(latestUserLikeMessage.content)}`
      : '请继续剧情。'
    modelMessages.push({ role: 'user', content: latestUserContent })

    const temperature =
      typeof activeNpcCard.modelConfig.temperature === 'number'
        ? activeNpcCard.modelConfig.temperature
        : undefined
    const topP = typeof activeNpcCard.modelConfig.top_p === 'number' ? activeNpcCard.modelConfig.top_p : undefined
    const reasoningEnabled = rpReasoningEnabled

    setTriggeringNpcReply(true)
    setError(null)
    setNotice(null)

    const tempId = `rp-stream-${Date.now()}`
    const streamingMessage: RpMessage = {
      id: tempId,
      sessionId: room.id,
      userId: user.id,
      role: activeNpcCard.displayName,
      content: '',
      createdAt: new Date().toISOString(),
      clientId: null,
      clientCreatedAt: null,
      parentMessageId: requestBranchTip,
      branchPosition: null,
      meta: {
        source: 'npc',
        npc_id: activeNpcCard.id,
        model: modelId.trim(),
        streaming: true,
      },
    }
    setMessages([...sourceMessages, streamingMessage])

    try {
      if (pinnedLibraryFileIds.length) {
        const pinnedContextBlocks = await loadPinnedLibraryContext()
        if (pinnedContextBlocks.length) {
          const insertAt = Math.max(0, modelMessages.length - 1)
          modelMessages.splice(insertAt, 0, {
            role: 'system',
            content: [
              '【当前房间固定资料库上下文】',
              '以下文件由用户明确固定到本 RP 房间。每轮自动读取其开头摘录作为稳定上下文；需要更深内容时，可使用 Library 工具，并优先用对应 file_id 限定检索范围。',
              '',
              pinnedContextBlocks.join('\n\n'),
            ].join('\n'),
          })
        }
      }

      let result: Awaited<ReturnType<typeof requestNpcReply>>
      const selectedTools = rpToolsEnabled
        ? availableTools.filter((tool) => (
            selectedToolNames.includes(tool.function.name)
            || (pinnedLibraryFileIds.length > 0 && RP_LIBRARY_TOOL_NAMES.has(tool.function.name))
          ))
        : []
      const toolLoopMessages: Array<Record<string, unknown>> = [...modelMessages]
      const { data: authData } = await supabase!.auth.getSession()
      const accessToken = authData.session?.access_token
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
      if (selectedTools.length && (!accessToken || !anonKey)) throw new Error('工具调用认证信息缺失')

      if (selectedTools.length) {
        let roundConversationId: string | undefined = room.id
        let finalResult: Awaited<ReturnType<typeof requestNpcReply>> | null = null
        for (let round = 0; round < 4; round += 1) {
          const roundResult = await requestNpcReply({
            conversationId: roundConversationId,
            branchTipMessageId: roundConversationId ? requestBranchTip : null,
            modelId: modelId.trim(),
            temperature,
            topP,
            messagesPayload: toolLoopMessages,
            reasoning: reasoningEnabled,
            reasoningEffort: rpReasoningEffort,
            rpKeepRecentMessages: readRoomKeepRecentMessages(room.settings),
            stream: false,
            tools: selectedTools,
          })
          finalResult = roundResult
          if (!roundResult.toolCalls.length) break
          const normalizedCalls = roundResult.toolCalls
          toolLoopMessages.push({
            role: 'assistant',
            content: roundResult.content,
            tool_calls: normalizedCalls.map((call) => ({
              id: call.id,
              type: 'function',
              function: { name: call.name, arguments: call.argumentsText },
            })),
          })
          for (const call of normalizedCalls) {
            const toolResult = await callMcpTool(
              { accessToken: accessToken!, anonKey: anonKey! },
              call.name,
              call.argumentsText || '{}',
            )
            toolLoopMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: toolResult.text,
            })
          }
          roundConversationId = undefined
        }
        if (!finalResult) throw new Error('工具调用未返回结果')
        if (finalResult.toolCalls.length) {
          finalResult = await requestNpcReply({
            modelId: modelId.trim(),
            temperature,
            topP,
            messagesPayload: toolLoopMessages,
            reasoning: reasoningEnabled,
            reasoningEffort: rpReasoningEffort,
            rpKeepRecentMessages: readRoomKeepRecentMessages(room.settings),
            stream: false,
          })
        }
        result = finalResult
        setMessages((current) => current.map((item) => item.id === tempId ? { ...item, content: result.content || '（工具调用完成）' } : item))
      } else {
        try {
          result = await requestNpcReply({
            conversationId: room.id,
            branchTipMessageId: requestBranchTip,
            modelId: modelId.trim(),
            temperature,
            topP,
            messagesPayload: modelMessages,
            reasoning: reasoningEnabled,
            reasoningEffort: rpReasoningEffort,
            rpKeepRecentMessages: readRoomKeepRecentMessages(room.settings),
            stream: true,
            onDelta: (delta) => {
              setMessages((current) =>
                current.map((item) => {
                  if (item.id !== tempId) return item
                  const nextContent = `${item.content}${delta.content ?? ''}`
                  const currentReasoning = readReasoningText(item.meta)
                  const nextReasoning = `${currentReasoning}${delta.reasoning ?? ''}`
                  return {
                    ...item,
                    content: nextContent,
                    meta: {
                      ...(item.meta ?? {}),
                      reasoning: nextReasoning || undefined,
                      reasoning_text: nextReasoning || undefined,
                    },
                  }
                }),
              )
            },
          })
        } catch (streamError) {
          console.warn('RP 流式回复失败，回退非流式请求', streamError)
          result = await requestNpcReply({
            conversationId: room.id,
            branchTipMessageId: requestBranchTip,
            modelId: modelId.trim(),
            temperature,
            topP,
            messagesPayload: modelMessages,
            reasoning: reasoningEnabled,
            reasoningEffort: rpReasoningEffort,
            rpKeepRecentMessages: readRoomKeepRecentMessages(room.settings),
            stream: false,
          })
          setMessages((current) =>
            current.map((item) => (item.id === tempId ? { ...item, content: result.content || '（空回复）' } : item)),
          )
        }
      }

      const persistedContent = stripSpeakerPrefix(result.content || '（空回复）')
      const lastMessage = sourceMessages.at(-1)
      const createdAt = lastMessage
        ? new Date(new Date(lastMessage.createdAt).getTime() + 1).toISOString()
        : new Date().toISOString()
      const created = await createRpMessage(room.id, user.id, activeNpcCard.displayName, persistedContent, {
        createdAt,
        parentMessageId: requestBranchTip,
        useCurrentParent: false,
        meta: {
          source: 'npc',
          npc_id: activeNpcCard.id,
          model: result.model || modelId.trim(),
          ...(result.reasoning
            ? {
                reasoning: result.reasoning,
                reasoning_text: result.reasoning,
              }
            : {}),
        },
      })
      const nextAllMessages = [...allMessages, created]
      setAllMessages(nextAllMessages)
      setMessages(selectRpBranchPath(nextAllMessages, created.id))
      setRoom((current) => current ? {
        ...current,
        currentMessageId: created.id,
        rootMessageId: current.rootMessageId ?? created.id,
      } : current)
      setNotice('NPC 已发言')
    } catch (triggerError) {
      setMessages(sourceMessages)
      const errorMessage = triggerError instanceof Error ? triggerError.message : ''
      if (errorMessage.includes('402')) {
        setNotice('余额不足以启用思考链，已自动关闭以继续回复')
        if (rpReasoningEnabled) {
          try {
            await onDisableRpReasoning()
          } catch (disableError) {
            console.warn('自动关闭 RP 思考链失败', disableError)
          }
        }
      }
      console.warn('触发 NPC 发言失败', triggerError)
      setError('触发发言失败，请稍后重试。')
    } finally {
      setTriggeringNpcReply(false)
    }
  }

  const findNpcCardForMessage = (message: RpMessage) => {
    const npcId = typeof message.meta?.npc_id === 'string' ? message.meta.npc_id : ''
    return npcCards.find((card) => card.id === npcId)
      ?? npcCards.find((card) => card.displayName === message.role)
      ?? null
  }

  const handleRegenerateNpcMessage = async (message: RpMessage) => {
    const npcCard = findNpcCardForMessage(message)
    if (!npcCard) {
      setError('找不到这条回复对应的 NPC 角色卡，无法重新生成。')
      return
    }
    const baseMessages = message.parentMessageId
      ? selectRpBranchPath(allMessages, message.parentMessageId)
      : []
    setOpenActionsId(null)
    await handleTriggerNpcReply({
      npcCard,
      baseMessages,
      parentMessageId: message.parentMessageId,
    })
  }

  const startBranchEdit = (message: RpMessage) => {
    setBranchEditingMessage(message)
    setBranchEditText(stripSpeakerPrefix(message.content))
    setOpenActionsId(null)
  }

  const handleCreateEditedBranch = async () => {
    if (!room || !user || !branchEditingMessage || sending || triggeringNpcReply) return
    const content = branchEditText.trim()
    if (!content) {
      setError('分支消息内容不能为空。')
      return
    }
    setSending(true)
    setError(null)
    try {
      const nextMeta: Record<string, unknown> = {
        ...(branchEditingMessage.meta ?? {}),
        branched_from: branchEditingMessage.id,
        edited_branch: true,
      }
      delete nextMeta.streaming
      const created = await createRpMessage(
        room.id,
        user.id,
        branchEditingMessage.role,
        content,
        {
          parentMessageId: branchEditingMessage.parentMessageId,
          useCurrentParent: false,
          meta: nextMeta,
        },
      )
      const nextAllMessages = [...allMessages, created]
      setAllMessages(nextAllMessages)
      setMessages(selectRpBranchPath(nextAllMessages, created.id))
      setRoom((current) => current ? {
        ...current,
        currentMessageId: created.id,
        rootMessageId: current.rootMessageId ?? created.id,
      } : current)
      setBranchEditingMessage(null)
      setBranchEditText('')
      setNotice('已从这条消息建立新分支。')
    } catch (branchError) {
      console.warn('创建 RP 编辑分支失败', branchError)
      setError('创建分支失败，请稍后重试。')
    } finally {
      setSending(false)
    }
  }

  const handleSwitchRpSibling = async (message: RpMessage, direction: -1 | 1) => {
    if (sending || triggeringNpcReply) return
    setError(null)
    try {
      const switched = await switchRpMessageSibling(message.id, direction)
      setMessages(selectRpBranchPath(allMessages, switched.tipMessageId))
      setRoom((current) => current ? { ...current, currentMessageId: switched.tipMessageId } : current)
      setNotice(`已切换到分支 ${switched.siblingIndex}/${switched.siblingCount}`)
    } catch (switchError) {
      console.warn('切换 RP 分支失败', switchError)
      setError('切换分支失败，请稍后重试。')
    }
  }

  const handleSaveRoomSettings = async () => {
    if (!room || savingRoomSettings) {
      return
    }
    setSavingRoomSettings(true)
    setError(null)
    setNotice(null)
    const normalizedDisplayName = playerDisplayNameInput.trim() || '玩家'
    const normalizedAvatar = playerAvatarUrlInput.trim()
    const parsedKeepRecentMessages = Number.parseInt(keepRecentMessagesInput, 10)
    const parsedContextTokenLimit = Number.parseInt(contextTokenLimitInput, 10)
    if (Number.isNaN(parsedKeepRecentMessages)) {
      setError('保留最近消息数需为整数。')
      setSavingRoomSettings(false)
      return
    }
    if (parsedKeepRecentMessages < RP_ROOM_KEEP_RECENT_MESSAGES_MIN || parsedKeepRecentMessages > RP_ROOM_KEEP_RECENT_MESSAGES_MAX) {
      setError(`保留最近消息数需在 ${RP_ROOM_KEEP_RECENT_MESSAGES_MIN} 到 ${RP_ROOM_KEEP_RECENT_MESSAGES_MAX} 之间。`)
      setSavingRoomSettings(false)
      return
    }
    if (Number.isNaN(parsedContextTokenLimit)) {
      setError('上下文 Token 上限需为整数。')
      setSavingRoomSettings(false)
      return
    }
    if (parsedContextTokenLimit < RP_ROOM_CONTEXT_TOKEN_LIMIT_MIN || parsedContextTokenLimit > RP_ROOM_CONTEXT_TOKEN_LIMIT_MAX) {
      setError(`上下文 Token 上限需在 ${RP_ROOM_CONTEXT_TOKEN_LIMIT_MIN} 到 ${RP_ROOM_CONTEXT_TOKEN_LIMIT_MAX} 之间。`)
      setSavingRoomSettings(false)
      return
    }
    try {
      const nextSettings = {
        ...(room.settings ?? {}),
        compression_keep_recent_messages: parsedKeepRecentMessages,
        rp_context_token_limit: parsedContextTokenLimit,
      }
      const updated = await updateRpSessionDashboard(room.id, {
        playerDisplayName: normalizedDisplayName,
        playerAvatarUrl: normalizedAvatar,
        settings: nextSettings,
        rpKeepRecentMessages: parsedKeepRecentMessages,
        rpContextTokenLimit: parsedContextTokenLimit,
      })
      setRoom(updated)
      setNotice('保存成功')
    } catch (saveError) {
      console.warn('保存房间设置失败', saveError)
      setError('保存失败，请稍后重试。')
    } finally {
      setSavingRoomSettings(false)
    }
  }

  const handleSaveWorldbook = async () => {
    if (!room || savingWorldbook) {
      return
    }
    setSavingWorldbook(true)
    setError(null)
    setNotice(null)
    try {
      const updated = await updateRpSessionDashboard(room.id, {
        worldbookText: worldbookTextInput,
      })
      setRoom(updated)
      setNotice('保存成功')
    } catch (saveError) {
      console.warn('保存世界书失败', saveError)
      setError('保存失败，请稍后重试。')
    } finally {
      setSavingWorldbook(false)
    }
  }



  const handleExportMessages = () => {
    if (!room) {
      return
    }
    const contentRows = messages
      .filter((item) => item.role.trim().toLowerCase() !== 'system')
      .map((item) => `${item.role}: ${stripSpeakerPrefix(item.content)}`)

    const payload = contentRows.join('\n\n')
    const blob = new Blob([payload], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `rp-room-${room.id}.txt`
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)
    setNotice('导出成功')
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deletingMessageId) {
      return
    }
    setDeletingMessageId(pendingDelete.id)
    setError(null)
    setNotice(null)
    try {
      const deleted = pendingDelete
      const branchState = await deleteRpMessage(deleted.id)
      const nextAllMessages = allMessages
        .filter((item) => item.id !== deleted.id)
        .map((item) => item.parentMessageId === deleted.id
          ? { ...item, parentMessageId: deleted.parentMessageId }
          : item)
      setAllMessages(nextAllMessages)
      const nextTip = branchState.currentMessageId
        ?? messages.filter((item) => item.id !== deleted.id).at(-1)?.id
        ?? null
      setMessages(selectRpBranchPath(nextAllMessages, nextTip))
      setRoom((current) => current ? {
        ...current,
        currentMessageId: nextTip,
        rootMessageId: branchState.rootMessageId ?? current.rootMessageId,
      } : current)
      setPendingDelete(null)
      setNotice('消息已删除')
    } catch (deleteError) {
      console.warn('删除 RP 消息失败', deleteError)
      setError('删除失败，请稍后重试。')
    } finally {
      setDeletingMessageId(null)
    }
  }

  const handleCopyMessage = async (message: RpMessage) => {
    try {
      await navigator.clipboard.writeText(stripSpeakerPrefix(message.content))
      setNotice('已复制消息内容')
      setError(null)
    } catch (copyError) {
      console.warn('复制 RP 消息失败', copyError)
      setError('复制失败，请检查剪贴板权限。')
    } finally {
      setOpenActionsId(null)
    }
  }

  const startCreateNpc = () => {
    setEditingNpcId('new')
    setNpcNameError(null)
    setNpcForm((current) => ({
      ...createEmptyNpcForm(),
      model: enabledModelIds[0] ?? current.model,
    }))
  }

  const startEditNpc = (card: RpNpcCard) => {
    setEditingNpcId(card.id)
    setNpcNameError(null)
    setNpcForm({
      displayName: card.displayName,
      systemPrompt: card.systemPrompt ?? '',
      model:
        typeof card.modelConfig.model_id === 'string'
          ? card.modelConfig.model_id
          : typeof card.modelConfig.model === 'string'
            ? card.modelConfig.model
            : '',
      temperature: typeof card.modelConfig.temperature === 'number' ? String(card.modelConfig.temperature) : '',
      topP: typeof card.modelConfig.top_p === 'number' ? String(card.modelConfig.top_p) : '',
      apiBaseUrl: typeof card.apiConfig.base_url === 'string' ? card.apiConfig.base_url : '',
      enabled: card.enabled,
    })
  }

  const handleSaveNpc = async () => {
    if (!room || !user || !editingNpcId || savingNpc) {
      return
    }
    const displayName = npcForm.displayName.trim()
    if (!displayName) {
      setNpcNameError('NPC名称不能为空。')
      return
    }
    const nextEnabled = npcForm.enabled
    if (nextEnabled) {
      const enabledExcludingCurrent = npcCards.filter((card) => card.enabled && card.id !== editingNpcId).length
      if (enabledExcludingCurrent >= NPC_MAX_ENABLED) {
        setNotice(`最多只能启用 ${NPC_MAX_ENABLED} 个 NPC。`)
        return
      }
    }

    const modelConfig: Record<string, unknown> = {}
    if (npcForm.model.trim()) {
      modelConfig.model_id = npcForm.model.trim()
    }
    if (npcForm.temperature.trim()) {
      modelConfig.temperature = Number(npcForm.temperature)
    }
    if (npcForm.topP.trim()) {
      modelConfig.top_p = Number(npcForm.topP)
    }

    const apiConfig: Record<string, unknown> = {}
    if (npcForm.apiBaseUrl.trim()) {
      apiConfig.base_url = npcForm.apiBaseUrl.trim()
    }

    setSavingNpc(true)
    setNpcNameError(null)
    setError(null)
    setNotice(null)
    try {
      if (editingNpcId === 'new') {
        const created = await createRpNpcCard({
          sessionId: room.id,
          userId: user.id,
          displayName,
          systemPrompt: npcForm.systemPrompt,
          modelConfig,
          apiConfig,
          enabled: nextEnabled,
        })
        setNpcCards((current) => [...current, created])
      } else {
        const updated = await updateRpNpcCard(editingNpcId, {
          displayName,
          systemPrompt: npcForm.systemPrompt,
          modelConfig,
          apiConfig,
          enabled: nextEnabled,
        })
        setNpcCards((current) => current.map((item) => (item.id === editingNpcId ? updated : item)))
      }
      setEditingNpcId(null)
      setNpcNameError(null)
      setNpcForm((current) => ({
        ...createEmptyNpcForm(),
        model: enabledModelIds[0] ?? current.model,
      }))
      setNotice('保存成功')
    } catch (saveError) {
      console.warn('保存 NPC 角色卡失败', saveError)
      setError('保存 NPC 角色卡失败，请稍后重试。')
    } finally {
      setSavingNpc(false)
    }
  }

  const editingModelEnabled = npcForm.model.trim() ? enabledModelIds.includes(npcForm.model.trim()) : true

  const handleToggleNpcEnabled = async (card: RpNpcCard) => {
    if (card.enabled) {
      try {
        const updated = await updateRpNpcCard(card.id, { enabled: false })
        setNpcCards((current) => current.map((item) => (item.id === card.id ? updated : item)))
        setNotice('已禁用 NPC')
      } catch (toggleError) {
        console.warn('禁用 NPC 失败', toggleError)
        setError('禁用 NPC 失败，请稍后重试。')
      }
      return
    }

    if (enabledNpcCount >= NPC_MAX_ENABLED) {
      setNotice(`最多只能启用 ${NPC_MAX_ENABLED} 个 NPC。`)
      return
    }

    try {
      const updated = await updateRpNpcCard(card.id, { enabled: true })
      setNpcCards((current) => current.map((item) => (item.id === card.id ? updated : item)))
      setNotice('已启用 NPC')
    } catch (toggleError) {
      console.warn('启用 NPC 失败', toggleError)
      setError('启用 NPC 失败，请稍后重试。')
    }
  }

  const handleConfirmDeleteNpc = async () => {
    if (!pendingDeleteNpc || deletingNpcId) {
      return
    }
    setDeletingNpcId(pendingDeleteNpc.id)
    setError(null)
    setNotice(null)
    try {
      await deleteRpNpcCard(pendingDeleteNpc.id)
      setNpcCards((current) => current.filter((item) => item.id !== pendingDeleteNpc.id))
      setPendingDeleteNpc(null)
      setNotice('NPC 已删除')
    } catch (deleteError) {
      console.warn('删除 NPC 失败', deleteError)
      setError('删除 NPC 失败，请稍后重试。')
    } finally {
      setDeletingNpcId(null)
    }
  }

  if (loading) {
    return <div className="rp-room-page rp-room-chat-page chat-polka-dots"><p className="tips">房间加载中…</p></div>
  }

  if (!room) {
    return (
      <div className="rp-room-page rp-room-chat-page chat-polka-dots">
        <header className="rp-room-header">
          <button type="button" className="ghost" onClick={() => navigate('/rp')}>
            {isDashboardPage ? '返回聊天' : '返回房间列表'}
          </button>
        </header>
        <div className="rp-room-card">
          <h1 className="ui-title">无法进入房间</h1>
          <p className="error">{error ?? '未找到房间。'}</p>
        </div>
      </div>
    )
  }

  const dashboardContent = (
    <>
      <h2 className="ui-title">仪表盘</h2>
      <section className="rp-dashboard-section">
        <h3 className="ui-title">房间设置</h3>
        <label>
          玩家显示名
          <input
            type="text"
            value={playerDisplayNameInput}
            onChange={(event) => setPlayerDisplayNameInput(event.target.value)}
            placeholder="玩家"
          />
        </label>
        <label>
          玩家头像URL
          <input
            type="url"
            value={playerAvatarUrlInput}
            onChange={(event) => setPlayerAvatarUrlInput(event.target.value)}
            placeholder="https://example.com/avatar.png"
          />
        </label>
        <label>
          保留最近消息数
          <input
            type="number"
            min={RP_ROOM_KEEP_RECENT_MESSAGES_MIN}
            max={RP_ROOM_KEEP_RECENT_MESSAGES_MAX}
            value={keepRecentMessagesInput}
            onChange={(event) => setKeepRecentMessagesInput(event.target.value)}
            placeholder={String(RP_ROOM_KEEP_RECENT_MESSAGES_DEFAULT)}
          />
        </label>
        <p className="rp-dashboard-helper">范围：{RP_ROOM_KEEP_RECENT_MESSAGES_MIN} - {RP_ROOM_KEEP_RECENT_MESSAGES_MAX}，默认 {RP_ROOM_KEEP_RECENT_MESSAGES_DEFAULT}</p>
        <label>
          上下文 Token 上限
          <input
            type="number"
            min={RP_ROOM_CONTEXT_TOKEN_LIMIT_MIN}
            max={RP_ROOM_CONTEXT_TOKEN_LIMIT_MAX}
            value={contextTokenLimitInput}
            onChange={(event) => setContextTokenLimitInput(event.target.value)}
            placeholder={String(RP_ROOM_CONTEXT_TOKEN_LIMIT_DEFAULT)}
          />
        </label>
        <p className="rp-dashboard-helper">范围：{RP_ROOM_CONTEXT_TOKEN_LIMIT_MIN} - {RP_ROOM_CONTEXT_TOKEN_LIMIT_MAX}，默认 {RP_ROOM_CONTEXT_TOKEN_LIMIT_DEFAULT}</p>
        <button type="button" className="primary" onClick={() => void handleSaveRoomSettings()} disabled={savingRoomSettings}>
          {savingRoomSettings ? '保存中…' : '保存'}
        </button>
      </section>

      <section className="rp-dashboard-section rp-continuity-section">
        <div className="rp-section-heading">
          <div>
            <h3 className="ui-title">连续摘要与正典状态</h3>
            <p className="rp-dashboard-helper">这套内容只属于当前 RP 房间，不写入个人 Memory。查看状态不调用模型；“立即总结”会调用当前 Summarizer。</p>
          </div>
          <button
            type="button"
            className={rpSummaryPaused ? 'ghost' : 'primary'}
            disabled={rpSummarySaving}
            onClick={() => void handleToggleRpSummaryPaused()}
          >
            {rpSummaryPaused ? '恢复自动摘要' : '暂停自动摘要'}
          </button>
        </div>

        <label>
          当前连续摘要
          <textarea
            value={rpSummaryText}
            onChange={(event) => setRpSummaryText(event.target.value)}
            rows={12}
            placeholder={rpSummaryLoading ? '正在读取摘要…' : '尚未生成摘要。可以直接写入，或点击“立即总结”。'}
            disabled={rpSummaryLoading}
          />
        </label>
        <div className="rp-npc-form-actions">
          <button type="button" className="ghost" disabled={rpSummarySaving || rpSummaryLoading} onClick={() => void handleSaveRpSummary()}>
            保存手工摘要
          </button>
          <button
            type="button"
            className="ghost"
            disabled={rpSummarySaving || rpSummaryLoading || !rpSummaryPreviousAvailable}
            onClick={() => void handleRestoreRpSummary()}
          >
            恢复上一版
          </button>
          <button type="button" className="primary" disabled={rpSummarySaving || rpSummaryLoading} onClick={() => void handleSummarizeRpNow()}>
            {rpSummarySaving ? '处理中…' : '立即总结到当前进度'}
          </button>
        </div>
        {rpSummaryPreviousAvailable ? (
          <p className="rp-dashboard-helper">
            可恢复上一版{rpSummaryPreviousSavedAt ? ` · 保存于 ${new Date(rpSummaryPreviousSavedAt).toLocaleString()}` : ''}；恢复时会连同当时的历史边界一起恢复。
          </p>
        ) : null}

        <label>
          RP 正典 / 当前状态
          <textarea
            value={rpCanonStateInput}
            onChange={(event) => setRpCanonStateInput(event.target.value)}
            rows={8}
            placeholder="只写你确认的当前有效剧情事实、状态、位置、伤势、持有物、关系或知识边界。模型不会自动改写这里。"
          />
        </label>

        <label>
          自定义摘要 Prompt（可留空）
          <textarea
            value={rpSummaryPromptInput}
            onChange={(event) => setRpSummaryPromptInput(event.target.value)}
            rows={7}
            placeholder="留空时使用 Veyr 内置的高保真 RP 连续摘要规则。填写后，这段内容会作为本房间的摘要规则。"
          />
        </label>

        <button type="button" className="ghost" disabled={rpSummarySaving} onClick={() => void handleSaveRpContinuitySettings()}>
          保存摘要规则与正典状态
        </button>
        {rpSummaryNote ? <p className="rp-dashboard-helper">{rpSummaryNote}</p> : null}
      </section>

      <section className="rp-dashboard-section">
        <h3 className="ui-title">NPC 角色卡</h3>
        <p className="rp-dashboard-helper">已启用 {enabledNpcCount} / {NPC_MAX_ENABLED} 个 NPC</p>
        <button type="button" className="primary" onClick={startCreateNpc}>
          新增NPC
        </button>
        {npcLoading ? <p className="tips">NPC 列表加载中…</p> : null}
        {!npcLoading && npcCards.length === 0 ? <p className="tips">还没有 NPC，先创建一个吧。</p> : null}
        <ul className="rp-npc-list">
          {npcCards.map((card) => (
            <li key={card.id} className="rp-npc-item">
              <div>
                <p className="rp-npc-name">{card.displayName}</p>
                <p className="rp-dashboard-helper">状态：{card.enabled ? '已启用' : '已禁用'}</p>
                <p className="rp-dashboard-helper">模型：{typeof card.modelConfig.model_id === 'string' ? card.modelConfig.model_id : typeof card.modelConfig.model === 'string' ? card.modelConfig.model : '未设置'}</p>
              </div>
              <div className="rp-npc-actions">
                <button type="button" className="ghost" onClick={() => void handleToggleNpcEnabled(card)}>
                  {card.enabled ? '禁用' : '启用'}
                </button>
                <button type="button" className="ghost" onClick={() => startEditNpc(card)}>
                  编辑
                </button>
                <button type="button" className="ghost danger-text" onClick={() => setPendingDeleteNpc(card)}>
                  删除
                </button>
              </div>
            </li>
          ))}
        </ul>

        {editingNpcId ? (
          <div className="rp-npc-form">
            <h4>{editingNpcId === 'new' ? '新增 NPC' : '编辑 NPC'}</h4>
            <label>
              NPC名称
              <input
                type="text"
                value={npcForm.displayName}
                onChange={(event) => {
                  const nextDisplayName = event.target.value
                  setNpcForm((current) => ({ ...current, displayName: nextDisplayName }))
                  if (nextDisplayName.trim()) {
                    setNpcNameError(null)
                  }
                }}
                className={npcNameError ? 'rp-input-invalid' : undefined}
                placeholder="例如：店主阿杰"
              />
              {npcNameError ? <p className="rp-field-error">{npcNameError}</p> : null}
            </label>
            <label>
              System Prompt
              <textarea
                value={npcForm.systemPrompt}
                onChange={(event) => setNpcForm((current) => ({ ...current, systemPrompt: event.target.value }))}
                rows={4}
                placeholder="可选：用于描述 NPC 设定"
              />
            </label>
            <label>
              模型
              <select
                value={npcForm.model}
                onChange={(event) => setNpcForm((current) => ({ ...current, model: event.target.value }))}
                disabled={enabledModelOptions.length === 0}
              >
                {enabledModelOptions.length === 0 ? <option value="">请先去模型库启用模型</option> : <option value="">未指定（按NPC调用时决定）</option>}
                {enabledModelOptions.map((model) => (
                  <option key={model.id} value={model.id}>{model.label}</option>
                ))}
              </select>
            </label>
            {!editingModelEnabled && npcForm.model.trim() ? (
              <p className="rp-model-warning">当前：{npcForm.model.trim()}（未启用）</p>
            ) : null}
            {enabledModelOptions.length === 0 ? (
              <div className="rp-model-empty-hint">
                <p className="rp-dashboard-helper">请先去模型库启用模型</p>
                <button type="button" className="ghost" onClick={() => navigate('/settings')}>
                  前往模型库
                </button>
              </div>
            ) : null}
            <div className="rp-npc-form-grid">
              <label>
                temperature
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="2"
                  value={npcForm.temperature}
                  onChange={(event) => setNpcForm((current) => ({ ...current, temperature: event.target.value }))}
                  placeholder="可选"
                />
              </label>
              <label>
                top_p
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="1"
                  value={npcForm.topP}
                  onChange={(event) => setNpcForm((current) => ({ ...current, topP: event.target.value }))}
                  placeholder="可选"
                />
              </label>
            </div>
            <label>
              API Base URL
              <input
                type="url"
                value={npcForm.apiBaseUrl}
                onChange={(event) => setNpcForm((current) => ({ ...current, apiBaseUrl: event.target.value }))}
                placeholder="可选"
              />
            </label>
            <label className="rp-npc-enabled-toggle">
              <input
                type="checkbox"
                checked={npcForm.enabled}
                onChange={(event) => setNpcForm((current) => ({ ...current, enabled: event.target.checked }))}
              />
              启用
            </label>
            <div className="rp-npc-form-actions">
              <button type="button" className="ghost" onClick={() => {
                setEditingNpcId(null)
                setNpcNameError(null)
              }}>
                取消
              </button>
              <button type="button" className="primary" onClick={() => void handleSaveNpc()} disabled={savingNpc}>
                {savingNpc ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="rp-dashboard-section rp-context-section">
        <div className="rp-section-heading">
          <div>
            <h3 className="ui-title">来自聊天的上下文</h3>
            <p className="rp-dashboard-helper">普通聊天可以把关键消息引用到这个房间。这里保存原消息 ID，RP 回复时读取原内容，不要求重复复制。</p>
          </div>
        </div>
        {linkedChatLoading ? <p className="tips">正在读取引用消息…</p> : null}
        {!linkedChatLoading && linkedChatMessages.length === 0 ? <p className="tips">还没有聊天引用。在普通聊天消息的「•••」里选择「加入 RP 上下文」。</p> : null}
        <div className="rp-linked-chat-list">
          {linkedChatMessages.map((message) => (
            <article key={message.id} className="rp-linked-chat-item">
              <div><strong>{message.role === 'assistant' ? 'Veyr' : '咪咪'}</strong><small>{formatTime(message.createdAt)}</small></div>
              <p>{message.content.length > 500 ? `${message.content.slice(0, 500)}…` : message.content}</p>
              <button type="button" className="ghost" onClick={() => void handleRemoveLinkedChatMessage(message.id)}>移出本房间</button>
            </article>
          ))}
        </div>
      </section>

      <section className="rp-dashboard-section rp-context-section">
        <div className="rp-section-heading">
          <div>
            <h3 className="ui-title">固定资料库上下文</h3>
            <p className="rp-dashboard-helper">
              最多固定 {RP_PINNED_LIBRARY_MAX} 个已经解析的文件。NPC 每轮都会自动读取每个文件开头 {RP_PINNED_LIBRARY_PREVIEW_CHUNKS} 个 chunk（每文件最多 {RP_PINNED_LIBRARY_PREVIEW_CHARS} 字符），避免依赖模型临时决定是否搜索。
            </p>
          </div>
          <span className="rp-dashboard-helper">已固定 {pinnedLibraryFileIds.length} / {RP_PINNED_LIBRARY_MAX}</span>
        </div>
        {libraryNotice ? <p className="tips">{libraryNotice}</p> : null}
        {libraryLoading ? <p className="tips">正在读取资料库…</p> : null}
        {!libraryLoading && libraryFiles.length === 0 ? <p className="tips">资料库里还没有可固定的文件。</p> : null}
        <div className="rp-tool-grid">
          {libraryFiles.map((file) => {
            const selected = pinnedLibraryFileIds.includes(file.id)
            const readable = (file.parseStatus === 'ready' || file.parseStatus === 'partial') && file.chunkCount > 0
            const disabled = !selected && (!readable || pinnedLibraryFileIds.length >= RP_PINNED_LIBRARY_MAX)
            return (
              <label key={file.id} className={`rp-tool-item${selected ? ' is-active' : ''}`}>
                <input
                  type="checkbox"
                  checked={selected}
                  disabled={disabled}
                  onChange={() => void handleTogglePinnedLibraryFile(file.id)}
                />
                <span>
                  <strong>{file.fileName}</strong>
                  <small>
                    {selected
                      ? '已固定'
                      : readable
                        ? `${file.parseStatus} · ${file.chunkCount} chunks`
                        : `${file.parseStatus} · 暂不可固定`}
                  </small>
                </span>
              </label>
            )
          })}
        </div>
        <p className="rp-dashboard-helper">
          房间开启工具调用时，固定资料库会自动暴露 library_read / library_search / library_neighbors，供角色在需要时继续读取更深内容；关闭工具时，固定的开头摘录仍会照常进入上下文。
        </p>
      </section>

      <section className="rp-dashboard-section rp-context-section">
        <div className="rp-section-heading">
          <div>
            <h3 className="ui-title">文风与 Skills</h3>
            <p className="rp-dashboard-helper">从同一套 Skill Library 复用文风、写作规则和 RP 约束。导入后会直接启用到这个房间。</p>
          </div>
          <div className="rp-section-actions">
            <label
              className={`primary rp-native-file-trigger${skillSaving ? ' is-disabled' : ''}`}
              aria-disabled={skillSaving}
            >
              {skillSaving ? '导入中…' : '导入文风 / Skill 文件'}
              <input
                ref={skillImportRef}
                type="file"
                accept=".txt,.md,.json,text/plain,text/markdown,application/json"
                className="rp-native-file-input"
                disabled={skillSaving}
                aria-label="导入本地文风或 Skill 文件"
                onChange={(event) => void handleImportRpSkill(event.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        </div>
        {skillNotice ? <p className="tips">{skillNotice}</p> : null}
        {skillLoading ? <p className="tips">正在读取 Skill Library…</p> : null}
        {!skillLoading && skillTemplates.length === 0 ? <p className="tips">还没有 Skill。可以直接导入 .txt / .md / .json。</p> : null}
        <div className="rp-skill-grid">
          {skillTemplates.map((skill) => {
            const enabled = selectedSkillNames.includes(skill.name)
            return (
              <button
                key={skill.id}
                type="button"
                className={`rp-skill-chip${enabled ? ' is-active' : ''}`}
                disabled={skillSaving}
                onClick={() => void handleToggleRpSkill(skill.name)}
              >
                <span>{enabled ? '✓ ' : ''}{skill.name.replace(/^skill_/, '')}</span>
                <small>v{skill.version}</small>
              </button>
            )
          })}
        </div>
      </section>

      <section className="rp-dashboard-section rp-context-section">
        <div className="rp-section-heading">
          <div>
            <h3 className="ui-title">工具</h3>
            <p className="rp-dashboard-helper">RP 可以复用聊天已经接好的 MCP 工具。只把勾选的工具暴露给角色模型；不支持 tools 的模型仍可继续普通 RP。</p>
          </div>
          <button type="button" className={rpToolsEnabled ? 'primary' : 'ghost'} onClick={() => void handleToggleRpTools()}>
            {rpToolsEnabled ? '工具已开启' : '开启工具调用'}
          </button>
        </div>
        {toolLoading ? <p className="tips">正在读取工具列表…</p> : null}
        {!toolLoading && availableTools.length === 0 ? <p className="tips">暂时没有发现可用工具；房间仍可正常 RP。</p> : null}
        <div className="rp-tool-grid">
          {availableTools.map((tool) => {
            const pinnedLibraryTool = pinnedLibraryFileIds.length > 0 && RP_LIBRARY_TOOL_NAMES.has(tool.function.name)
            const selected = selectedToolNames.includes(tool.function.name) || pinnedLibraryTool
            return (
              <label key={tool.function.name} className={`rp-tool-item${selected ? ' is-active' : ''}`}>
                <input
                  type="checkbox"
                  checked={selected}
                  disabled={pinnedLibraryTool}
                  onChange={() => void handleToggleRpToolName(tool.function.name)}
                />
                <span>
                  <strong>{tool.function.name}</strong>
                  <small>{pinnedLibraryTool ? '固定资料库自动启用' : tool.function.description || '工具'}</small>
                </span>
              </label>
            )
          })}
        </div>
      </section>

      <section className="rp-dashboard-section">
        <h3 className="ui-title">世界书</h3>
        <p className="rp-dashboard-helper">房间级全量注入文本</p>
        <textarea
          value={worldbookTextInput}
          onChange={(event) => setWorldbookTextInput(event.target.value)}
          rows={8}
          placeholder="在这里输入世界书内容…"
        />
        <button type="button" className="primary" onClick={() => void handleSaveWorldbook()} disabled={savingWorldbook}>
          {savingWorldbook ? '保存中…' : '保存'}
        </button>
      </section>

      <section className="rp-dashboard-section">
        <h3 className="ui-title">导出</h3>
        <p className="rp-dashboard-helper">仅导出 speaker(role) + 纯文本内容。</p>
        <button type="button" className="primary" onClick={handleExportMessages}>
          导出
        </button>
      </section>
    </>
  )

  const rpSummaryBoundaryIndex = rpSummaryBoundaryMessageId ? messages.findIndex((message) => message.id === rpSummaryBoundaryMessageId) : -1
  const rpCompressedHistory = rpSummaryBoundaryIndex >= 0 ? messages.slice(0, rpSummaryBoundaryIndex + 1) : []
  const rpCurrentHistory = rpSummaryBoundaryIndex >= 0 ? messages.slice(rpSummaryBoundaryIndex + 1) : messages
  const rpVisibleOldHistory = rpOldHistoryExpanded ? rpCompressedHistory.slice(Math.max(0, rpCompressedHistory.length - rpOldHistoryVisibleCount)) : []
  const rpTimelineMessages = rpOldHistoryExpanded ? [...rpVisibleOldHistory, ...rpCurrentHistory] : rpCurrentHistory
  const rpVisibleOldIds = new Set(rpVisibleOldHistory.map((message) => message.id))
  const rpCurrentStartId = rpCurrentHistory[0]?.id ?? null

  return (
    <div className={`rp-room-page ${isDashboardPage ? 'rp-room-dashboard-page chat-polka-dots' : 'rp-room-chat-page chat-polka-dots'}`}>
      <header className={`rp-room-header ${!isDashboardPage ? 'chat-header top-nav' : 'top-nav rp-room-header-dashboard'}`}>
        <button
          type="button"
          className="ghost"
          onClick={() => navigate(isDashboardPage ? `/rp/${room.id}` : '/rp')}
        >
          {isDashboardPage ? '返回房间' : '返回房间列表'}
        </button>
        <h1 className="ui-title">{room.title?.trim() || '新房间'}</h1>
        <div className="rp-room-header-slot">
          {!isDashboardPage ? (
            <button
              type="button"
              className="ghost rp-dashboard-open-btn"
              onClick={() => navigate(`/rp/${room.id}/dashboard`)}
            >
              仪表盘
            </button>
          ) : null}
        </div>
      </header>

      <div className={`rp-room-body ${isDashboardPage ? 'rp-room-body-dashboard' : ''}`}>
        {isDashboardPage ? (
          <main className="rp-dashboard-page" aria-label="RP 仪表盘页面">
            {notice ? <p className="tips">{notice}</p> : null}
            {error ? <p className="error">{error}</p> : null}
            {dashboardContent}
          </main>
        ) : (
          <section className="rp-room-main">
            <section className="chat-messages glass-panel rp-room-timeline">
              {notice ? <p className="tips">{notice}</p> : null}
              {error ? <p className="error">{error}</p> : null}

              {messagesLoading ? <p className="tips">时间线加载中…</p> : null}
              {!messagesLoading && messages.length === 0 ? (
                <div className="empty-state"><p>还没有消息，先说点什么吧。</p></div>
              ) : null}

              {!messagesLoading && rpSummaryText.trim() && rpCompressedHistory.length > 0 ? (
                <article className="rp-inline-summary">
                  <div className="rp-inline-summary__head"><strong>剧情摘要</strong><span>已压缩 {rpCompressedHistory.length} 条消息</span></div>
                  <div className="assistant-markdown"><MarkdownRenderer content={rpSummaryText.trim()} /></div>
                  <button type="button" className="ghost rp-inline-summary__toggle" onClick={() => { setRpOldHistoryExpanded((current) => !current); setRpOldHistoryVisibleCount(RP_HISTORY_REVEAL_STEP) }}>
                    {rpOldHistoryExpanded ? '收起旧聊天' : '展开这段旧聊天'}
                  </button>
                </article>
              ) : null}

              {rpOldHistoryExpanded && rpCompressedHistory.length > rpVisibleOldHistory.length ? (
                <button type="button" className="ghost rp-load-old-history" onClick={() => setRpOldHistoryVisibleCount((current) => Math.min(rpCompressedHistory.length, current + RP_HISTORY_REVEAL_STEP))}>
                  加载更早 {Math.min(RP_HISTORY_REVEAL_STEP, rpCompressedHistory.length - rpVisibleOldHistory.length)} 条
                </button>
              ) : null}

              {rpOldHistoryExpanded && rpVisibleOldHistory.length > 0 ? <div className="rp-history-label">以下是这个摘要对应的旧聊天原文</div> : null}

              {rpTimelineMessages.map((message) => {
                const isPlayer = message.role === playerName
                const isNarration = message.role === '旁白' || message.meta?.kind === 'narration'
                return (
                  <div key={message.id} id={`rp-message-${message.id}`} className={`message ${isNarration ? 'narration' : isPlayer ? 'out' : 'in'} ${rpVisibleOldIds.has(message.id) ? 'rp-history-original' : ''}`}>
                    {rpOldHistoryExpanded && rpCurrentStartId === message.id && rpVisibleOldHistory.length > 0 ? <div className="rp-history-divider">摘要范围结束 · 以下是当前剧情</div> : null}
                    <div className="bubble">
                      <p className="rp-speaker">{isNarration ? '旁白' : message.role}</p>
                      <ReplyQuoteStack
                        quotes={normalizeReplyQuotes(message.meta?.replyQuotes)}
                        onJump={jumpToReplyTarget}
                      />
                      {isNarration || isPlayer ? (
                        <p>{stripSpeakerPrefix(message.content)}</p>
                      ) : (
                        <>
                          {(() => {
                            const reasoningText = readReasoningText(message.meta).trim()
                            return reasoningText ? <ReasoningPanel reasoning={reasoningText} /> : null
                          })()}
                          <div className="assistant-markdown">
                            <MarkdownRenderer content={stripSpeakerPrefix(message.content)} />
                          </div>
                        </>
                      )}
                    </div>
                    <div className="bubble-meta">
                      <span className="timestamp">{formatTime(message.createdAt)}</span>
                      {(() => {
                        const sibling = getRpSiblingState(allMessages, message.id)
                        return sibling.count > 1 ? (
                          <span className="rp-branch-nav" aria-label="RP 分支切换">
                            <button
                              type="button"
                              className="ghost rp-branch-nav-button"
                              disabled={!sibling.canPrevious || sending || triggeringNpcReply}
                              onClick={() => void handleSwitchRpSibling(message, -1)}
                              aria-label="上一个分支"
                            >
                              ‹
                            </button>
                            <span>{sibling.index + 1}/{sibling.count}</span>
                            <button
                              type="button"
                              className="ghost rp-branch-nav-button"
                              disabled={!sibling.canNext || sending || triggeringNpcReply}
                              onClick={() => void handleSwitchRpSibling(message, 1)}
                              aria-label="下一个分支"
                            >
                              ›
                            </button>
                          </span>
                        ) : null
                      })()}
                      <div className="message-actions">
                        <div className="rp-message-actions-menu">
                          <button
                            type="button"
                            className="ghost action-trigger"
                            aria-expanded={openActionsId === message.id}
                            aria-label={openActionsId === message.id ? '关闭操作菜单' : '打开操作菜单'}
                            ref={(element) => {
                              actionTriggerRefs.current[message.id] = element
                            }}
                            onClick={() =>
                              setOpenActionsId((current) =>
                                current === message.id ? null : message.id,
                              )
                            }
                            disabled={Boolean(deletingMessageId)}
                          >
                            •••
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
              <div ref={timelineBottomRef} />
            </section>

            {branchEditingMessage ? (
              <form
                className="glass-panel rp-branch-editor"
                onSubmit={(event) => {
                  event.preventDefault()
                  void handleCreateEditedBranch()
                }}
              >
                <strong>编辑并从此处分支</strong>
                <span className="tips">原时间线会保留，新内容成为同一父消息的兄弟分支。</span>
                <textarea
                  className="textarea-glass"
                  rows={4}
                  value={branchEditText}
                  onChange={(event) => setBranchEditText(event.target.value)}
                  disabled={sending || triggeringNpcReply}
                />
                <div className="rp-branch-editor-actions">
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      setBranchEditingMessage(null)
                      setBranchEditText('')
                    }}
                  >
                    取消
                  </button>
                  <button type="submit" className="btn-primary" disabled={sending || triggeringNpcReply}>
                    建立分支
                  </button>
                </div>
              </form>
            ) : null}

            <form
              className="chat-composer rp-chat-composer"
              onSubmit={(event) => {
                event.preventDefault()
                void handleSend('player')
              }}
            >
              <ReplyQuoteStack
                quotes={replyQuotes}
                className="reply-quote-stack--composer"
                onJump={jumpToReplyTarget}
                onRemove={(messageId) => setReplyQuotes((current) => current.filter((quote) => quote.messageId !== messageId))}
              />
              <div className="composer-toolbar rp-trigger-row" aria-label="NPC 选择区域">
                <label htmlFor="rp-npc-selector">选择NPC</label>
                <select
                  id="rp-npc-selector"
                  value={selectedNpcId}
                  disabled={enabledNpcCards.length === 0 || triggeringNpcReply}
                  onChange={(event) => setSelectedNpcId(event.target.value)}
                >
                  {enabledNpcCards.length === 0 ? <option value="">暂无可用NPC</option> : <option value="">请选择 NPC</option>}
                  {enabledNpcCards.map((card) => (
                    <option key={card.id} value={card.id}>{card.displayName}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void handleTriggerNpcReply()}
                  disabled={!selectedNpcCard || !selectedNpcCard.enabled || triggeringNpcReply}
                >
                  {triggeringNpcReply ? '触发中…' : '触发发言'}
                </button>
                <span className="rp-reasoning-toggle" aria-live="polite">
                  思考链：{rpReasoningEnabled ? '全局已开启' : '全局已关闭'}
                </span>
              </div>
              <div className="composer-row">
                <textarea
                  ref={textareaRef}
                  className="textarea-glass"
                  placeholder="输入消息内容"
                  rows={1}
                  value={draft}
                  disabled={triggeringNpcReply}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) {
                      return
                    }
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                      event.preventDefault()
                      void handleSend('player')
                    }
                  }}
                />
                <button type="submit" className="btn-primary" disabled={sending || triggeringNpcReply}>
                  {sending ? '发送中…' : '发送'}
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void handleSend('narration')}
                  disabled={sending || triggeringNpcReply}
                >
                  旁白
                </button>
              </div>
            </form>
          </section>
        )}
      </div>

      {openActionsId && actionsMenuPosition
        ? createPortal(
            <div
              className="actions-menu actions-menu-portal"
              role="menu"
              style={{ top: actionsMenuPosition.top, left: actionsMenuPosition.left }}
              ref={actionsMenuRef}
            >
              {(() => {
                const message = messages.find((item) => item.id === openActionsId)
                if (!message) {
                  return null
                }
                return (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void handleCopyMessage(message)
                        setOpenActionsId(null)
                      }}
                    >
                      复制
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => addMessageReplyQuote(message)}
                    >
                      引用回复
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => discussRpMessageInChat(message)}
                    >
                      去聊天讨论
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setFileArtifact({ name: `${room.title || 'RP'}-${message.role}`, content: stripSpeakerPrefix(message.content).trim() })
                        setOpenActionsId(null)
                      }}
                    >
                      保存为文件
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => startBranchEdit(message)}
                    >
                      编辑并分支
                    </button>
                    {findNpcCardForMessage(message) ? (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={triggeringNpcReply || sending}
                        onClick={() => void handleRegenerateNpcMessage(message)}
                      >
                        重新生成
                      </button>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setPendingDelete(message)
                        setOpenActionsId(null)
                      }}
                    >
                      删除
                    </button>
                  </>
                )
              })()}
            </div>,
            document.body,
          )
        : null}

      <FileArtifactDialog open={fileArtifact !== null} initialName={fileArtifact?.name ?? 'RP-片段'} initialContent={fileArtifact?.content ?? ''} title="保存 RP 片段为文件" onClose={() => setFileArtifact(null)} />

      <ConfirmDialog
        open={pendingDelete !== null}
        title="确认删除？"
        description="删除后无法恢复。"
        cancelLabel="取消"
        confirmLabel="删除"
        confirmDisabled={Boolean(deletingMessageId)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
      />

      <ConfirmDialog
        open={pendingDeleteNpc !== null}
        title="确认删除？"
        description="删除后无法恢复。"
        cancelLabel="取消"
        confirmLabel="删除"
        confirmDisabled={Boolean(deletingNpcId)}
        onCancel={() => setPendingDeleteNpc(null)}
        onConfirm={handleConfirmDeleteNpc}
      />
    </div>
  )
}

export default RpRoomPage
