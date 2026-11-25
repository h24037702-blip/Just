import { useEffect, useRef, useState } from 'react'
import {
  createChatAssetSignedUrl,
  ensureChatAssetThumbnail,
  fetchChatAssets,
  type ChatAsset,
} from '../storage/chatAssets'
import './ChatAssetGallery.css'

type Props = {
  assetIds: string[]
  onReference?: (asset: ChatAsset) => void
}

const LazyAsset = ({ asset, onReference }: { asset: ChatAsset; onReference?: (asset: ChatAsset) => void }) => {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [visible, setVisible] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [originalUrl, setOriginalUrl] = useState<string | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const node = hostRef.current
    if (!node) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '600px 0px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    const load = async () => {
      try {
        // Signing the original URL is cheap and does not download the image. It is kept only
        // for the click-through target; the inline preview prefers the 512px WebP thumbnail.
        const original = await createChatAssetSignedUrl(asset, false)
        let previewAsset = asset
        if (asset.kind === 'image' && !asset.thumbnailPath) {
          previewAsset = await ensureChatAssetThumbnail(asset)
        }
        const preview = await createChatAssetSignedUrl(previewAsset, true)
        if (!cancelled) {
          setOriginalUrl(original)
          setPreviewUrl(preview)
        }
      } catch {
        if (!cancelled) setError(true)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [asset, visible])

  return (
    <div ref={hostRef} className="chat-asset-item">
      {asset.kind === 'image' ? (
        <div className="chat-image-frame" style={asset.width && asset.height ? { aspectRatio: `${asset.width} / ${asset.height}` } : undefined}>
          {previewUrl ? (
            <a href={originalUrl ?? previewUrl} target="_blank" rel="noreferrer" aria-label={`打开原图 ${asset.filename}`}>
              <img src={previewUrl} alt={asset.filename} loading="lazy" decoding="async" />
            </a>
          ) : error ? <span>图片读取失败</span> : <span>图片加载中…</span>}
        </div>
      ) : (
        originalUrl ? (
          <a className="chat-file-chip chat-file-link" href={originalUrl} target="_blank" rel="noreferrer">📎 {asset.filename}</a>
        ) : error ? <div className="chat-file-chip">文件读取失败</div> : <div className="chat-file-chip">📎 {asset.filename}</div>
      )}
      <div className="chat-asset-actions">
        <span>{asset.source === 'generated' ? '生成图' : asset.filename}</span>
        {onReference ? <button type="button" onClick={() => onReference(asset)}>引用</button> : null}
      </div>
    </div>
  )
}

const ChatAssetGallery = ({ assetIds, onReference }: Props) => {
  const [assets, setAssets] = useState<ChatAsset[]>([])
  const assetKey = assetIds.join('|')
  useEffect(() => {
    let cancelled = false
    void fetchChatAssets(assetIds)
      .then((rows) => { if (!cancelled) setAssets(rows) })
      .catch((error) => console.warn('读取聊天附件失败', error))
    return () => { cancelled = true }
  // Reload is intentionally keyed by the serialized attachment-id list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetKey])
  if (!assetIds.length) return null
  return <div className="chat-asset-gallery">{assets.map((asset) => <LazyAsset key={asset.id} asset={asset} onReference={onReference} />)}</div>
}

export default ChatAssetGallery
