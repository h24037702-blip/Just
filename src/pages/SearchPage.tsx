import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createLatestRequestGate } from '../lib/latestRequestGate'
import { runIndependentRequests, withRequestDeadline } from '../lib/independentRequests'
import { Link, useNavigate } from 'react-router-dom'
import { callMcpTool, type McpAuth } from '../lib/mcpTools'
import { supabase } from '../supabase/client'
import './SearchPage.css'

type SearchState = {
  chat: unknown[]
  library: unknown[]
  web: unknown[]
  errors: string[]
}

type SearchSources = {
  chat: boolean
  library: boolean
  web: boolean
}

const SEARCH_SOURCES_KEY = 'veyr.search.sources.v1'
const DEFAULT_SEARCH_SOURCES: SearchSources = { chat: true, library: true, web: true }

const loadSearchSources = (): SearchSources => {
  try {
    const raw = localStorage.getItem(SEARCH_SOURCES_KEY)
    if (!raw) return DEFAULT_SEARCH_SOURCES
    const parsed = JSON.parse(raw) as Partial<SearchSources>
    return {
      chat: parsed.chat ?? true,
      library: parsed.library ?? true,
      web: parsed.web ?? true,
    }
  } catch {
    return DEFAULT_SEARCH_SOURCES
  }
}

const parseJson = (text: string): unknown => {
  try { return JSON.parse(text) } catch { return null }
}

const asArray = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const text = (value: unknown) => typeof value === 'string' ? value : ''

const SearchPage = () => {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready'>('idle')
  const [result, setResult] = useState<SearchState>({ chat: [], library: [], web: [], errors: [] })
  const [sources, setSources] = useState<SearchSources>(() => loadSearchSources())
  const [pendingSources, setPendingSources] = useState<Array<keyof SearchSources>>([])
  const [searchedSources, setSearchedSources] = useState<SearchSources>(DEFAULT_SEARCH_SOURCES)
  const [submittedQuery, setSubmittedQuery] = useState('')
  const activeRequest = useRef<AbortController | null>(null)
  const requestGate = useRef(createLatestRequestGate())
  useEffect(() => {
    const gate = requestGate.current
    return () => { gate.invalidate(); activeRequest.current?.abort() }
  }, [])

  const runSearch = async (event?: FormEvent) => {
    event?.preventDefault()
    const clean = query.trim()
    if (!clean || !supabase) return
    const isLatest = requestGate.current.begin()
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    const selected = { ...sources }
    const keys = (Object.keys(selected) as Array<keyof SearchSources>).filter(key => selected[key])
    const labels = { chat: '聊天', library: '资料库', web: '网络' }
    setSubmittedQuery(clean)
    setSearchedSources(selected)
    setPendingSources(keys)
    setResult({ chat: [], library: [], web: [], errors: [] })
    setStatus('loading')
    try {
      const { data, error } = await withRequestDeadline(supabase.auth.getSession(), 15000, controller.signal)
      const accessToken = data.session?.access_token
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
      if (error || !accessToken || !anonKey) throw new Error('登录状态或 Supabase 配置不可用')
      if (!isLatest()) return
      const auth: McpAuth = { accessToken, anonKey }
      await runIndependentRequests(keys, async key => {
        const request = key === 'chat'
          ? callMcpTool(auth, 'search_chat_archive', JSON.stringify({ query: clean, limit: 16 }), controller.signal)
          : key === 'library'
            ? callMcpTool(auth, 'library_search', JSON.stringify({ query: clean, limit: 10, neighbors: 0 }), controller.signal)
            : callMcpTool(auth, 'web_search', JSON.stringify({ query: clean, count: 6 }), controller.signal)
        const response = await withRequestDeadline(request, 35000, controller.signal)
        if (!response.ok) throw new Error(response.text || '检索失败')
        const parsed = parseJson(response.text)
        const rows = key === 'chat' ? parsed : record(parsed).results
        if (!Array.isArray(rows)) throw new Error('搜索结果格式无效')
        return asArray(rows)
      }, (key, outcome) => {
        if (!isLatest()) return
        setResult(current => outcome.status === 'fulfilled'
          ? { ...current, [key]: outcome.value }
          : { ...current, errors: [...current.errors, labels[key] + '：' + (outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason))] })
        setPendingSources(current => current.filter(item => item !== key))
      })
    } catch (cause) {
      if (isLatest()) setResult(current => ({ ...current, errors: [...current.errors, cause instanceof Error ? cause.message : String(cause)] }))
    } finally {
      if (isLatest()) {
        setPendingSources([])
        setStatus('ready')
        activeRequest.current = null
      }
      controller.abort()
    }
  }

  const toggleSource = (key: keyof SearchSources) => {
    setSources((current) => {
      const next = { ...current, [key]: !current[key] }
      if (!next.chat && !next.library && !next.web) return current
      try { localStorage.setItem(SEARCH_SOURCES_KEY, JSON.stringify(next)) } catch { /* Search stays usable with restricted storage. */ }
      return next
    })
  }

  return (
    <main className="veyr-search-page">
      <header className="veyr-search-header">
        <div className="veyr-search-header__actions">
          <button type="button" className="ghost" onClick={() => navigate('/')}>← 首页</button>
          <button type="button" className="ghost" onClick={() => navigate('/stash')}>资料库</button>
        </div>
        <div><h1 className="ui-title">搜索</h1><p>一次搜索聊天原话、机器资料库，以及已启用的公开 Web Search。这里只调用只读检索工具，不调用聊天模型。</p></div>
      </header>
      <form className="veyr-search-form" onSubmit={(event) => void runSearch(event)}>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="输入人名、原话、设定、文件内容或网络问题" enterKeyHint="search" />
        <button type="submit" className="primary" disabled={!query.trim() || (status === 'loading' && query.trim() === submittedQuery && JSON.stringify(sources) === JSON.stringify(searchedSources))}>{status === 'loading' ? '搜索中…' : '搜索'}</button>
      </form>

      <div className="veyr-search-sources" aria-label="搜索来源">
        <span>来源</span>
        <button type="button" className={sources.chat ? 'is-active' : ''} onClick={() => toggleSource('chat')}>聊天原话</button>
        <button type="button" className={sources.library ? 'is-active' : ''} onClick={() => toggleSource('library')}>资料库</button>
        <button type="button" className={sources.web ? 'is-active' : ''} onClick={() => toggleSource('web')}>Web</button>
      </div>

      {result.errors.length > 0 ? <div className="veyr-search-errors">{result.errors.map((item) => <div key={item}>{item}</div>)}</div> : null}
      {status !== 'idle' ? (
        <div className="veyr-search-groups">
          <section><h2>聊天原话 <span>{result.chat.length}</span></h2>{result.chat.length ? result.chat.map((item, index) => { const row=record(item); return <Link className="veyr-search-result" key={`${text(row.message_id)}-${index}`} to={`/chat/${text(row.session_id)}`}><strong>{text(row.session_title) || '未命名会话'}</strong><p>{text(row.preview)}</p><small>{text(row.role)} · {text(row.created_at)}</small></Link> }) : <p className="empty-state">{pendingSources.includes('chat') ? '搜索中…' : !searchedSources.chat ? '本次未选择此来源。' : '没有聊天命中。'}</p>}</section>
          <section><h2>资料库 <span>{result.library.length}</span></h2>{result.library.length ? result.library.map((item,index)=>{const row=record(item); const fileId=text(row.file_id); const chunkId=text(row.chunk_id); const chunkIndex=typeof row.chunk_index === 'number' ? row.chunk_index : Number(row.chunk_index ?? 0); const target=fileId ? `/library/${fileId}?chunk=${Number.isFinite(chunkIndex) ? chunkIndex : 0}${chunkId ? `&hit=${encodeURIComponent(chunkId)}` : ''}` : '/stash'; return <Link className="veyr-search-result" key={`${chunkId}-${index}`} to={target}><strong>{text(row.file_name) || 'Library file'}</strong><p>{text(row.content)}</p><small>{text(row.chapter) || text(row.heading) || `chunk ${String(row.chunk_index ?? '')}`} · 打开上下文</small></Link>}) : <p className="empty-state">{pendingSources.includes('library') ? '搜索中…' : !searchedSources.library ? '本次未选择此来源。' : '没有 Library 命中。'}</p>}</section>
          <section><h2>网络 <span>{result.web.length}</span></h2>{result.web.length ? result.web.map((item,index)=>{const row=record(item); const url=text(row.url); return <a className="veyr-search-result" key={`${url}-${index}`} href={url} target="_blank" rel="noreferrer"><strong>{text(row.title) || url}</strong><p>{text(row.snippet)}</p><small>{text(row.publishedAt)}</small></a>}) : <p className="empty-state">{pendingSources.includes('web') ? '搜索中…' : !searchedSources.web ? '本次未选择此来源。' : 'Web Search 未启用或没有命中。'}</p>}</section>
        </div>
      ) : null}
    </main>
  )
}

export default SearchPage
