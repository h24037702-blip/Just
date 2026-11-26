import { useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import { useEnabledModels } from '../hooks/useEnabledModels'
import { listMcpTools, type McpToolDefinition } from '../lib/mcpTools'
import { supabase } from '../supabase/client'
import { downloadTextArtifact, saveTextArtifactToLibrary, type ArtifactFormat } from '../lib/fileArtifacts'
import './ImprovementRoomPage.css'

const ImprovementRoomPage = ({ user }: { user: User | null }) => {
  const navigate = useNavigate()
  const { enabledModelOptions } = useEnabledModels(user)
  const [tools, setTools] = useState<McpToolDefinition[]>([])
  const [toolStatus, setToolStatus] = useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [notes, setNotes] = useState('')
  const [fileTask, setFileTask] = useState('')
  const [fileName, setFileName] = useState('Veyr-产物')
  const [fileFormat, setFileFormat] = useState<ArtifactFormat>('md')
  const [fileContent, setFileContent] = useState('')
  const [fileStatus, setFileStatus] = useState<string | null>(null)
  const [fileSaving, setFileSaving] = useState(false)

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
          <button type="button" className="ghost" onClick={() => void refreshTools()}>{toolStatus === 'loading' ? '读取中…' : '刷新工具状态'}</button>
          {toolStatus === 'error' ? <p className="field-error">工具状态暂时读取失败；不影响进入讨论。</p> : null}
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
