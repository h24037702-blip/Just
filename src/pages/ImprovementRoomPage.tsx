import { useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import { useEnabledModels } from '../hooks/useEnabledModels'
import { listMcpTools, type McpToolDefinition } from '../lib/mcpTools'
import { supabase } from '../supabase/client'
import './ImprovementRoomPage.css'

const ImprovementRoomPage = ({ user }: { user: User | null }) => {
  const navigate = useNavigate()
  const { enabledModelOptions } = useEnabledModels(user)
  const [tools, setTools] = useState<McpToolDefinition[]>([])
  const [toolStatus, setToolStatus] = useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [notes, setNotes] = useState('')

  const refreshTools = async () => {
    if (!supabase) return
    setToolStatus('loading')
    try {
      const { data } = await supabase.auth.getSession()
      const accessToken = data.session?.access_token
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
      if (!accessToken || !anonKey) throw new Error('auth')
      setTools(await listMcpTools({ accessToken, anonKey }))
      setToolStatus('ready')
    } catch {
      setToolStatus('error')
    }
  }

  useEffect(() => { void refreshTools() }, [])

  const capabilitySummary = useMemo(() => [
    `已启用模型：${enabledModelOptions.length}`,
    `可发现工具：${toolStatus === 'ready' ? tools.length : '—'}`,
    '资料库：全文检索 + 向量能力可独立降级',
    '图像：私有资产 + 绘图工作台',
    'RP：角色卡 / 世界书 / Skills / 工具能力',
  ].join('\n'), [enabledModelOptions.length, toolStatus, tools.length])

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
          <button type="button" className="ghost" onClick={() => void refreshTools()}>{toolStatus === 'loading' ? '读取中…' : '刷新工具状态'}</button>
          {toolStatus === 'error' ? <p className="field-error">工具状态暂时读取失败；不影响进入讨论。</p> : null}
        </article>
        <article className="improvement-card">
          <h2>这次想改什么</h2>
          <textarea rows={8} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="例如：首页入口、RP 工作流、某个错误、想比较的开源方案……" />
          <button type="button" className="primary" onClick={openDiscussion}>带着当前状态去聊天讨论</button>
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
