import { useCallback, useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { Link } from 'react-router-dom'
import { callMcpTool, listMcpTools, type McpAuth, type McpToolDefinition } from '../lib/mcpTools'
import { supabase } from '../supabase/client'
import './WatchRoomPage.css'

type SourceKind = 'bilibili' | 'xiaohongshu' | 'unknown'
type WatchAction = 'info' | 'comments' | 'text'

const sourceLabel: Record<SourceKind, string> = {
  bilibili: 'Bilibili',
  xiaohongshu: '小红书',
  unknown: '未识别',
}

const detectSource = (value: string): SourceKind => {
  const text = value.trim()
  if (/(?:bilibili\.com|b23\.tv|^BV[0-9A-Za-z]+)/iu.test(text)) return 'bilibili'
  if (/(?:xiaohongshu\.com|xhslink\.com|小红书)/iu.test(text)) return 'xiaohongshu'
  return 'unknown'
}

const toolNameEndsWith = (tool: McpToolDefinition, suffixes: string[]) =>
  suffixes.some((suffix) => tool.function.name.toLowerCase().endsWith(suffix.toLowerCase()))

const findTool = (tools: McpToolDefinition[], suffixes: string[]) =>
  tools.find((tool) => toolNameEndsWith(tool, suffixes)) ?? null

const parseXhsTarget = (raw: string) => {
  try {
    const url = new URL(raw)
    const parts = url.pathname.split('/').filter(Boolean)
    const exploreIndex = parts.findIndex((part) => part === 'explore' || part === 'discovery')
    let feedId = ''
    if (exploreIndex >= 0) {
      const maybeItem = parts[exploreIndex + 1] === 'item' ? parts[exploreIndex + 2] : parts[exploreIndex + 1]
      feedId = maybeItem ?? ''
    }
    if (!feedId) {
      feedId = parts.find((part) => /^[0-9a-f]{20,32}$/iu.test(part)) ?? ''
    }
    const xsecToken = url.searchParams.get('xsec_token') ?? url.searchParams.get('xsecToken') ?? ''
    return { feedId, xsecToken }
  } catch {
    return { feedId: '', xsecToken: '' }
  }
}

const schemaProperties = (tool: McpToolDefinition | null) => {
  const parameters = tool?.function.parameters
  const properties = parameters && typeof parameters === 'object'
    ? (parameters.properties as Record<string, unknown> | undefined)
    : undefined
  return properties ?? {}
}

const buildArguments = (
  tool: McpToolDefinition,
  source: SourceKind,
  action: WatchAction,
  rawUrl: string,
) => {
  const properties = schemaProperties(tool)
  const args: Record<string, unknown> = {}
  const setIfSupported = (key: string, value: unknown) => {
    if (key in properties) args[key] = value
  }

  if (source === 'bilibili') {
    for (const key of ['input', 'url', 'bvid_or_url', 'video_url']) {
      setIfSupported(key, rawUrl.trim())
    }
    if (action === 'comments') {
      setIfSupported('sort', 'hot')
      setIfSupported('limit', 20)
      setIfSupported('include_replies', true)
      setIfSupported('detail_level', 'detailed')
    }
    if (action === 'text') {
      setIfSupported('format', 'text')
      setIfSupported('timestamps', true)
      setIfSupported('save', false)
      setIfSupported('preferred_lang', 'zh-Hans')
    }
    return args
  }

  if (source === 'xiaohongshu') {
    const { feedId, xsecToken } = parseXhsTarget(rawUrl.trim())
    for (const key of ['url', 'link', 'note_url', 'input']) {
      setIfSupported(key, rawUrl.trim())
    }
    setIfSupported('feed_id', feedId)
    setIfSupported('note_id', feedId)
    setIfSupported('xsec_token', xsecToken)
    setIfSupported('xsecToken', xsecToken)
    if (action === 'comments') {
      setIfSupported('load_all_comments', true)
      setIfSupported('limit', 20)
      setIfSupported('click_more_replies', true)
      setIfSupported('reply_limit', 10)
      setIfSupported('scroll_speed', 'normal')
    } else {
      setIfSupported('load_all_comments', false)
    }
    return args
  }

  return args
}

const WatchRoomPage = ({ user }: { user: User | null }) => {
  const [url, setUrl] = useState('')
  const [tools, setTools] = useState<McpToolDefinition[]>([])
  const [loadingTools, setLoadingTools] = useState(true)
  const [running, setRunning] = useState<WatchAction | null>(null)
  const [result, setResult] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const source = useMemo(() => detectSource(url), [url])
  const externalTools = useMemo(
    () => tools.filter((tool) => tool.function.name.startsWith('ext_')),
    [tools],
  )
  const biliReady = externalTools.some((tool) => tool.function.name.startsWith('ext_bilibili__'))
  const xhsReady = externalTools.some((tool) => tool.function.name.startsWith('ext_xiaohongshu__'))

  const readAuth = useCallback(async (): Promise<McpAuth> => {
    if (!supabase) throw new Error('Supabase 尚未配置')
    const { data, error: authError } = await supabase.auth.getSession()
    if (authError) throw authError
    const accessToken = data.session?.access_token
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
    if (!accessToken || !anonKey) throw new Error('登录状态或 Supabase API Key 不可用')
    return { accessToken, anonKey }
  }, [])

  const discover = useCallback(async () => {
    setLoadingTools(true)
    setError(null)
    try {
      const auth = await readAuth()
      setTools(await listMcpTools(auth))
    } catch (discoverError) {
      setError(discoverError instanceof Error ? discoverError.message : String(discoverError))
    } finally {
      setLoadingTools(false)
    }
  }, [readAuth])

  useEffect(() => {
    if (user) void discover()
  }, [discover, user])

  const toolFor = (action: WatchAction) => {
    if (source === 'bilibili') {
      if (action === 'comments') {
        return findTool(externalTools, ['__bili_comments', '__bilibili_video_comments', '__get_video_comments'])
      }
      if (action === 'text') {
        return findTool(externalTools, ['__bili_subtitles', '__bili_subtitle', '__bilibili_video_subtitle', '__get_video_info'])
      }
      return findTool(externalTools, ['__bili_video_info', '__bilibili_video_info', '__get_video_info', '__bili_resolve'])
    }
    if (source === 'xiaohongshu') {
      return findTool(externalTools, ['__get_feed_detail', '__xiaohongshu_detail', '__detail', '__comments'])
    }
    return null
  }

  const run = async (action: WatchAction) => {
    const clean = url.trim()
    if (!clean) {
      setError('先贴一个 B 站或小红书链接。')
      return
    }
    if (source === 'unknown') {
      setError('这个链接暂时没有识别成 B 站或小红书。')
      return
    }
    const tool = toolFor(action)
    if (!tool) {
      setError(`${sourceLabel[source]} 的读取 MCP 还没有启用。到「设置 → External MCP Registry」添加并启用对应预设，再回来点刷新连接。`)
      return
    }
    if (source === 'xiaohongshu') {
      const properties = schemaProperties(tool)
      const target = parseXhsTarget(clean)
      if ('feed_id' in properties && !target.feedId) {
        setError('这个小红书链接里没有找到笔记 ID；请尽量贴完整笔记链接。')
        return
      }
      if (('xsec_token' in properties || 'xsecToken' in properties) && !target.xsecToken) {
        setError('这个小红书 MCP 需要 xsec_token。请保留完整分享链接里的查询参数，别把链接整理短了。')
        return
      }
    }

    setRunning(action)
    setError(null)
    setCopied(false)
    try {
      const auth = await readAuth()
      const args = buildArguments(tool, source, action, clean)
      const response = await callMcpTool(auth, tool.function.name, JSON.stringify(args))
      if (!response.ok) throw new Error(response.text)
      setResult(response.text)
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : String(runError))
    } finally {
      setRunning(null)
    }
  }

  const copyForChat = async () => {
    if (!result.trim()) return
    const payload = [
      '【共看上下文】',
      `来源：${sourceLabel[source]}`,
      `链接：${url.trim()}`,
      '偏好：评论区优先；字幕/正文其次；只有需要核对具体画面时才看关键帧。',
      '',
      result,
    ].join('\n')
    await navigator.clipboard.writeText(payload)
    setCopied(true)
  }

  const connectionLabel = loadingTools
    ? '正在检查媒体工具…'
    : `B站 ${biliReady ? '已接' : '未接'} · 小红书 ${xhsReady ? '已接' : '未接'}`

  return (
    <main className="watch-room-page">
      <header className="watch-room-header">
        <Link className="watch-room-back" to="/">← 首页</Link>
        <div>
          <p className="watch-room-kicker">VEYR · WATCH ROOM</p>
          <h1>共看</h1>
          <p>咪咪在手机上正常播放；Veyr 主要读评论、字幕和正文，画面只偶尔核对一帧。</p>
        </div>
        <button type="button" className="watch-room-refresh" onClick={() => void discover()} disabled={loadingTools}>
          刷新连接
        </button>
      </header>

      <section className="watch-room-panel">
        <div className="watch-room-status">
          <span className={biliReady ? 'is-ready' : ''}>◉ Bilibili</span>
          <span className={xhsReady ? 'is-ready' : ''}>◆ 小红书</span>
          <small>{connectionLabel}</small>
        </div>

        <label className="watch-room-url">
          <span>现在一起看什么</span>
          <textarea
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="贴 B站 / b23.tv / 小红书完整链接"
            rows={3}
          />
        </label>

        <div className="watch-room-source">
          <span>识别来源</span>
          <strong>{sourceLabel[source]}</strong>
        </div>

        <div className="watch-room-actions">
          <button type="button" onClick={() => void run('comments')} disabled={running !== null}>
            {running === 'comments' ? '正在翻评论…' : '先看评论区'}
          </button>
          <button type="button" onClick={() => void run('text')} disabled={running !== null}>
            {running === 'text' ? '正在读取…' : source === 'xiaohongshu' ? '读正文' : '读字幕'}
          </button>
          <button type="button" onClick={() => void run('info')} disabled={running !== null}>
            {running === 'info' ? '正在读取…' : '看信息'}
          </button>
        </div>

        <div className="watch-room-policy">
          <strong>共看顺序</strong>
          <p>评论区 → 字幕 / 正文 → 需要核对时才看关键帧。VPS 不承担视频转码，手机仍直接播放原站视频。</p>
        </div>

        {error ? <p className="watch-room-error">{error}</p> : null}
      </section>

      <section className="watch-room-result">
        <div className="watch-room-result__head">
          <div>
            <p className="watch-room-kicker">COMPANION NOTES</p>
            <h2>刚刚读到的内容</h2>
          </div>
          <div className="watch-room-result__actions">
            <button type="button" onClick={() => void copyForChat()} disabled={!result.trim()}>
              {copied ? '已复制' : '复制给维尔'}
            </button>
            <Link to="/settings">媒体 MCP 设置</Link>
          </div>
        </div>
        {result ? <pre>{result}</pre> : <p className="watch-room-empty">贴一个链接，从评论区开始。这里不会自动下载视频。</p>}
      </section>
    </main>
  )
}

export default WatchRoomPage
