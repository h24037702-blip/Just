import { useEffect, useState } from 'react'
import { downloadTextArtifact, saveTextArtifactToLibrary, type ArtifactFormat } from '../lib/fileArtifacts'
import './FileArtifactDialog.css'

type Props = {
  open: boolean
  initialName: string
  initialContent: string
  title?: string
  onClose: () => void
}

const FileArtifactDialog = ({ open, initialName, initialContent, title = '保存为文件', onClose }: Props) => {
  const [name, setName] = useState(initialName)
  const [content, setContent] = useState(initialContent)
  const [format, setFormat] = useState<ArtifactFormat>('md')
  const [status, setStatus] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(initialName)
    setContent(initialContent)
    setFormat('md')
    setStatus(null)
  }, [open, initialName, initialContent])

  if (!open) return null

  const saveLibrary = async () => {
    if (!content.trim()) return
    setSaving(true)
    setStatus(null)
    try {
      await saveTextArtifactToLibrary(name, format, content)
      setStatus('已保存到资料库，并进入解析队列。')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '保存到资料库失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="file-artifact-backdrop" role="presentation" onClick={onClose}>
      <section className="file-artifact-dialog glass-card" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="file-artifact-header"><div><h3>{title}</h3><p>可以直接下载，也可以送进资料库继续检索、引用或加入 RP。</p></div><button type="button" className="ghost" onClick={onClose}>关闭</button></div>
        <div className="file-artifact-fields">
          <label><span>文件名</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label><span>格式</span><select value={format} onChange={(event) => setFormat(event.target.value as ArtifactFormat)}><option value="md">Markdown</option><option value="txt">TXT</option><option value="json">JSON</option><option value="csv">CSV</option></select></label>
        </div>
        <textarea rows={12} value={content} onChange={(event) => setContent(event.target.value)} />
        <div className="file-artifact-actions">
          <button type="button" className="ghost" disabled={!content.trim()} onClick={() => { const fileName = downloadTextArtifact(name, format, content); setStatus(`已下载 ${fileName}`) }}>下载文件</button>
          <button type="button" className="primary" disabled={saving || !content.trim()} onClick={() => void saveLibrary()}>{saving ? '保存中…' : '保存到资料库'}</button>
        </div>
        {status ? <p className="file-artifact-status">{status}</p> : null}
      </section>
    </div>
  )
}

export default FileArtifactDialog
