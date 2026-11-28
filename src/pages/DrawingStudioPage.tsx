import { useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import ChatAssetGallery from '../components/ChatAssetGallery'
import { callMcpTool } from '../lib/mcpTools'
import { supabase } from '../supabase/client'
import './DrawingStudioPage.css'

type DrawingTurn = {
  id: string
  prompt: string
  assetId: string | null
  error: string | null
  createdAt: string
}

const MAX_RENDERED_TURNS = 6

const readGeneratedAssetId = (text: string) => {
  const raw = text.trim()
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    throw new Error(raw || '生图工具返回了空结果')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error(`生图工具返回了无法识别的结果：${raw.slice(0, 500)}`)
  }
  const record = payload as Record<string, unknown>
  if (typeof record.error === 'string' && record.error.trim()) {
    throw new Error(record.error.trim())
  }
  if (typeof record.asset_id !== 'string' || !record.asset_id.trim()) {
    throw new Error(`生图工具没有返回 asset id：${raw.slice(0, 500)}`)
  }
  return record.asset_id.trim()
}

const DrawingStudioPage = ({ user }: { user: User | null }) => {
  const navigate = useNavigate()
  const [draft, setDraft] = useState('')
  const [aspectRatio, setAspectRatio] = useState('1:1')
  const [turns, setTurns] = useState<DrawingTurn[]>([])
  const [pinnedAssetIds, setPinnedAssetIds] = useState<string[]>([])
  const [generating, setGenerating] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const visibleTurns = useMemo(() => turns.slice(-MAX_RENDERED_TURNS), [turns])

  const generate = async () => {
    const prompt = draft.trim()
    if (!prompt || generating || !user || !supabase) return
    setGenerating(true)
    setNotice(null)
    const turnId = crypto.randomUUID()
    setTurns((current) => [...current, { id: turnId, prompt, assetId: null, error: null, createdAt: new Date().toISOString() }])
    setDraft('')
    try {
      const { data } = await supabase.auth.getSession()
      const accessToken = data.session?.access_token
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
      if (!accessToken || !anonKey) throw new Error('登录状态异常或环境变量未配置')
      const result = await callMcpTool(
        { accessToken, anonKey },
        'generate_image',
        JSON.stringify({
          prompt,
          aspect_ratio: aspectRatio,
          reference_asset_ids: pinnedAssetIds,
        }),
      )
      if (!result.ok) throw new Error(result.text || '生成失败')
      const assetId = readGeneratedAssetId(result.text)
      setTurns((current) => current.map((turn) => turn.id === turnId ? { ...turn, assetId } : turn))
      setNotice('成图已保存到图库。画布回合可以随时清理，图片资产不会跟着消失。')
    } catch (error) {
      const message = error instanceof Error ? error.message : '生成失败'
      setTurns((current) => current.map((turn) => turn.id === turnId ? { ...turn, error: message } : turn))
    } finally {
      setGenerating(false)
    }
  }

  const clearCanvas = () => {
    setTurns([])
    setNotice('画布回合已清空；已生成的图片仍保存在图库。')
  }

  const keepLatest = () => {
    setTurns((current) => current.length ? [current[current.length - 1]] : current)
    setNotice('只保留最后一轮画布记录。')
  }

  const pinAsset = (assetId: string) => {
    setPinnedAssetIds((current) => current.includes(assetId)
      ? current.filter((id) => id !== assetId)
      : [...current, assetId].slice(-5))
  }

  return (
    <main className="drawing-studio-page">
      <header className="drawing-studio-header">
        <button type="button" className="ghost" onClick={() => navigate('/')}>← 首页</button>
        <div>
          <p className="drawing-kicker">IMAGE STUDIO</p>
          <h1>绘图工作台</h1>
          <p>直接和绘图模型来回工作。消息回合是临时画布，成图单独进入图库。</p>
        </div>
        <button type="button" className="ghost" onClick={() => navigate('/images')}>图库</button>
      </header>

      <section className="drawing-controls">
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={4}
          placeholder="告诉绘图模型这一轮要画什么，或者基于钉住的参考图继续修改……"
        />
        <div className="drawing-control-row">
          <label>
            画幅
            <select value={aspectRatio} onChange={(event) => setAspectRatio(event.target.value)}>
              <option value="1:1">1:1</option>
              <option value="4:3">4:3</option>
              <option value="3:4">3:4</option>
              <option value="16:9">16:9</option>
              <option value="9:16">9:16</option>
            </select>
          </label>
          <button type="button" className="primary" disabled={generating || !draft.trim()} onClick={() => void generate()}>
            {generating ? '生成中…' : '生成这一轮'}
          </button>
        </div>
        {pinnedAssetIds.length ? <p className="drawing-note">已钉住 {pinnedAssetIds.length} 张参考图，只会把这些图继续带入下一轮。</p> : null}
      </section>

      <section className="drawing-canvas-toolbar" aria-label="画布清理">
        <button type="button" className="ghost" onClick={keepLatest} disabled={turns.length <= 1}>只留最后一轮</button>
        <button type="button" className="ghost" onClick={clearCanvas} disabled={turns.length === 0}>清空画布</button>
        <span>{turns.length} 轮 · 最多同时渲染最近 {MAX_RENDERED_TURNS} 轮</span>
      </section>

      {notice ? <p className="drawing-notice">{notice}</p> : null}
      {turns.length > MAX_RENDERED_TURNS ? <p className="drawing-note">更早的 {turns.length - MAX_RENDERED_TURNS} 轮已从页面渲染中卸下，避免手机页面越画越重。</p> : null}

      <section className="drawing-turns">
        {visibleTurns.length === 0 ? <div className="drawing-empty">画布是空的。第一轮生成后，成图会同时进入图库。</div> : null}
        {visibleTurns.map((turn) => (
          <article key={turn.id} className="drawing-turn">
            <div className="drawing-turn-head">
              <span>{new Date(turn.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <button type="button" className="ghost" onClick={() => setTurns((current) => current.filter((item) => item.id !== turn.id))}>删除本轮</button>
            </div>
            <p className="drawing-prompt">{turn.prompt}</p>
            {turn.error ? <p className="field-error">{turn.error}</p> : null}
            {turn.assetId ? (
              <>
                <ChatAssetGallery assetIds={[turn.assetId]} />
                <div className="drawing-turn-actions">
                  <button type="button" className={pinnedAssetIds.includes(turn.assetId) ? 'primary' : 'ghost'} onClick={() => pinAsset(turn.assetId!)}>
                    {pinnedAssetIds.includes(turn.assetId) ? '已钉住参考图' : '钉住给下一轮'}
                  </button>
                </div>
              </>
            ) : null}
          </article>
        ))}
      </section>
    </main>
  )
}

export default DrawingStudioPage
