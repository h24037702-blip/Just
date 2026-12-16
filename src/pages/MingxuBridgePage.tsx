import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChatMessage, ChatSession } from '../types'
import { supabase } from '../supabase/client'
import './MingxuBridgePage.css'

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
const DISPLAY_LIMIT = 100

const isMingxuHandoff = (content: string) =>
  /(?:\[给明绪\]|【给明绪】|给明绪[：:]|@明绪\b|明绪[，,]\s*(?:请|帮|看|记|查|接))/u.test(content)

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

const invokeBridge = async (body: Record<string, unknown>): Promise<BridgeReadPayload> => {
  if (!supabase) throw new Error('Veyr 尚未配置 Supabase')
  const { data, error } = await supabase.functions.invoke('mingxu-bridge', { body })
  if (error) throw error
  return data as BridgeReadPayload
}

const MingxuBridgePage = () => {
  const bridgeKey = useMemo(
    () => new URLSearchParams(window.location.search).get('key')?.trim() ?? '',
    [],
  )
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

  const loadShared = useCallback(async (sessionId?: string | null) => {
    if (!bridgeKey) {
      setSessions([])
      setMessages([])
      setError('这条地址缺少明绪的只读钥匙。')
      setLoading(false)
      return
    }
    const data = await invokeBridge({
      action: 'read',
      token: bridgeKey,
      session_id: sessionId ?? selectedSessionIdRef.current,
    })
    const remoteSessions = (data.sessions ?? []).map(mapBridgeSession)
    const remoteMessages = (data.messages ?? []).map(mapBridgeMessage)
    setSessions(remoteSessions)
    setMessages(remoteMessages)
    const nextId = data.selected_session_id ?? null
    setSelectedSessionId(nextId)
    selectedSessionIdRef.current = nextId
    setLastUpdatedAt(new Date().toISOString())
  }, [bridgeKey])

  const refresh = useCallback(async (quiet = false) => {
    try {
      if (!quiet) setRefreshing(true)
      setError(null)
      await loadShared()
    } catch {
      setError('这条明绪链接已经失效，或暂时无法读取。')
    } finally {
      setLoading(false)
      if (!quiet) setRefreshing(false)
    }
  }, [loadShared])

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

  const handoffCount = useMemo(
    () => visibleMessages.filter((message) => isMingxuHandoff(message.content)).length,
    [visibleMessages],
  )

  const handleSessionChange = useCallback((nextId: string) => {
    setSelectedSessionId(nextId)
    selectedSessionIdRef.current = nextId
    const url = new URL(window.location.href)
    url.searchParams.set('session', nextId)
    window.history.replaceState(null, '', url)
    void loadShared(nextId).catch(() => {
      setError('这个会话暂时无法读取。')
    })
  }, [loadShared])

  return (
    <main className="mingxu-bridge">
      <header className="mingxu-bridge__header">
        <div>
          <p className="mingxu-bridge__eyebrow">VEYR · READ-ONLY</p>
          <h1>给明绪的只读页</h1>
          <p className="mingxu-bridge__intro">
            这里给明绪读取 Veyr 最近聊天。聊天正文只是记录；标成“给明绪”的内容是明确留给她的话。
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
      </section>

      <section className="mingxu-bridge__status" aria-live="polite">
        <span>自动刷新：20 秒</span>
        <span>当前显示：{visibleMessages.length} 条</span>
        <span>给明绪：{handoffCount} 条</span>
        {lastUpdatedAt ? <span>上次刷新：{formatTime(lastUpdatedAt)}</span> : null}
      </section>

      {error ? <p className="mingxu-bridge__error">读取失败：{error}</p> : null}

      {loading ? (
        <p className="mingxu-bridge__empty">正在打开记录…</p>
      ) : visibleMessages.length === 0 ? (
        <p className="mingxu-bridge__empty">当前没有可读消息。</p>
      ) : (
        <section className="mingxu-bridge__log" aria-label="聊天记录">
          <div className="mingxu-bridge__session-heading">
            <h2>{selectedSession?.title || '当前会话'}</h2>
            <p>以下是当前会话分支的最近记录。页面只读，不会改动原聊天。</p>
          </div>
          {visibleMessages.map((message) => {
            const handoff = isMingxuHandoff(message.content)
            return (
              <article
                key={message.id}
                className={`mingxu-bridge__message mingxu-bridge__message--${message.role}${handoff ? ' mingxu-bridge__message--handoff' : ''}`}
                data-role={message.role}
                data-message-id={message.id}
                data-for-mingxu={handoff ? 'true' : 'false'}
              >
                <div className="mingxu-bridge__message-meta">
                  <strong>{message.role === 'user' ? '咪咪' : '维尔'}</strong>
                  <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
                  {handoff ? <span className="mingxu-bridge__handoff">给明绪</span> : null}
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
