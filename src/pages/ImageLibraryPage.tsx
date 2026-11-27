import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ChatAssetGallery from '../components/ChatAssetGallery'
import { listChatImageAssets, type ChatAsset } from '../storage/chatAssets'
import './ImageLibraryPage.css'

type SourceFilter = 'all' | 'upload' | 'generated'

const ImageLibraryPage = () => {
  const navigate = useNavigate()
  const [source, setSource] = useState<SourceFilter>('all')
  const [assets, setAssets] = useState<ChatAsset[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [errorDetail, setErrorDetail] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const loadingTimer = window.setTimeout(() => {
      if (!active) return
      setStatus('loading')
      setErrorDetail(null)
    }, 0)
    void listChatImageAssets({ source, limit: 180 })
      .then((rows) => {
        if (!active) return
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
      window.clearTimeout(loadingTimer)
    }
  }, [source])

  const assetIds = useMemo(() => assets.map((asset) => asset.id), [assets])

  const handleReference = (asset: ChatAsset) => {
    sessionStorage.setItem('veyr.chat.pending-reference-assets.v1', JSON.stringify([asset.id]))
    navigate('/chat')
  }

  return (
    <main className="image-library-page">
      <header className="image-library-header">
        <button type="button" className="ghost" onClick={() => navigate('/')}>← 首页</button>
        <div>
          <h1 className="ui-title">图库</h1>
          <p>统一浏览上传图和生成图。原图保持私有，只在打开时读取临时地址。</p>
        </div>
        <button type="button" className="primary" onClick={() => navigate('/draw')}>去绘图</button>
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
      {assetIds.length > 0 ? <ChatAssetGallery assetIds={assetIds} onReference={handleReference} /> : null}
    </main>
  )
}

export default ImageLibraryPage
