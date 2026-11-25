import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import type { ChatMessage, ChatSession, ChatTimelineItem, LetterEntry } from '../types'
import ConfirmDialog from '../components/ConfirmDialog'
import MarkdownRenderer from '../components/MarkdownRenderer'
import ChatAssetGallery from '../components/ChatAssetGallery'
import { uploadChatAsset, type ChatAsset } from '../storage/chatAssets'
import ReasoningPanel from '../components/ReasoningPanel'
import { fetchLettersByConversation } from '../storage/supabaseSync'
import { useTtsPlayback } from '../hooks/useTtsPlayback'
import './ChatPage.css'

export type ChatInjectionOptions = {
  memoEnabled?: boolean
  timelineEnabled?: boolean
  toolsEnabled?: boolean
  attachmentIds?: string[]
  referenceAssetIds?: string[]
}

export type ChatPageProps = {
  session: ChatSession
  messages: ChatMessage[]
  hasOlderMessages?: boolean
  loadingOlderMessages?: boolean
  onLoadOlderMessages?: () => Promise<void>
  theme?: 'ios' | 'pixel'
  onOpenDrawer: () => void
  onSendMessage: (text: string, options?: ChatInjectionOptions) => Promise<void>
  onBranchFromMessage: (messageId: string, nextContent: string) => Promise<void>
  onSwitchBranch: (messageId: string, direction: -1 | 1) => Promise<void>
  onDeleteMessage: (messageId: string) => void | Promise<void>
  isStreaming: boolean
  onStopStreaming: () => void
  enabledModels: string[]
  defaultModel: string
  onSelectModel: (model: string | null) => void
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

const normalizeMessageSortTime = (message: ChatMessage) => message.clientCreatedAt ?? message.createdAt

const buildLetterPreview = (content: string) => {
  const compact = content.replace(/\s+/g, ' ').trim()
  if (compact.length <= 50) {
    return compact
  }
  return `${compact.slice(0, 50)}…`
}

const MESSAGE_ACTIONS_MENU_WIDTH = 140
const MESSAGE_ACTIONS_MENU_HEIGHT = 220
const VIEWPORT_MARGIN = 12
const POPOVER_GAP = 6

const ChatPage = ({
  session,
  messages,
  hasOlderMessages = false,
  loadingOlderMessages = false,
  onLoadOlderMessages,
  theme = 'ios',
  onOpenDrawer,
  onSendMessage,
  onBranchFromMessage,
  onSwitchBranch,
  onDeleteMessage,
  isStreaming,
  onStopStreaming,
  enabledModels,
  defaultModel,
  onSelectModel,
  defaultReasoning,
  onSelectReasoning,
  user,
  onReturnToGame,
}: ChatPageProps) => {
  const [draft, setDraft] = useState('')
  const [pendingAssets, setPendingAssets] = useState<ChatAsset[]>([])
  const [referenceAssets, setReferenceAssets] = useState<ChatAsset[]>([])
  const [assetUploading, setAssetUploading] = useState(false)
  const assetInputRef = useRef<HTMLInputElement | null>(null)
  const [memoToggle, setMemoToggle] = useState(false)
  const [timelineToggle, setTimelineToggle] = useState(false)
  const [toolsToggle, setToolsToggle] = useState(false)
  const [openActionsId, setOpenActionsId] = useState<string | null>(null)
  const [actionsMenuPosition, setActionsMenuPosition] = useState<{ top: number; left: number } | null>(null)
  const [openHeaderMenu, setOpenHeaderMenu] = useState(false)
  const [headerMenuPosition, setHeaderMenuPosition] = useState({ top: 0, right: 0 })
  const [openInjectionMenu, setOpenInjectionMenu] = useState(false)
  const [injectionMenuPosition, setInjectionMenuPosition] = useState({ bottom: 0, left: 0 })
  const [pendingDelete, setPendingDelete] = useState<ChatMessage | null>(null)
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null)
  const [branchDraft, setBranchDraft] = useState('')
  const [branchSubmitting, setBranchSubmitting] = useState(false)
  const [letters, setLetters] = useState<LetterEntry[]>([])
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const actionsMenuRef = useRef<HTMLDivElement | null>(null)
  const actionTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const headerMenuRef = useRef<HTMLDivElement | null>(null)
  const headerMenuButtonRef = useRef<HTMLButtonElement | null>(null)
  const injectionMenuRef = useRef<HTMLDivElement | null>(null)
  const injectionButtonRef = useRef<HTMLButtonElement | null>(null)
  const { handleTtsClick, ttsStates, ttsTextLimit } = useTtsPlayback()
  const navigate = useNavigate()

  const submitDraft = async () => {
    const trimmed = draft.trim()
    if (!trimmed && pendingAssets.length === 0 && referenceAssets.length === 0) {
      return
    }
    const options: ChatInjectionOptions = {
      memoEnabled: memoToggle,
      timelineEnabled: timelineToggle,
      toolsEnabled: toolsToggle,
      attachmentIds: pendingAssets.map((asset) => asset.id),
      referenceAssetIds: referenceAssets.map((asset) => asset.id),
    }
    setMemoToggle(false)
    setTimelineToggle(false)
    setToolsToggle(false)
    await onSendMessage(trimmed || '（附件）', options)
    setDraft('')
    setPendingAssets([])
    setReferenceAssets([])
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
    }
  }

  const handleReferenceAsset = (asset: ChatAsset) => {
    setReferenceAssets((current) => current.some((item) => item.id === asset.id) ? current : [...current, asset])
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

  const handleDelete = (message: ChatMessage) => {
    setPendingDelete(message)
    setOpenActionsId(null)
  }

  const handleEditBranch = (message: ChatMessage) => {
    if (message.role !== 'user' || message.pending || isStreaming) {
      return
    }
    setEditingMessage(message)
    setBranchDraft(message.content)
    setOpenActionsId(null)
  }

  const handleConfirmBranch = async () => {
    if (!editingMessage || branchSubmitting) {
      return
    }
    const nextContent = branchDraft.trim()
    if (!nextContent) {
      return
    }
    setBranchSubmitting(true)
    try {
      await onBranchFromMessage(editingMessage.id, nextContent)
      setEditingMessage(null)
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

  const handleConfirmDelete = () => {
    if (!pendingDelete) {
      return
    }
    onDeleteMessage(pendingDelete.id)
    setPendingDelete(null)
  }

  const actionsLabel = useMemo(() => {
    return openActionsId ? '关闭操作菜单' : '打开操作菜单'
  }, [openActionsId])

  const injectionOptions = [
    { key: 'memo', label: '备忘录', active: memoToggle, toggle: () => setMemoToggle((current) => !current) },
    { key: 'timeline', label: '时间轴', active: timelineToggle, toggle: () => setTimelineToggle((current) => !current) },
    { key: 'tools', label: '工具', active: toolsToggle, toggle: () => setToolsToggle((current) => !current) },
  ] as const

  const activeInjectionCount = injectionOptions.filter((option) => option.active).length

  const handleInjectionSelect = (toggle: () => void) => {
    toggle()
    setOpenInjectionMenu(false)
  }

  const sessionOverride = session.overrideModel?.trim() || null
  const selectedModel = sessionOverride ?? defaultModel
  const hasOverride = Boolean(sessionOverride && sessionOverride !== defaultModel)
  const sessionOverrideReasoning = session.overrideReasoning ?? null
  const reasoningEnabled = sessionOverrideReasoning ?? defaultReasoning
  const reasoningHint = sessionOverrideReasoning === null ? '（默认）' : '（会话覆盖）'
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

  const timelineItems = useMemo<ChatTimelineItem[]>(() => {
    const messageItems: ChatTimelineItem[] = messages.map((message) => ({
      type: 'message',
      id: message.id,
      sortTime: normalizeMessageSortTime(message),
      message,
    }))
    const letterItems: ChatTimelineItem[] = letters.map((letter) => ({
      type: 'letter',
      id: letter.id,
      sortTime: letter.createdAt,
      letter,
    }))
    return [...messageItems, ...letterItems].sort((a, b) => {
      const primary = new Date(a.sortTime).getTime() - new Date(b.sortTime).getTime()
      if (primary !== 0) {
        return primary
      }
      if (a.type === 'message' && b.type === 'message') {
        return new Date(a.message.createdAt).getTime() - new Date(b.message.createdAt).getTime()
      }
      if (a.type === 'letter' && b.type === 'letter') {
        return new Date(a.letter.createdAt).getTime() - new Date(b.letter.createdAt).getTime()
      }
      return a.type === 'message' ? -1 : 1
    })
  }, [letters, messages])

  const latestTimelineKey = timelineItems.length > 0
    ? `${timelineItems[timelineItems.length - 1].type}:${timelineItems[timelineItems.length - 1].id}`
    : ''

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [latestTimelineKey])

  useEffect(() => {
    document.body.classList.add('chat-page-active')
    return () => {
      document.body.classList.remove('chat-page-active')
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
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/snacks')
                    }}
                  >
                    零食罐罐
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/syzygy')
                    }}
                  >
                    仓鼠观察日志
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/memory-vault')
                    }}
                  >
                    囤囤库
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/checkin')
                    }}
                  >
                    打卡
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenHeaderMenu(false)
                      navigate('/rp')
                    }}
                  >
                    跑跑滚轮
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
      <main className="chat-messages glass-panel">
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
            <p>暂无消息，开始聊点什么吧。</p>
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
            return (
              <div
                key={message.id}
                className={`message ${message.role === 'user' ? 'out' : 'in'}`}
              >
                <div className="bubble">
                  {(() => {
                    const reasoningText =
                      message.meta?.reasoning_text?.trim() ?? message.meta?.reasoning?.trim()
                    return reasoningText ? <ReasoningPanel reasoning={reasoningText} /> : null
                  })()}
                  {(() => {
                    const toolCalls = message.meta?.toolCalls
                    if (!toolCalls || toolCalls.length === 0) {
                      return null
                    }
                    const runningCount = toolCalls.filter((call) => call.status === 'running').length
                    const errorCount = toolCalls.filter((call) => call.status === 'error').length
                    const summaryText = runningCount > 0
                      ? `工具调用 ${toolCalls.length} 个 · 执行中…`
                      : errorCount > 0
                        ? `工具调用 ${toolCalls.length} 个 · ${errorCount} 个失败`
                        : `工具调用 ${toolCalls.length} 个 · 完成`
                    return (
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
                    )
                  })()}
                  {message.role === 'assistant' ? (
                    <div className="assistant-markdown">
                      <MarkdownRenderer content={message.content} />
                    </div>
                  ) : (
                    <p>{message.content}</p>
                  )}
                  {message.meta?.attachmentIds?.length ? (
                    <ChatAssetGallery assetIds={message.meta.attachmentIds} onReference={handleReferenceAsset} />
                  ) : null}
                  {message.meta?.referenceAssetIds?.length ? (
                    <div className="message-reference-assets">
                      {message.meta.referenceAssetIds.map((assetId) => (
                        <span key={assetId} className="message-reference-chip">引用图/文件 · {assetId.slice(0, 8)}</span>
                      ))}
                    </div>
                  ) : null}
                  {message.role === 'assistant' ? (() => {
                    const ttsState = ttsStates[message.id]
                    const isTooLongForTts = message.content.trim().length > ttsTextLimit
                    return (
                      <div className="message-footer">
                        {message.meta?.model ? (
                          <span className="model-tag">
                            {message.meta.model === 'mock-model' ? '模拟模型' : message.meta.model}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className={`message-tts-button${ttsState ? ` message-tts-button--${ttsState}` : ''}`}
                          onClick={() => void handleTtsClick(message.id, message.content)}
                          disabled={ttsState === 'loading' || isTooLongForTts}
                          aria-label={ttsState === 'playing' ? '暂停语音' : '播放语音'}
                          aria-pressed={ttsState === 'playing'}
                          title={isTooLongForTts ? '文本超过 2000 字符，无法生成语音' : '播放 Syzygy 回复'}
                        >
                          {ttsState === 'loading' ? (
                            <span className="message-tts-spinner" aria-hidden="true" />
                          ) : (
                            <span aria-hidden="true">{ttsState === 'playing' ? '🔊' : '🔈'}</span>
                          )}
                        </button>
                      </div>
                    )
                  })() : null}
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
              {messages.find((message) => message.id === openActionsId)?.role === 'user' ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isStreaming}
                  onClick={() => {
                    const targetMessage = messages.find((message) => message.id === openActionsId)
                    if (targetMessage) handleEditBranch(targetMessage)
                  }}
                >
                  编辑并分支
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
        {isStreaming ? (
          <div className="streaming-status">
            <span>生成中…</span>
            <button type="button" className="ghost stop-button" onClick={onStopStreaming}>
              停止生成
            </button>
          </div>
        ) : null}
        <div className="composer-toolbar">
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
              onChange={(event) => onSelectReasoning(event.target.checked)}
            />
            <span>思考链</span>
            <span className="toggle-hint">{reasoningHint}</span>
          </label>
        </div>
        <span className="model-hint">
          当前模型：{selectedModel}
          {hasOverride ? '（会话覆盖）' : '（默认）'}
        </span>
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
            ref={assetInputRef}
            type="file"
            multiple
            className="chat-asset-input"
            onChange={(event) => void handleAssetFiles(event.target.files)}
          />
          <button
            type="button"
            className="attachment-trigger"
            aria-label="添加图片或文件"
            title="添加图片或文件"
            disabled={assetUploading}
            onClick={() => assetInputRef.current?.click()}
          >
            {assetUploading ? '…' : '📎'}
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
              {injectionOptions.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={option.active}
                  className={`injection-menu__item${option.active ? ' injection-menu__item--active' : ''}`}
                  onClick={() => handleInjectionSelect(option.toggle)}
                >
                  <span className="injection-menu__label">{option.label}</span>
                  {option.active ? (
                    <span className="injection-menu__check" aria-hidden="true">
                      ✓
                    </span>
                  ) : null}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
      {editingMessage
        ? createPortal(
            <div className="branch-edit-backdrop" role="presentation">
              <section className="branch-edit-dialog glass-card" role="dialog" aria-modal="true" aria-label="编辑并建立分支">
                <h3>编辑并建立新分支</h3>
                <p>原消息和原回答会保留。确认后从这个位置建立另一条聊天路径。</p>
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
                      setBranchDraft('')
                    }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={branchSubmitting || !branchDraft.trim()}
                    onClick={() => void handleConfirmBranch()}
                  >
                    {branchSubmitting ? '建立中…' : '建立分支'}
                  </button>
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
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
