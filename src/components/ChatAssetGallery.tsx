import { useEffect, useRef, useState } from 'react'
import {
  createChatAssetSignedUrl,
  ensureChatAssetThumbnail,
  fetchChatAssets,
  type ChatAsset,
} from '../storage/chatAssets'
import { continueLibraryParse, listPromotedChatAssetIds, promoteChatAssetToLibrary } from '../storage/libraryFiles'
import { getDataSaverEnabled } from '../lib/dataSaver'
import './ChatAssetGallery.css'

type Props = {
  assetIds: string[]
  onReference?: (asset: ChatAsset) => void
  onDelete?: (asset: ChatAsset) => void
  onSetSticker?: (asset: ChatAsset) => void
  deletingAssetId?: string | null
}

const LazyAsset = ({ asset, onReference, onDelete, onSetSticker, deleting, promoted, promoting, onPromote }: { asset: ChatAsset; onReference?: (asset: ChatAsset) => void; onDelete?: (asset: ChatAsset) => void; onSetSticker?: (asset: ChatAsset) => void; deleting: boolean; promoted: boolean; promoting: boolean; onPromote: (asset: ChatAsset) => void }) => {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver !== 'function')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [originalUrl, setOriginalUrl] = useState<string | null>(null)
  const [thumbnailUnavailable, setThumbnailUnavailable] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    const node = hostRef.current
    if (!node) return
    if (typeof IntersectionObserver !== 'function') return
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
          if (getDataSaverEnabled()) {
            if (!cancelled) {
              setOriginalUrl(original)
              setPreviewUrl(null)
              setThumbnailUnavailable(true)
            }
            return
          }
          previewAsset = await ensureChatAssetThumbnail(asset)
        }
        const preview = await createChatAssetSignedUrl(previewAsset, true)
        if (!cancelled) {
          setOriginalUrl(original)
          setPreviewUrl(preview)
          setThumbnailUnavailable(false)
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
          ) : thumbnailUnavailable && originalUrl ? (
            <a href={originalUrl} target="_blank" rel="noreferrer" aria-label={`打开原图 ${asset.filename}`}>
              无缩略图 · 点开原图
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
        {asset.kind === 'image' && onSetSticker ? <button type="button" onClick={() => onSetSticker(asset)}>设为表情包</button> : null}
        {onDelete ? <button type="button" disabled={deleting} onClick={() => onDelete(asset)}>{deleting ? '删除中…' : '删除'}</button> : null}
        {asset.kind === 'file' ? (
          <button type="button" disabled={promoted || promoting} onClick={() => onPromote(asset)}>
            {promoted ? '已在资料库' : promoting ? '保存中…' : '存入资料库'}
          </button>
        ) : null}
      </div>
    </div>
  )
}

const ChatAssetGallery = ({ assetIds, onReference, onDelete, onSetSticker, deletingAssetId = null }: Props) => {
  const [assets, setAssets] = useState<ChatAsset[]>([])
  const [promotedIds, setPromotedIds] = useState<Set<string>>(new Set())
  const [promotingId, setPromotingId] = useState<string | null>(null)
  const assetKey = assetIds.join('|')
  useEffect(() => {
    let cancelled = false
    void Promise.all([fetchChatAssets(assetIds), listPromotedChatAssetIds(assetIds)])
      .then(([rows, promoted]) => {
        if (!cancelled) {
          setAssets(rows)
          setPromotedIds(promoted)
        }
      })
      .catch((error) => console.warn('读取聊天附件失败', error))
    return () => { cancelled = true }
  // Reload is intentionally keyed by the serialized attachment-id list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetKey])

  const handlePromote = async (asset: ChatAsset) => {
    if (promotingId || asset.kind !== 'file') return
    setPromotingId(asset.id)
    try {
      const result = await promoteChatAssetToLibrary(asset.id)
      if (result.parseJobId) await continueLibraryParse(result.parseJobId)
      setPromotedIds((current) => new Set(current).add(asset.id))
    } catch (error) {
      console.warn('聊天附件存入资料库失败', error)
      window.alert(error instanceof Error ? error.message : '聊天附件存入资料库失败')
    } finally {
      setPromotingId(null)
    }
  }

  if (!assetIds.length) return null
  return (
    <div className="chat-asset-gallery">
      {assets.map((asset) => (
        <LazyAsset
          key={asset.id}
          asset={asset}
          onReference={onReference}
          onDelete={onDelete}
          onSetSticker={onSetSticker}
          deleting={deletingAssetId === asset.id}
          promoted={promotedIds.has(asset.id)}
          promoting={promotingId === asset.id}
          onPromote={handlePromote}
        />
      ))}
    </div>
  )
}

export default ChatAssetGallery
