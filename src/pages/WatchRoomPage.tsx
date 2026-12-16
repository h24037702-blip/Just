import { useCallback, useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { Link } from 'react-router-dom'
import { callMcpTool, listMcpTools, type McpAuth, type McpToolDefinition } from '../lib/mcpTools'
import {
  buildBilibiliWatchBatch,
  formatWatchSecond,
  parseBilibiliDanmakuTranscript,
  parseBilibiliSubtitleTranscript,
  parseWatchSecond,
  type BilibiliSubtitleCue,
  type BilibiliWatchBatch,
} from '../lib/bilibiliWatchBuffer'
import { supabase } from '../supabase/client'
import {
  loadBilibiliPurificationSettings,
  normalizeBilibiliFilterList,
  saveBilibiliPurificationSettings,
  type BilibiliCommentSort,
  type BilibiliPurificationSettings,
} from '../lib/bilibiliPurification'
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
  biliCommentSort: BilibiliCommentSort = 'hot',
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
      setIfSupported('sort', biliCommentSort)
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
  const [biliCues, setBiliCues] = useState<BilibiliSubtitleCue[]>([])
  const [biliBatch, setBiliBatch] = useState<BilibiliWatchBatch | null>(null)
  const [biliPreparedUrl, setBiliPreparedUrl] = useState('')
  const [biliSyncInput, setBiliSyncInput] = useState('00:00')
  const [biliPreparing, setBiliPreparing] = useState(false)
  const [biliBatchCopied, setBiliBatchCopied] = useState(false)
  const [biliCacheKind, setBiliCacheKind] = useState<'字幕' | '弹幕' | ''>('')
  const [biliPurification, setBiliPurification] = useState<BilibiliPurificationSettings>(() =>
    loadBilibiliPurificationSettings(),
  )
  const [biliCommentKeywordsText, setBiliCommentKeywordsText] = useState(() =>
    loadBilibiliPurificationSettings().commentBlockedKeywords.join('\n'),
  )
  const [biliDanmakuKeywordsText, setBiliDanmakuKeywordsText] = useState(() =>
    loadBilibiliPurificationSettings().danmakuBlockedKeywords.join('\n'),
  )
  const [biliBlockedAccountsText, setBiliBlockedAccountsText] = useState(() =>
    loadBilibiliPurificationSettings().blockedAccounts.join('\n'),
  )

  const source = useMemo(() => detectSource(url), [url])
  const externalTools = useMemo(
    () => tools.filter((tool) => tool.function.name.startsWith('ext_')),
    [tools],
  )
  const biliReady = externalTools.some((tool) => tool.function.name.startsWith('ext_bilibili__'))
  const xhsReady = externalTools.some((tool) =>
    tool.function.name.startsWith('ext_xiaohongshu__')
    || tool.function.name.startsWith('ext_xiaohongshu_local__')
  )

  const persistBilibiliPurification = useCallback((next: BilibiliPurificationSettings) => {
    const saved = saveBilibiliPurificationSettings(next)
    setBiliPurification(saved)
    return saved
  }, [])

  const saveBilibiliFilterTexts = useCallback(() => {
    const next = persistBilibiliPurification({
      ...biliPurification,
      commentBlockedKeywords: normalizeBilibiliFilterList(biliCommentKeywordsText),
      danmakuBlockedKeywords: normalizeBilibiliFilterList(biliDanmakuKeywordsText),
      blockedAccounts: normalizeBilibiliFilterList(biliBlockedAccountsText),
    })
    setBiliCommentKeywordsText(next.commentBlockedKeywords.join('\n'))
    setBiliDanmakuKeywordsText(next.danmakuBlockedKeywords.join('\n'))
    setBiliBlockedAccountsText(next.blockedAccounts.join('\n'))
  }, [
    biliBlockedAccountsText,
    biliCommentKeywordsText,
    biliDanmakuKeywordsText,
    biliPurification,
    persistBilibiliPurification,
  ])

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

  const showBilibiliBatchAt = (second: number, cues = biliCues) => {
    const batch = buildBilibiliWatchBatch(cues, second)
    setBiliBatch(batch)
    setBiliSyncInput(formatWatchSecond(batch.fromSecond))
    setBiliBatchCopied(false)
    return batch
  }

  const prepareBilibiliWatch = async () => {
    const clean = url.trim()
    if (!clean || source !== 'bilibili') {
      setError('先贴一个 B 站视频链接，再准备连续共看。')
      return
    }

    setBiliPreparing(true)
    setError(null)
    setBiliBatchCopied(false)
    try {
      let cues: BilibiliSubtitleCue[] = []
      let cacheKind: '字幕' | '弹幕' | '' = ''
      let subtitleFailure = ''

      const subtitleTool = toolFor('text')
      if (subtitleTool) {
        const auth = await readAuth()
        const args = buildArguments(subtitleTool, 'bilibili', 'text', clean)
        const response = await callMcpTool(auth, subtitleTool.function.name, JSON.stringify(args))
        if (response.ok) {
          cues = parseBilibiliSubtitleTranscript(response.text)
          if (cues.length) cacheKind = '字幕'
        } else {
          subtitleFailure = response.text
        }
      }

      if (!cues.length) {
        const danmakuTool = findTool(externalTools, ['__bili_danmaku'])
        if (danmakuTool) {
          const properties = schemaProperties(danmakuTool)
          const args: Record<string, unknown> = {}
          if ('input' in properties) args.input = clean
          if ('mode' in properties) args.mode = 'lines'
          if ('limit' in properties) args.limit = 5000
          const auth = await readAuth()
          const response = await callMcpTool(auth, danmakuTool.function.name, JSON.stringify(args))
          if (response.ok) {
            cues = parseBilibiliDanmakuTranscript(response.text)
            if (cues.length) cacheKind = '弹幕'
          } else if (!subtitleFailure) {
            subtitleFailure = response.text
          }
        }
      }

      if (!cues.length) {
        throw new Error(
          subtitleFailure
            ? `这个视频没有得到可缓存的带时间文本：${subtitleFailure}`
            : '这个视频没有得到可缓存的字幕或弹幕时间线。',
        )
      }

      setBiliCues(cues)
      setBiliCacheKind(cacheKind)
      setBiliPreparedUrl(clean)
      showBilibiliBatchAt(0, cues)
    } catch (prepareError) {
      setError(prepareError instanceof Error ? prepareError.message : String(prepareError))
    } finally {
      setBiliPreparing(false)
    }
  }

  const syncBilibiliBatch = () => {
    const second = parseWatchSecond(biliSyncInput)
    if (second === null) {
      setError('播放时间可以填 12:34、01:12:34，或者直接填秒数。')
      return
    }
    if (!biliCues.length || biliPreparedUrl !== url.trim()) {
      setError('当前链接还没有缓存时间线。先点「准备连续共看」。')
      return
    }
    setError(null)
    showBilibiliBatchAt(second)
  }

  const nextBilibiliBatch = () => {
    if (!biliBatch || !biliCues.length) return
    setError(null)
    showBilibiliBatchAt(biliBatch.nextSecond)
  }

  const copyBilibiliBatchForChat = async () => {
    if (!biliBatch?.text.trim()) return
    const payload = [
      '【B站连续共看批次】',
      `链接：${url.trim()}`,
      `时间：${formatWatchSecond(biliBatch.fromSecond)}–${formatWatchSecond(biliBatch.toSecond)}`,
      `${biliCacheKind || '时间文本'}：${biliBatch.cueCount} 条，约 ${biliBatch.charCount} 字符`,
      `说明：${biliCacheKind || '时间文本'}已经在共看页一次缓存；这一批是本地按时间切出的片段。请像一起看到这里一样回应刚刚这段，不需要重新总结整条视频。`,
      '',
      biliBatch.text,
    ].join('\n')
    await navigator.clipboard.writeText(payload)
    setBiliBatchCopied(true)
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
      const args = buildArguments(tool, source, action, clean, biliPurification.commentSort)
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

        {source === 'bilibili' ? (
          <div className="watch-room-policy watch-room-bili-clean">
            <div className="watch-room-bili-clean__head">
              <div>
                <strong>B站净化</strong>
                <p>只改 Veyr 读到的结果，不修改 B站原评论。命中规则的内容直接删除，不降权、不补位刷下一页。</p>
              </div>
              <label className="watch-room-bili-sort">
                <span>评论排序</span>
                <select
                  value={biliPurification.commentSort}
                  onChange={(event) => {
                    const commentSort = event.target.value === 'time' ? 'time' : 'hot'
                    persistBilibiliPurification({ ...biliPurification, commentSort })
                  }}
                >
                  <option value="hot">热门</option>
                  <option value="time">最新</option>
                </select>
              </label>
            </div>
            <div className="watch-room-bili-clean__grid">
              <label>
                <span>评论硬删关键词</span>
                <textarea
                  value={biliCommentKeywordsText}
                  onChange={(event) => setBiliCommentKeywordsText(event.target.value)}
                  onBlur={saveBilibiliFilterTexts}
                  placeholder="每行一个词；命中主评论就整条删除"
                  rows={4}
                />
              </label>
              <label>
                <span>弹幕硬删关键词</span>
                <textarea
                  value={biliDanmakuKeywordsText}
                  onChange={(event) => setBiliDanmakuKeywordsText(event.target.value)}
                  onBlur={saveBilibiliFilterTexts}
                  placeholder="每行一个词；命中弹幕直接删行"
                  rows={4}
                />
              </label>
              <label>
                <span>屏蔽账号</span>
                <textarea
                  value={biliBlockedAccountsText}
                  onChange={(event) => setBiliBlockedAccountsText(event.target.value)}
                  onBlur={saveBilibiliFilterTexts}
                  placeholder="每行一个昵称或 UID，也可写 uid:123456"
                  rows={4}
                />
              </label>
            </div>
            <p className="watch-room-bili-clean__note">
              当前：评论 {biliPurification.commentBlockedKeywords.length} 个删词 · 弹幕 {biliPurification.danmakuBlockedKeywords.length} 个删词 · 屏蔽账号 {biliPurification.blockedAccounts.length} 个。过滤后只剩少量内容时就返回少量内容，并附净化统计。
            </p>
          </div>
        ) : null}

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

        {source === 'bilibili' ? (
          <div className="watch-room-policy">
            <strong>连续共看 · 低调用</strong>
            <p>
              第一次优先只请求一次完整字幕；拿不到字幕时再单次缓存弹幕时间线。之后按 15–45 秒的自适应窗口
              在本地切批，目标约 1200 字符，翻到下一批不会再次请求 B站。移动端后台计时容易被系统暂停，
              所以这里用播放时间手动同步，更稳。
            </p>
            <div className="watch-room-actions watch-room-actions--batch">
              <button type="button" onClick={() => void prepareBilibiliWatch()} disabled={!biliReady || biliPreparing}>
                {biliPreparing ? '正在缓存整条字幕…' : biliCues.length && biliPreparedUrl === url.trim() ? '重新缓存时间线' : '准备连续共看'}
              </button>
              <button type="button" onClick={nextBilibiliBatch} disabled={!biliBatch || biliBatch.done}>
                {biliBatch?.done ? '已经到时间线末尾' : '下一批'}
              </button>
              <button type="button" onClick={() => void copyBilibiliBatchForChat()} disabled={!biliBatch?.text.trim()}>
                {biliBatchCopied ? '这一批已复制' : '复制这一批给维尔'}
              </button>
            </div>
            <label className="watch-room-url watch-room-sync">
              <span>同步到咪咪现在看到的播放时间</span>
              <div className="watch-room-sync__row">
                <input
                  value={biliSyncInput}
                  onChange={(event) => setBiliSyncInput(event.target.value)}
                  placeholder="例如 12:34"
                  inputMode="numeric"
                />
                <button type="button" onClick={syncBilibiliBatch} disabled={!biliCues.length}>同步到这里</button>
              </div>
            </label>
            {biliBatch ? (
              <>
                <p className="watch-room-batch-meta">
                  当前批次 {formatWatchSecond(biliBatch.fromSecond)}–{formatWatchSecond(biliBatch.toSecond)}
                  · {biliBatch.cueCount} 条{biliCacheKind || '时间文本'} · 约 {biliBatch.charCount} 字符
                  {biliBatch.done ? ' · 时间线已到末尾' : ''}
                </p>
                <pre className="watch-room-batch-preview">{biliBatch.text || '这一时间窗没有字幕，可以直接下一批。'}</pre>
              </>
            ) : (
              <p className="watch-room-batch-meta">还没缓存时间线。准备后，后续翻批次只在本机处理，不继续调用 B站 MCP。</p>
            )}
          </div>
        ) : null}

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
