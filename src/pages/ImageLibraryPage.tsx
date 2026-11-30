import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ChatAssetGallery from '../components/ChatAssetGallery'
import { deleteChatAsset, inspectChatAssetDeleteImpact, listChatImageAssets, uploadImageLibraryAsset, type ChatAsset } from '../storage/chatAssets'
import './ImageLibraryPage.css'

type SourceFilter = 'all' | 'upload' | 'generated'

const IMAGE_LIBRARY_CACHE_TTL_MS = 45_000
const imageLibraryCache = new Map<SourceFilter, { assets: ChatAsset[]; cachedAt: number }>()

const readImageLibraryCache = (source: SourceFilter) => {
  const cached = imageLibraryCache.get(source)
  if (!cached || Date.now() - cached.cachedAt >= IMAGE_LIBRARY_CACHE_TTL_MS) return null
  return cached
}

const clearImageLibraryCache = () => imageLibraryCache.clear()

const ImageLibraryPage = () => {
  const navigate = useNavigate()
  const initialCache = useRef(readImageLibraryCache('all')).current
  const [source, setSource] = useState<SourceFilter>('all')
  const [assets, setAssets] = useState<ChatAsset[]>(() => initialCache?.assets ?? [])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(() => initialCache ? 'ready' : 'loading')
  const [errorDetail, setErrorDetail] = useState<string | null>(null)
  const [deletingAssetId, setDeletingAssetId] = useState<string | null>(null)
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const uploadInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    let active = true
    const cached = readImageLibraryCache(source)
    if (cached) {
      setAssets(cached.assets)
      setStatus('ready')
      setErrorDetail(null)
    }
    const loadingTimer = cached ? null : window.setTimeout(() => {
      if (!active) return
      setStatus('loading')
      setErrorDetail(null)
    }, 0)
    void listChatImageAssets({ source, limit: 180 })
      .then((rows) => {
        if (!active) return
        imageLibraryCache.set(source, { assets: rows, cachedAt: Date.now() })
        setAssets(rows)
        setStatus('ready')
      })
      .catch((error) => {
        console.warn('加载图像库失败', error)
        if (active) {
          const message = error instanceof Error ? error.message : String(error)
          setErrorDetail(message)
          setStatus('error')
        }
      })
    return () => {
      active = false
      if (loadingTimer !== null) window.clearTimeout(loadingTimer)
    }
  }, [source])

  const assetIds = useMemo(() => assets.map((asset) => asset.id), [assets])

  const handleLocalUpload = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file || uploading) return
    setUploading(true)
    setDeleteNotice(null)
    try {
      const asset = await uploadImageLibraryAsset(file)
      clearImageLibraryCache()
      if (source === 'generated') {
        setSource('upload')
      } else {
        setAssets((current) => [asset, ...current.filter((item) => item.id !== asset.id)])
      }
      setDeleteNotice('图片已加入图库；如果内容相同，已复用已有资产。')
    } catch (error) {
      setDeleteNotice(error instanceof Error ? error.message : '上传图片失败')
    } finally {
      setUploading(false)
      if (uploadInputRef.current) uploadInputRef.current.value = ''
    }
  }

  const handleReference = (asset: ChatAsset) => {
    sessionStorage.setItem('veyr.chat.pending-reference-assets.v1', JSON.stringify([asset.id]))
    navigate('/chat')
  }

  const handleDelete = async (asset: ChatAsset) => {
    if (deletingAssetId) return
    setDeletingAssetId(asset.id)
    setDeleteNotice(null)
    try {
      const impact = await inspectChatAssetDeleteImpact(asset)
      const impactLines = [
        impact.messageLinked ? '这张图仍绑定在历史聊天消息里；删除后旧消息会失去图片。' : '',
        impact.childAssetIds.length ? `有 ${impact.childAssetIds.length} 张生成图把它作为参考图。` : '',
        impact.wikiEntryIds.length ? `有 ${impact.wikiEntryIds.length} 个 People/Wiki 条目把它作为视觉参考。` : '',
        impact.libraryFileIds.length ? `有 ${impact.libraryFileIds.length} 个资料库文件来源于这个资产。` : '',
      ].filter(Boolean)
      const confirmed = window.confirm([
        '永久删除这张图片？',
        '这会删除资产记录、原图和缩略图，无法恢复。',
        ...impactLines,
      ].join('\n'))
      if (!confirmed) return
      const result = await deleteChatAsset(asset)
      clearImageLibraryCache()
      setAssets((current) => current.filter((item) => item.id !== asset.id))
      setDeleteNotice(result.storageCleanupWarning
        ? `资产记录已删除；Storage 清理提示：${result.storageCleanupWarning}`
        : '图片已永久删除。')
    } catch (error) {
      setDeleteNotice(error instanceof Error ? error.message : '删除图片失败')
    } finally {
      setDeletingAssetId(null)
    }
  }


  return (
    <main className="image-library-page">
      <header className="image-library-header">
        <button type="button" className="ghost" onClick={() => navigate('/')}>← 首页</button>
        <div>
          <h1 className="ui-title">图库</h1>
          <p>统一浏览上传图和生成图。原图保持私有，只在打开时读取临时地址。</p>
        </div>
        <div className="image-library-header-actions">
          <button type="button" className="ghost" disabled={uploading} onClick={() => uploadInputRef.current?.click()}>
            {uploading ? '上传中…' : '＋ 本地图片'}
          </button>
          <button type="button" className="primary" onClick={() => navigate('/draw')}>去绘图</button>
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => void handleLocalUpload(event.target.files)}
          />
        </div>
      </header>

      <div className="image-library-toolbar" role="group" aria-label="图像来源">
        {([
          ['all', '全部'],
          ['generated', '生成图'],
          ['upload', '上传图'],
        ] as const).map(([value, label]) => (
          <button key={value} type="button" className={source === value ? 'active' : ''} onClick={() => setSource(value)}>{label}</button>
        ))}
        <span>{assets.length} 张</span>
      </div>

      {deleteNotice ? <p className="drawing-notice">{deleteNotice}</p> : null}
      {status === 'loading' ? <div className="empty-state">正在读取图像资产…</div> : null}
      {status === 'error' ? (
        <div className="image-library-error">
          <strong>图库暂时读不到资产。</strong>
          <p>{errorDetail && /veyr_chat_assets|relation|permission|policy|row-level|schema/i.test(errorDetail)
            ? '前端已经接好资产表，当前更像是线上数据库迁移或权限还没有与这版代码对齐。图片不会因为这个提示被删除。'
            : '资产查询失败。可以稍后重试；这不会删除已有图片。'}</p>
          {errorDetail ? <details><summary>查看技术详情</summary><code>{errorDetail}</code></details> : null}
        </div>
      ) : null}
      {status === 'ready' && assetIds.length === 0 ? <div className="empty-state">这里还没有图片。</div> : null}
      {assetIds.length > 0 ? <ChatAssetGallery assetIds={assetIds} onReference={handleReference} onDelete={(asset) => void handleDelete(asset)} deletingAssetId={deletingAssetId} /> : null}
    </main>
  )
}

export default ImageLibraryPage
