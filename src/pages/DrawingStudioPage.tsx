import { useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import ChatAssetGallery from '../components/ChatAssetGallery'
import { callMcpTool } from '../lib/mcpTools'
import { supabase } from '../supabase/client'
import { listChatImageAssets, uploadImageLibraryAsset } from '../storage/chatAssets'
import { fetchImageGenerationSettings, type ImageGenerationSettings } from '../storage/imageGenerationSettings'
import { fetchImageJobs } from '../storage/imageJobs'
import { fetchEnabledModelsWithProviders, fetchLlmProviders, type EnabledModelRecord, type LlmProvider } from '../storage/llmProviders'
import './DrawingStudioPage.css'

type DrawingTurn = {
  id: string
  prompt: string
  assetId: string | null
  jobId: string | null
  error: string | null
  createdAt: string
}

const MAX_RENDERED_TURNS = 6
const DRAW_LIBRARY_PICK_LIMIT = 48

type ReferenceCapability = {
  state: 'supported' | 'unsupported' | 'unknown' | 'off'
  label: string
  detail: string
}

const isHiapiNijiDrawingRuntime = (
  settings: ImageGenerationSettings | null,
  provider: LlmProvider | null,
) => {
  if (settings?.modelId.trim().toLowerCase() !== 'midjourney/niji') return false
  const hint = `${provider?.name ?? ''} ${provider?.displayName ?? ''} ${provider?.baseUrl ?? ''}`.toLowerCase()
  return hint.includes('hiapi')
}

const getAspectRatioOptions = (
  settings: ImageGenerationSettings | null,
  provider: LlmProvider | null,
) => isHiapiNijiDrawingRuntime(settings, provider)
  ? ['1:1', '16:9', '9:16']
  : ['1:1', '4:3', '3:4', '16:9', '9:16']

const inferImageProtocol = (
  settings: ImageGenerationSettings | null,
  provider: LlmProvider | null,
): ImageGenerationSettings['protocol'] | null => {
  if (!settings) return null
  if (settings.protocol !== 'auto') return settings.protocol
  const providerHint = `${provider?.name ?? ''} ${provider?.displayName ?? ''} ${provider?.baseUrl ?? ''}`.toLowerCase()
  if (providerHint.includes('openrouter') || provider?.baseUrl.includes('openrouter.ai')) return 'openrouter'
  if (providerHint.includes('gemini') || provider?.baseUrl.includes('generativelanguage.googleapis.com')) return 'gemini'
  if (/\/tasks\/?$/iu.test(provider?.baseUrl ?? '')) return 'task'
  return 'openai'
}

const getReferenceCapability = (
  settings: ImageGenerationSettings | null,
  model: EnabledModelRecord | null,
  provider: LlmProvider | null,
): ReferenceCapability => {
  if (!settings) {
    return { state: 'unknown', label: '参考图能力读取中', detail: '正在读取当前生图设置与模型能力。' }
  }
  if (!settings.enabled) {
    return { state: 'off', label: '生图未启用', detail: '先在设置 → 功能与媒体 → 生图设置中启用当前生图配置。' }
  }
  if (settings.maxReferenceImages <= 0) {
    return { state: 'off', label: '参考图已关闭', detail: '当前最大参考图数量为 0，可在生图设置中调大。' }
  }

  const capabilities = model?.capabilities ?? {}
  if (capabilities.image_reference === true || capabilities.image_edit === true) {
    return {
      state: 'supported',
      label: '支持参考图',
      detail: '当前模型能力表已标记 image_reference / image_edit，可直接上传、从图库选择或沿用上一轮。',
    }
  }
  if (capabilities.image_reference === false && capabilities.image_edit === false) {
    return {
      state: 'unsupported',
      label: '当前模型标记为不支持参考图',
      detail: '模型能力表同时关闭 image_reference 与 image_edit；可切换生图模型后再选择参考图。',
    }
  }

  const protocol = inferImageProtocol(settings, provider)
  const options = settings.protocolOptions
  const adapterHasReferencePath =
    protocol === 'openrouter'
    || protocol === 'openai'
    || protocol === 'gemini'
    || protocol === 'task'
    || (protocol === 'generic'
      && Boolean(options.referenceField || options.requestTemplate || options.editPath))

  if (adapterHasReferencePath) {
    return {
      state: 'unknown',
      label: '接口可传参考图 · 模型能力未标注',
      detail: '前端会把参考图传给当前 Provider；具体模型是否接受参考图仍以 enabled_models 的 image_reference / image_edit 标记或上游响应为准。',
    }
  }

  return {
    state: 'unknown',
    label: '参考图能力未知',
    detail: '当前模型没有 image_reference / image_edit 标记，Provider 也没有明确的参考图配置；仍可保留纯文本生图。',
  }
}

const readGeneratedResult = (text: string) => {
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
  const assetId = typeof record.asset_id === 'string' && record.asset_id.trim() ? record.asset_id.trim() : null
  const jobId = typeof record.job_id === 'string' && record.job_id.trim() ? record.job_id.trim() : null
  if (!assetId && !jobId) {
    throw new Error(`生图工具没有返回 asset id 或 job id：${raw.slice(0, 500)}`)
  }
  return { assetId, jobId }
}

const DrawingStudioPage = ({ user }: { user: User | null }) => {
  const navigate = useNavigate()
  const [draft, setDraft] = useState('')
  const [aspectRatio, setAspectRatio] = useState('1:1')
  const [turns, setTurns] = useState<DrawingTurn[]>([])
  const [pinnedAssetIds, setPinnedAssetIds] = useState<string[]>([])
  const [generating, setGenerating] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [imageSettings, setImageSettings] = useState<ImageGenerationSettings | null>(null)
  const [imageModel, setImageModel] = useState<EnabledModelRecord | null>(null)
  const [imageProvider, setImageProvider] = useState<LlmProvider | null>(null)
  const [libraryPickerOpen, setLibraryPickerOpen] = useState(false)
  const [libraryAssetIds, setLibraryAssetIds] = useState<string[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [uploadingReference, setUploadingReference] = useState(false)
  const referenceUploadRef = useRef<HTMLInputElement | null>(null)

  const visibleTurns = useMemo(() => turns.slice(-MAX_RENDERED_TURNS), [turns])
  const pendingJobIds = useMemo(
    () => [...new Set(turns.flatMap((turn) => turn.jobId && !turn.assetId && !turn.error ? [turn.jobId] : []))],
    [turns],
  )
  const pendingJobKey = pendingJobIds.join('|')
  const referenceCapability = useMemo(
    () => getReferenceCapability(imageSettings, imageModel, imageProvider),
    [imageSettings, imageModel, imageProvider],
  )
  const maxReferenceImages = imageSettings?.maxReferenceImages ?? 3
  const aspectRatioOptions = useMemo(
    () => getAspectRatioOptions(imageSettings, imageProvider),
    [imageSettings, imageProvider],
  )
  const latestGeneratedAssetId = useMemo(
    () => [...turns].reverse().find((turn) => Boolean(turn.assetId))?.assetId ?? null,
    [turns],
  )

  useEffect(() => {
    if (!user) {
      setImageSettings(null)
      setImageModel(null)
      setImageProvider(null)
      return
    }
    let active = true
    void Promise.all([
      fetchImageGenerationSettings(user.id),
      fetchEnabledModelsWithProviders(user.id),
      fetchLlmProviders(user.id),
    ]).then(([settings, models, providers]) => {
      if (!active) return
      setImageSettings(settings)
      const model = models.find((item) =>
        item.providerId === settings.providerId && item.modelId === settings.modelId,
      ) ?? null
      setImageModel(model)
      const provider = providers.find((item) => item.id === settings.providerId) ?? null
      setImageProvider(provider)
      const ratios = getAspectRatioOptions(settings, provider)
      setAspectRatio(ratios.includes(settings.defaultAspectRatio) ? settings.defaultAspectRatio : ratios[0])
    }).catch((error) => {
      console.warn('读取生图能力失败', error)
      if (active) setNotice('暂时读不到生图能力；纯文本生图仍可继续尝试。')
    })
    return () => { active = false }
  }, [user])

  useEffect(() => {
    if (!pendingJobIds.length) return
    let active = true
    let timer: number | null = null

    const refresh = async () => {
      try {
        const jobs = await fetchImageJobs(pendingJobIds)
        if (!active) return
        setTurns((current) => current.map((turn) => {
          if (!turn.jobId) return turn
          const job = jobs.find((item) => item.id === turn.jobId)
          if (!job) return turn
          if (job.status === 'success' && job.assetId) return { ...turn, assetId: job.assetId, error: null }
          if (job.status === 'fail') return { ...turn, error: job.error || job.providerStatus || '生图任务失败' }
          return turn
        }))
        if (jobs.some((job) => ['queued', 'submitting', 'processing', 'interrupted'].includes(job.status))) {
          timer = window.setTimeout(() => void refresh(), 3000)
        } else if (jobs.some((job) => job.status === 'success')) {
          setNotice('成图已保存到图库。')
        }
      } catch (error) {
        console.warn('刷新绘图任务失败', error)
        if (active) timer = window.setTimeout(() => void refresh(), 7000)
      }
    }

    void refresh()
    return () => {
      active = false
      if (timer !== null) window.clearTimeout(timer)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingJobKey])

  const generate = async () => {
    const prompt = draft.trim()
    if (!prompt || generating || !user || !supabase) return
    setGenerating(true)
    setNotice(null)
    const turnId = crypto.randomUUID()
    setTurns((current) => [...current, { id: turnId, prompt, assetId: null, jobId: null, error: null, createdAt: new Date().toISOString() }])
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
      const generated = readGeneratedResult(result.text)
      setTurns((current) => current.map((turn) => turn.id === turnId
        ? { ...turn, assetId: generated.assetId, jobId: generated.jobId }
        : turn))
      setNotice(generated.assetId
        ? '成图已保存到图库。画布回合可以随时清理，图片资产不会跟着消失。'
        : '图片任务已经提交，可以继续做别的；成品回来后会自动出现在这一轮。')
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
    if (referenceCapability.state === 'unsupported' || referenceCapability.state === 'off') {
      setNotice(referenceCapability.detail)
      return
    }
    if (maxReferenceImages <= 0) {
      setNotice('当前参考图上限为 0。')
      return
    }
    setPinnedAssetIds((current) => current.includes(assetId)
      ? current.filter((id) => id !== assetId)
      : [...current, assetId].slice(-maxReferenceImages))
  }

  const openLibraryPicker = async () => {
    if (referenceCapability.state === 'unsupported' || referenceCapability.state === 'off') {
      setNotice(referenceCapability.detail)
      return
    }
    setLibraryPickerOpen((current) => !current)
    if (libraryAssetIds.length > 0 || libraryLoading) return
    setLibraryLoading(true)
    try {
      const assets = await listChatImageAssets({ source: 'all', limit: DRAW_LIBRARY_PICK_LIMIT })
      setLibraryAssetIds(assets.map((asset) => asset.id))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '读取图库失败')
    } finally {
      setLibraryLoading(false)
    }
  }

  const handleReferenceUpload = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file || uploadingReference) return
    if (referenceCapability.state === 'unsupported' || referenceCapability.state === 'off') {
      setNotice(referenceCapability.detail)
      if (referenceUploadRef.current) referenceUploadRef.current.value = ''
      return
    }
    setUploadingReference(true)
    setNotice(null)
    try {
      const asset = await uploadImageLibraryAsset(file)
      setLibraryAssetIds((current) => [asset.id, ...current.filter((id) => id !== asset.id)].slice(0, DRAW_LIBRARY_PICK_LIMIT))
      setPinnedAssetIds((current) => current.includes(asset.id)
        ? current
        : [...current, asset.id].slice(-Math.max(1, maxReferenceImages)))
      setNotice('参考图已上传到图库，并钉住给下一轮。')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '上传参考图失败')
    } finally {
      setUploadingReference(false)
      if (referenceUploadRef.current) referenceUploadRef.current.value = ''
    }
  }

  const useLatestAsReference = () => {
    if (!latestGeneratedAssetId) {
      setNotice('当前画布还没有可作为参考的成图。')
      return
    }
    pinAsset(latestGeneratedAssetId)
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
        <div className="drawing-capability" data-state={referenceCapability.state}>
          <div>
            <strong>{imageSettings?.modelId || '未选择生图模型'}</strong>
            <span>{referenceCapability.label}</span>
          </div>
          <p>{referenceCapability.detail}</p>
        </div>

        <div className="drawing-reference-toolbar" aria-label="参考图">
          <button
            type="button"
            className="ghost"
            disabled={uploadingReference || referenceCapability.state === 'unsupported' || referenceCapability.state === 'off'}
            onClick={() => referenceUploadRef.current?.click()}
          >
            {uploadingReference ? '上传中…' : '＋ 上传参考图'}
          </button>
          <button
            type="button"
            className="ghost"
            disabled={referenceCapability.state === 'unsupported' || referenceCapability.state === 'off'}
            onClick={() => void openLibraryPicker()}
          >
            {libraryPickerOpen ? '收起图库' : '从图库选择'}
          </button>
          <button
            type="button"
            className="ghost"
            disabled={!latestGeneratedAssetId || referenceCapability.state === 'unsupported' || referenceCapability.state === 'off'}
            onClick={useLatestAsReference}
          >
            使用上一轮作参考
          </button>
          {pinnedAssetIds.length ? (
            <button type="button" className="ghost" onClick={() => setPinnedAssetIds([])}>清除参考图</button>
          ) : null}
          <input
            ref={referenceUploadRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => void handleReferenceUpload(event.target.files)}
          />
          <span>{pinnedAssetIds.length}/{maxReferenceImages} 张</span>
        </div>

        {pinnedAssetIds.length ? (
          <div className="drawing-reference-preview">
            <p className="drawing-note">下一轮会带入这些参考图：</p>
            <ChatAssetGallery assetIds={pinnedAssetIds} />
          </div>
        ) : null}

        {libraryPickerOpen ? (
          <div className="drawing-reference-picker">
            <div className="drawing-reference-picker-head">
              <strong>图库参考</strong>
              <span>点图片下方“引用”加入下一轮；最多保留 {maxReferenceImages} 张。</span>
            </div>
            {libraryLoading ? <p className="drawing-note">正在读取图库…</p> : null}
            {!libraryLoading && libraryAssetIds.length === 0 ? <p className="drawing-note">图库里还没有图片，可以直接上传参考图。</p> : null}
            {libraryAssetIds.length > 0 ? (
              <ChatAssetGallery
                assetIds={libraryAssetIds}
                onReference={(asset) => {
                  pinAsset(asset.id)
                  setNotice(`已${pinnedAssetIds.includes(asset.id) ? '取消' : '加入'}参考图：${asset.filename}`)
                }}
              />
            ) : null}
          </div>
        ) : null}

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
              {aspectRatioOptions.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
            </select>
          </label>
          <button type="button" className="primary" disabled={generating || !draft.trim()} onClick={() => void generate()}>
            {generating ? '提交中…' : '生成这一轮'}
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
            {turn.jobId && !turn.assetId && !turn.error ? <p className="drawing-note">🎨 生成中…</p> : null}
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
