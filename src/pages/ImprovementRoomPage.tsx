import { useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import { useEnabledModels } from '../hooks/useEnabledModels'
import { invalidateMcpToolsCache, listMcpTools, type McpToolDefinition } from '../lib/mcpTools'
import {
  clearModelToolFuses,
  getRuntimeToolDiagnostics,
  type RuntimeToolDiagnostics,
} from '../lib/runtimeToolDiagnostics'
import { supabase } from '../supabase/client'
import { downloadTextArtifact, saveTextArtifactToLibrary, type ArtifactFormat } from '../lib/fileArtifacts'
import { formatLocalTimestamp } from '../utils/time'
import './ImprovementRoomPage.css'

type ImprovementModuleStatus = 'ok' | 'warn' | 'error' | 'idle'

type ImprovementModuleSignal = {
  key: string
  label: string
  status: ImprovementModuleStatus
  detail: string
  route: string
}

const moduleStatusLabel: Record<ImprovementModuleStatus, string> = {
  ok: '正常',
  warn: '注意',
  error: '错误',
  idle: '暂无记录',
}

const ImprovementRoomPage = ({ user }: { user: User | null }) => {
  const navigate = useNavigate()
  const { enabledModelOptions } = useEnabledModels(user)
  const [tools, setTools] = useState<McpToolDefinition[]>([])
  const [toolStatus, setToolStatus] = useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [diagnostics, setDiagnostics] = useState<RuntimeToolDiagnostics>(() => getRuntimeToolDiagnostics())
  const [notes, setNotes] = useState('')
  const [fileTask, setFileTask] = useState('')
  const [fileName, setFileName] = useState('Veyr-产物')
  const [fileFormat, setFileFormat] = useState<ArtifactFormat>('md')
  const [fileContent, setFileContent] = useState('')
  const [fileStatus, setFileStatus] = useState<string | null>(null)
  const [fileSaving, setFileSaving] = useState(false)

  const refreshTools = async (force = false) => {
    if (!supabase) return
    setToolStatus('loading')
    try {
      const { data } = await supabase.auth.getSession()
      const accessToken = data.session?.access_token
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
      if (!accessToken || !anonKey) throw new Error('auth')
      // Ordinary entry reuses the shared discovery cache. Only an explicit
      // re-probe invalidates it and performs live handshakes.
      if (force) invalidateMcpToolsCache()
      setTools(await listMcpTools({ accessToken, anonKey }))
      setToolStatus('ready')
    } catch {
      setToolStatus('error')
    } finally {
      setDiagnostics(getRuntimeToolDiagnostics())
    }
  }

  useEffect(() => { void refreshTools(false) }, [])

  const capabilitySummary = useMemo(() => [
    `已启用模型：${enabledModelOptions.length}`,
    `可发现工具：${toolStatus === 'ready' ? tools.length : '—'}`,
    '资料库：全文检索 + 向量能力可独立降级',
    '图像：私有资产 + 绘图工作台',
    'RP：角色卡 / 世界书 / Skills / 工具能力',
  ].join('\n'), [enabledModelOptions.length, toolStatus, tools.length])

  const diagnosticsSummary = useMemo(() => {
    const mcp = diagnostics.mcpDiscovery
    const chat = diagnostics.chat
    const timeline = diagnostics.timeline
    const memo = diagnostics.memo
    const lines: string[] = [
      '【MCP 发现】',
      `页面 Origin：${typeof window !== 'undefined' ? window.location.origin : '—'}`,
      `Supabase：${import.meta.env.VITE_SUPABASE_URL ?? '—'}`,
    ]

    if (!mcp) {
      lines.push('尚无 MCP 探测记录')
    } else {
      lines.push(`时间：${formatLocalTimestamp(mcp.at)}`)
      lines.push(`缓存命中：${mcp.cacheHit ? '是' : '否'} · 部分失败：${mcp.partial ? '是' : '否'} · 总工具：${mcp.toolNames.length}`)
      if (mcp.servers.length === 0) {
        lines.push('server 明细：本次来自缓存；点“重新探测 MCP”获取实时 server 状态')
      } else {
        mcp.servers.forEach((server) => {
          lines.push(`${server.key} / ${server.functionName}: ${server.status.toUpperCase()} · tools=${server.toolNames.length}`)
          if (server.toolNames.length > 0) lines.push(`  ${server.toolNames.join(', ')}`)
          if (server.error) lines.push(`  ERROR: ${server.error}`)
        })
      }
    }

    lines.push('', '【最近一次聊天工具链】')
    if (!chat) {
      lines.push('尚无聊天工具诊断记录')
    } else {
      lines.push(`时间：${formatLocalTimestamp(chat.at)}`)
      lines.push(`模型：${chat.model}`)
      lines.push(`日用：${chat.dailyToggle ? 'ON' : 'OFF'} · 记档：${chat.archiveToggle ? 'ON' : 'OFF'} · 搜索：${(chat.searchMode ?? (chat.searchToggle ? 'manual' : 'off')).toUpperCase()} · Archive 自动召回：${chat.archiveRecallRequested ? 'YES' : 'NO'} · 模型熔断：${chat.fused ? 'YES' : 'NO'}`)
      if (chat.searchReason) lines.push(`搜索触发：${chat.searchReason}`)
      lines.push(`Search Router 已展开：${(chat.searchRouterSources ?? []).join(', ') || '无'}`)
      lines.push(`日用工具：${(chat.dailyToolNames ?? []).join(', ') || '无'}`)
      lines.push(`记档工具：${(chat.archiveToolNames ?? []).join(', ') || '无'}`)
      lines.push(`搜索工具：${(chat.searchToolNames ?? []).join(', ') || '无'}`)
      lines.push(`意图门控：${(chat.intentGatedToolNames ?? []).join(', ') || '无'} · 自动加入：${(chat.automaticToolNames ?? []).join(', ') || '无'}`)
      lines.push(`发现：${chat.discoveredToolNames.length} · 可用：${chat.eligibleToolNames.length} · 选择：${chat.selectedToolNames.length} · 实际发送：${chat.sentToolNames.length}`)
      if (chat.sentToolNames.length > 0) lines.push(`发送工具：${chat.sentToolNames.join(', ')}`)
      if (chat.discoveryError) lines.push(`发现错误：${chat.discoveryError}`)
      if (chat.round !== null) lines.push(`工具轮次：${chat.round} · HTTP：${chat.requestStatus ?? '—'}`)
      if (chat.fallbackWithoutTools) {
        lines.push(`无工具 fallback：YES · 成功：${chat.fallbackSucceeded ? 'YES' : 'NO'}`)
        if (chat.fallbackError) lines.push(`触发错误：${chat.fallbackError}`)
      }
    }

    lines.push('', '【工具熔断】')
    if (diagnostics.toolFuses.length === 0) {
      lines.push('当前没有模型被熔断')
    } else {
      diagnostics.toolFuses.forEach((fuse) => {
        lines.push(`${fuse.model} · HTTP ${fuse.status} · ${formatLocalTimestamp(fuse.at)}`)
        lines.push(`  ${fuse.error}`)
      })
    }

    lines.push('', '【召回注入】')
    lines.push(`记忆：${memo ? `${memo.enabled ? '手动ON' : '自动/关闭'} · detected=${memo.detected} · injected=${memo.injected} · ${memo.detail}` : '尚无记录'}`)
    lines.push(`时间轴：${timeline ? `${timeline.enabled ? 'ON' : 'OFF'} · detected=${timeline.detected} · injected=${timeline.injected} · ${timeline.detail}` : '尚无记录'}`)

    return lines.join('\n')
  }, [diagnostics])

  const moduleInbox = useMemo<ImprovementModuleSignal[]>(() => {
    const mcp = diagnostics.mcpDiscovery
    const chat = diagnostics.chat
    const memo = diagnostics.memo
    const timeline = diagnostics.timeline
    const serverErrors = mcp?.servers.filter((server) => server.status === 'error') ?? []
    const emptyServers = mcp?.servers.filter((server) => server.status === 'empty') ?? []
    const chatFailed = Boolean(
      chat?.discoveryError
      || chat?.fused
      || (chat?.requestStatus != null && chat.requestStatus >= 400 && !chat.fallbackSucceeded)
    )
    const chatWarned = Boolean(
      chat?.fallbackWithoutTools
      || ((chat?.dailyToggle || chat?.archiveToggle) && chat.eligibleToolNames.length === 0)
    )

    return [
      {
        key: 'models',
        label: '模型 / Provider',
        status: enabledModelOptions.length > 0 ? 'ok' : 'warn',
        detail: enabledModelOptions.length > 0
          ? `已启用 ${enabledModelOptions.length} 个模型。`
          : '当前没有可用模型；聊天、识图、生图和后台任务可能无法运行。',
        route: '/settings',
      },
      {
        key: 'mcp',
        label: 'MCP 工具',
        status: !mcp
          ? (toolStatus === 'error' ? 'error' : 'idle')
          : serverErrors.length > 0
            ? 'error'
            : (mcp.partial || emptyServers.length > 0)
              ? 'warn'
              : 'ok',
        detail: !mcp
          ? (toolStatus === 'error' ? '最近一次工具探测失败。' : '还没有实时 MCP 探测记录。')
          : serverErrors.length > 0
            ? `${serverErrors.length} 个 server 报错；已发现 ${mcp.toolNames.length} 个工具。`
            : mcp.partial || emptyServers.length > 0
              ? `部分 server 未返回工具；当前共发现 ${mcp.toolNames.length} 个。`
              : `发现 ${mcp.toolNames.length} 个工具，server 状态正常。`,
        route: '/console',
      },
      {
        key: 'chat-tools',
        label: '聊天工具链',
        status: !chat ? 'idle' : chatFailed ? 'error' : chatWarned ? 'warn' : 'ok',
        detail: !chat
          ? '还没有聊天工具调用记录。'
          : chatFailed
            ? chat.discoveryError || chat.fallbackError || `最近请求 HTTP ${chat.requestStatus ?? '未知'}。`
            : chatWarned
              ? '最近一轮发生了无工具降级，或工具开关开启但没有可用工具。'
              : `最近模型 ${chat.model}；实际发送 ${chat.sentToolNames.length} 个工具。`,
        route: '/chat',
      },
      {
        key: 'memo',
        label: '记忆召回',
        status: !memo ? 'idle' : (memo.detected && !memo.injected ? 'warn' : 'ok'),
        detail: !memo
          ? '还没有记忆召回诊断。'
          : memo.detected && !memo.injected
            ? `检测到相关记忆但未注入：${memo.detail}`
            : memo.detail,
        route: '/memory-vault',
      },
      {
        key: 'timeline',
        label: '时间轴召回',
        status: !timeline ? 'idle' : (timeline.detected && !timeline.injected ? 'warn' : 'ok'),
        detail: !timeline
          ? '还没有时间轴召回诊断。'
          : timeline.detected && !timeline.injected
            ? `检测到相关时间轴信息但未注入：${timeline.detail}`
            : timeline.detail,
        route: '/timeline',
      },
      {
        key: 'fuses',
        label: '工具熔断',
        status: diagnostics.toolFuses.length > 0 ? 'error' : 'ok',
        detail: diagnostics.toolFuses.length > 0
          ? `${diagnostics.toolFuses.length} 个模型当前有工具熔断记录。`
          : '当前没有模型工具熔断。',
        route: '/console',
      },
    ]
  }, [diagnostics, enabledModelOptions.length, toolStatus])

  const refreshDiagnostics = () => setDiagnostics(getRuntimeToolDiagnostics())

  const clearToolFuseDiagnostics = () => {
    clearModelToolFuses()
    setDiagnostics(getRuntimeToolDiagnostics())
  }

  const openDiscussion = () => {
    const prompt = [
      '这是 Veyr 的改进讨论。请把下面的软件状态当作当前工作上下文，先分析问题，再和我讨论改进；需要查资料时可使用当前会话可用的搜索/资料库工具。',
      '',
      capabilitySummary,
      notes.trim() ? `\n我这次想讨论：\n${notes.trim()}` : '',
    ].join('\n')
    sessionStorage.setItem('veyr.chat.pending-draft.v1', prompt)
    navigate('/chat')
  }


  const askVeyrForFile = () => {
    const task = fileTask.trim()
    const prompt = [
      '这是 Veyr 改进室的文件制作任务。请根据下面要求直接制作可保存的完整文件内容。',
      `目标文件：${fileName}.${fileFormat}`,
      '请把真正需要写入文件的正文完整输出；如果必须解释，请把解释放在正文之后并尽量短。',
      task ? `文件要求：\n${task}` : '文件要求：请根据当前对话和已知上下文制作最合适的内容。',
      '',
      '完成后我会直接使用消息菜单里的「保存为文件」把你的回复下载或送入资料库。',
    ].join('\n')
    sessionStorage.setItem('veyr.chat.pending-draft.v1', prompt)
    navigate('/chat')
  }

  const saveFileToLibrary = async () => {
    if (!fileContent.trim()) return
    setFileSaving(true)
    setFileStatus(null)
    try {
      await saveTextArtifactToLibrary(fileName, fileFormat, fileContent)
      setFileStatus('已保存到资料库。')
    } catch (error) {
      setFileStatus(error instanceof Error ? error.message : '保存失败')
    } finally {
      setFileSaving(false)
    }
  }

  return (
    <main className="improvement-room-page">
      <header className="improvement-room-header">
        <button type="button" className="ghost" onClick={() => navigate('/')}>← 首页</button>
        <div><p className="improvement-kicker">VEYR WORKBENCH</p><h1>改进室</h1><p>把软件现状、工具、模型和改进讨论集中在一个入口。</p></div>
      </header>
      <section className="improvement-grid">
        <article className="improvement-card">
          <h2>当前能力</h2>
          <pre>{capabilitySummary}</pre>
          <button type="button" className="ghost" onClick={() => void refreshTools(false)}>{toolStatus === 'loading' ? '读取中…' : '刷新工具状态'}</button>
          {toolStatus === 'error' ? <p className="field-error">工具状态暂时读取失败；不影响进入讨论。</p> : null}
        </article>
        <article className="improvement-card">
          <h2>运行时工具诊断</h2>
          <pre>{diagnosticsSummary}</pre>
          <div className="improvement-file-actions">
            <button type="button" className="ghost" onClick={refreshDiagnostics}>刷新探针</button>
            <button type="button" className="ghost" onClick={() => void refreshTools(true)}>{toolStatus === 'loading' ? '探测中…' : '重新探测 MCP'}</button>
            <button type="button" className="ghost" disabled={diagnostics.toolFuses.length === 0} onClick={clearToolFuseDiagnostics}>清除工具熔断</button>
          </div>
        </article>
        <article className="improvement-card improvement-inbox">
          <div className="improvement-inbox-heading">
            <div>
              <h2>模块收件箱</h2>
              <p className="improvement-helper">只读汇总现有运行时诊断；这里不调用模型，也不会修改模块状态。</p>
            </div>
            <button type="button" className="ghost" onClick={refreshDiagnostics}>刷新本地记录</button>
          </div>
          <div className="improvement-signal-list">
            {moduleInbox.map((signal) => (
              <button
                type="button"
                key={signal.key}
                className="improvement-signal"
                data-status={signal.status}
                onClick={() => navigate(signal.route)}
              >
                <span className="improvement-signal__top">
                  <strong>{signal.label}</strong>
                  <span className="improvement-signal__status">{moduleStatusLabel[signal.status]}</span>
                </span>
                <span className="improvement-signal__detail">{signal.detail}</span>
              </button>
            ))}
          </div>
        </article>
        <article className="improvement-card">
          <h2>这次想改什么</h2>
          <textarea rows={8} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="例如：首页入口、RP 工作流、某个错误、想比较的开源方案……" />
          <button type="button" className="primary" onClick={openDiscussion}>带着当前状态去聊天讨论</button>
        </article>
        <article className="improvement-card improvement-file-workshop">
          <h2>文件工作台</h2>
          <p className="improvement-helper">维尔可以先在聊天里起草完整文件；写好的正文也可以直接在这里下载或送进资料库。</p>
          <div className="improvement-file-meta">
            <input value={fileName} onChange={(event) => setFileName(event.target.value)} placeholder="文件名" />
            <select value={fileFormat} onChange={(event) => setFileFormat(event.target.value as ArtifactFormat)}><option value="md">Markdown</option><option value="txt">TXT</option><option value="json">JSON</option><option value="csv">CSV</option></select>
          </div>
          <textarea rows={5} value={fileTask} onChange={(event) => setFileTask(event.target.value)} placeholder="告诉维尔要做什么文件，例如：把当前 Vern 审计整理成可长期维护的 Markdown 主档。" />
          <button type="button" className="primary" onClick={askVeyrForFile}>让 Veyr 起草这个文件</button>
          <details>
            <summary>直接编辑 / 保存现成正文</summary>
            <textarea rows={9} value={fileContent} onChange={(event) => setFileContent(event.target.value)} placeholder="也可以把已经有的正文放在这里，直接生成文件。" />
            <div className="improvement-file-actions">
              <button type="button" className="ghost" disabled={!fileContent.trim()} onClick={() => setFileStatus(`已下载 ${downloadTextArtifact(fileName, fileFormat, fileContent)}`)}>下载</button>
              <button type="button" className="ghost" disabled={fileSaving || !fileContent.trim()} onClick={() => void saveFileToLibrary()}>{fileSaving ? '保存中…' : '保存到资料库'}</button>
            </div>
            {fileStatus ? <p className="improvement-helper">{fileStatus}</p> : null}
          </details>
        </article>
        <article className="improvement-card improvement-links">
          <h2>维护入口</h2>
          <button type="button" className="ghost" onClick={() => navigate('/search')}>搜索 / 联网 / 资料库检索</button>
          <button type="button" className="ghost" onClick={() => navigate('/settings')}>模型与 Provider</button>
          <button type="button" className="ghost" onClick={() => navigate('/console')}>运行台</button>
          <button type="button" className="ghost" onClick={() => navigate('/export')}>导出与备份</button>
        </article>
      </section>
    </main>
  )
}
export default ImprovementRoomPage
