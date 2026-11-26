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

  useEffect(() => {
    let active = true
    setStatus('loading')
    void listChatImageAssets({ source, limit: 180 })
      .then((rows) => {
        if (!active) return
        setAssets(rows)
        setStatus('ready')
      })
      .catch((error) => {
        console.warn('加载图像库失败', error)
        if (active) setStatus('error')
      })
    return () => { active = false }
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
          <h1 className="ui-title">图像</h1>
          <p>聊天上传与生成图片的私有资产视图。消息仍只保存稳定 asset id，打开原图时才签临时 URL。</p>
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

      {status === 'loading' ? <div className="empty-state">正在读取图像资产…</div> : null}
      {status === 'error' ? <div className="field-error">图像资产读取失败。</div> : null}
      {status === 'ready' && assetIds.length === 0 ? <div className="empty-state">这里还没有图片。</div> : null}
      {assetIds.length > 0 ? <ChatAssetGallery assetIds={assetIds} onReference={handleReference} /> : null}
    </main>
  )
}

export default ImageLibraryPage
