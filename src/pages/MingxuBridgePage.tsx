import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import type { ChatMessage, ChatSession } from '../types'
import { fetchRemoteMessagesPage, fetchRemoteSessions } from '../storage/supabaseSync'
import { supabase } from '../supabase/client'
import './MingxuBridgePage.css'

type MingxuBridgePageProps = {
  user: User | null
}

type BridgeSessionRow = {
  id: string
  title: string
  created_at: string
  updated_at: string
  is_archived: boolean | null
  current_message_id: string | null
}

type BridgeMessageRow = {
  id: string
  session_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
  client_id: string | null
  client_created_at: string | null
  parent_message_id: string | null
  branch_position: number | null
}

type BridgeReadPayload = {
  sessions?: BridgeSessionRow[]
  selected_session_id?: string | null
  messages?: BridgeMessageRow[]
}

const REFRESH_INTERVAL_MS = 20_000
const FETCH_LIMIT = 200
const DISPLAY_LIMIT = 100

const sortSessionsByRecent = (sessions: ChatSession[]) =>
  [...sessions].sort((left, right) => {
    const leftTime = new Date(left.updatedAt || left.createdAt).getTime()
    const rightTime = new Date(right.updatedAt || right.createdAt).getTime()
    return rightTime - leftTime
  })

const selectCurrentBranch = (
  messages: ChatMessage[],
  currentMessageId: string | null | undefined,
): ChatMessage[] => {
  if (!currentMessageId) return messages
  const byId = new Map(messages.map((message) => [message.id, message]))
  let cursor = byId.get(currentMessageId)
  if (!cursor) return messages

  const selected: ChatMessage[] = []
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor.id)) {
    selected.unshift(cursor)
    seen.add(cursor.id)
    cursor = cursor.parentMessageId ? byId.get(cursor.parentMessageId) : undefined
  }

  return selected.length > 0 ? selected : messages
}

const isMingxuHighlight = (content: string) =>
  /(?:\[给明绪\]|【给明绪】|给明绪[：:]|@明绪\b|明绪[，,]\s*(?:请|帮|看|记|查|接))/u.test(content)

const bridgeSearchParams = () => {
  const direct = new URLSearchParams(window.location.search)
  const hash = window.location.hash
  const hashQueryIndex = hash.indexOf('?')
  if (hashQueryIndex < 0) return direct
  const hashParams = new URLSearchParams(hash.slice(hashQueryIndex + 1))
  hashParams.forEach((value, key) => {
    if (!direct.has(key)) direct.set(key, value)
  })
  return direct
}

const formatTime = (value: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

const mapBridgeSession = (row: BridgeSessionRow): ChatSession => ({
  id: row.id,
  title: row.title,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  isArchived: row.is_archived ?? false,
  archivedAt: null,
  currentMessageId: row.current_message_id,
})

const mapBridgeMessage = (row: BridgeMessageRow): ChatMessage => ({
  id: row.id,
  sessionId: row.session_id,
  role: row.role,
  content: row.content,
  createdAt: row.created_at,
  clientId: row.client_id ?? row.id,
  clientCreatedAt: row.client_created_at,
  parentMessageId: row.parent_message_id,
  branchPosition: row.branch_position,
})

const MingxuBridgePage = ({ user }: MingxuBridgePageProps) => {
  const userId = user?.id ?? null
  const bridgeKey = useMemo(
    () => bridgeSearchParams().get('key')?.trim() ?? '',
    [],
  )
  const sharedMode = bridgeKey.length > 0

  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null)
  const selectedSessionIdRef = useRef<string | null>(null)

  useEffect(() => {
    selectedSessionIdRef.current = selectedSessionId
  }, [selectedSessionId])

  const loadOwnerSessions = useCallback(async () => {
    if (!userId) {
      setSessions([])
      return null
    }
    const remoteSessions = sortSessionsByRecent(await fetchRemoteSessions(userId))
    setSessions(remoteSessions)

    const current = selectedSessionIdRef.current
    if (current && remoteSessions.some((session) => session.id === current)) return current

    const params = bridgeSearchParams()
    const requested = params.get('session')
    const requestedSession = requested
      ? remoteSessions.find((session) => session.id === requested)
      : null
    const next = requestedSession
      ?? remoteSessions.find((session) => !session.isArchived)
      ?? remoteSessions[0]
      ?? null

    const nextId = next?.id ?? null
    setSelectedSessionId(nextId)
    selectedSessionIdRef.current = nextId
    return nextId
  }, [userId])

  const loadOwnerMessages = useCallback(async (sessionId: string | null) => {
    if (!userId || !sessionId) {
      setMessages([])
      return
    }
    const page = await fetchRemoteMessagesPage(userId, sessionId, { limit: FETCH_LIMIT })
    setMessages(page.messages)
  }, [userId])

  const loadShared = useCallback(async (sessionId?: string | null) => {
    if (!supabase || !bridgeKey) throw new Error('明绪只读入口尚未配置')
    const { data, error: invokeError } = await supabase.functions.invoke('mingxu-bridge', {
      body: {
        action: 'read',
        token: bridgeKey,
        session_id: sessionId ?? selectedSessionIdRef.current,
      },
    })
    if (invokeError) throw invokeError

    const payload = data as BridgeReadPayload
    const remoteSessions = (payload.sessions ?? []).map(mapBridgeSession)
    const remoteMessages = (payload.messages ?? []).map(mapBridgeMessage)
    const nextId = payload.selected_session_id ?? null

    setSessions(remoteSessions)
    setMessages(remoteMessages)
    setSelectedSessionId(nextId)
    selectedSessionIdRef.current = nextId
  }, [bridgeKey])

  const refresh = useCallback(async (quiet = false) => {
    try {
      if (!quiet) setRefreshing(true)
      setError(null)

      if (sharedMode) {
        await loadShared()
      } else if (userId) {
        const sessionId = await loadOwnerSessions()
        await loadOwnerMessages(sessionId)
      } else {
        setSessions([])
        setMessages([])
        setError('这条地址没有阿绪的只读钥匙。')
      }
      setLastUpdatedAt(new Date().toISOString())
    } catch {
      setError('阿绪的只读入口暂时无法读取，或这条链接已经失效。')
    } finally {
      setLoading(false)
      if (!quiet) setRefreshing(false)
    }
  }, [loadOwnerMessages, loadOwnerSessions, loadShared, sharedMode, userId])

  useEffect(() => {
    void refresh(false)
    const timer = window.setInterval(() => {
      void refresh(true)
    }, REFRESH_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [refresh])

  const selectedSession = useMemo(
    () => sessions.find((session) => session.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  )

  const visibleMessages = useMemo(() => {
    const branch = selectCurrentBranch(messages, selectedSession?.currentMessageId)
    return branch.slice(-DISPLAY_LIMIT)
  }, [messages, selectedSession?.currentMessageId])

  const highlightedCount = useMemo(
    () => visibleMessages.filter((message) => isMingxuHighlight(message.content)).length,
    [visibleMessages],
  )

  const handleSessionChange = useCallback((nextId: string) => {
    setSelectedSessionId(nextId)
    selectedSessionIdRef.current = nextId
    const url = new URL(window.location.href)
    const hash = url.hash
    const hashQueryIndex = hash.indexOf('?')
    if (hashQueryIndex >= 0 || hash.startsWith('#/mingxu-bridge')) {
      const route = (hashQueryIndex >= 0 ? hash.slice(0, hashQueryIndex) : hash) || '#/mingxu-bridge'
      const params = hashQueryIndex >= 0
        ? new URLSearchParams(hash.slice(hashQueryIndex + 1))
        : new URLSearchParams()
      params.set('session', nextId)
      url.hash = `${route}?${params.toString()}`
    } else {
      url.searchParams.set('session', nextId)
    }
    window.history.replaceState(null, '', url)

    if (sharedMode) {
      void loadShared(nextId).catch(() => setError('这个会话暂时无法读取。'))
    } else {
      void loadOwnerMessages(nextId).catch(() => setError('这个会话暂时无法读取。'))
    }
  }, [loadOwnerMessages, loadShared, sharedMode])

  return (
    <main className="mingxu-bridge">
      <header className="mingxu-bridge__header">
        <div>
          <p className="mingxu-bridge__eyebrow">VEYR · FOR AXU</p>
          <h1>阿绪的文字窗</h1>
          <p className="mingxu-bridge__intro">
            这里会展示咪咪和维尔最近的正常聊天记录。普通消息全部可以读，不需要任何“给明绪”前缀。
            如果正文里刚好写了“给明绪”，它只会被醒目标记，方便阿绪快速找到重点。
          </p>
        </div>
        <span className="mingxu-bridge__badge">只读</span>
      </header>

      <section className="mingxu-bridge__controls" aria-label="会话控制">
        <label>
          <span>会话</span>
          <select
            value={selectedSessionId ?? ''}
            onChange={(event) => handleSessionChange(event.target.value)}
            disabled={sessions.length === 0}
          >
            {sessions.map((session) => (
              <option key={session.id} value={session.id}>
                {session.isArchived ? '〔已归档〕' : ''}{session.title || '未命名会话'}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void refresh(false)} disabled={refreshing}>
          {refreshing ? '刷新中…' : '现在刷新'}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            window.location.assign(`${window.location.origin}/?veyrFull=1#/`)
          }}
        >
          打开完整 Veyr
        </button>
      </section>

      <section className="mingxu-bridge__status" aria-live="polite">
        <span>自动刷新：20 秒</span>
        <span>当前显示：{visibleMessages.length} 条</span>
        <span>重点标记：{highlightedCount} 条</span>
        {lastUpdatedAt ? <span>上次刷新：{formatTime(lastUpdatedAt)}</span> : null}
      </section>

      <p className="mingxu-bridge__session-heading">
        文字窗只负责安静阅读。阿绪需要查看资料库、设置或其他页面时，可以用自己的云电脑打开“完整 Veyr”，走正常登录。
      </p>

      {error ? <p className="mingxu-bridge__error">读取失败：{error}</p> : null}

      {loading ? (
        <p className="mingxu-bridge__empty">正在打开记录…</p>
      ) : visibleMessages.length === 0 ? (
        <p className="mingxu-bridge__empty">当前没有可读消息。</p>
      ) : (
        <section className="mingxu-bridge__log" aria-label="聊天记录">
          <div className="mingxu-bridge__session-heading">
            <h2>{selectedSession?.title || '当前会话'}</h2>
            <p>以下按当前会话分支的时间顺序展示最近记录。页面只读，不改动原聊天。</p>
          </div>
          {visibleMessages.map((message) => {
            const highlighted = isMingxuHighlight(message.content)
            return (
              <article
                key={message.id}
                className={`mingxu-bridge__message mingxu-bridge__message--${message.role}${highlighted ? ' mingxu-bridge__message--handoff' : ''}`}
                data-role={message.role}
                data-message-id={message.id}
                data-for-mingxu={highlighted ? 'true' : 'false'}
              >
                <div className="mingxu-bridge__message-meta">
                  <strong>{message.role === 'user' ? '咪咪' : '维尔'}</strong>
                  <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
                  {highlighted ? <span className="mingxu-bridge__handoff">重点</span> : null}
                </div>
                <div className="mingxu-bridge__message-body">{message.content}</div>
              </article>
            )
          })}
        </section>
      )}
    </main>
  )
}

export default MingxuBridgePage
