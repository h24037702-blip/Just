import { Link } from 'react-router-dom'
import type { ChangeEvent } from 'react'
import type { LibraryFileStatus } from '../storage/libraryFiles'

type Props = {
  files: LibraryFileStatus[]
  busy: boolean
  onUpload: (files: File[]) => void
  onContinue: (file: LibraryFileStatus) => void
  onBuildVector: (file: LibraryFileStatus) => void
  onRebuildVector: (file: LibraryFileStatus) => void
  onClearVector: (file: LibraryFileStatus) => void
  onDelete: (file: LibraryFileStatus) => void
}

const parseLabel: Record<LibraryFileStatus['parseStatus'], string> = {
  pending: '待解析',
  parsing: '解析中',
  ready: '全文可搜',
  partial: '已解析一部分',
  failed: '解析失败',
  unsupported: '解析器待接',
}

const prettyBytes = (size: number | null) => {
  if (size == null) return '大小未知'
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

const LibraryShelf = ({ files, busy, onUpload, onContinue, onBuildVector, onRebuildVector, onClearVector, onDelete }: Props) => {
  const isEmptyFile = (file: LibraryFileStatus) => file.parseStatus === 'ready' && file.sizeBytes === 0 && file.chunkCount === 0
  const empty = files.filter(isEmptyFile).length
  const ready = files.filter((file) => file.parseStatus === 'ready' && !isEmptyFile(file)).length
  const pending = files.length - ready - empty
  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files?.length) onUpload(Array.from(event.target.files))
    event.target.value = ''
  }

  return (
    <section className="stash-library" aria-label="资料库">
      <div className="stash-section__top">
        <div>
          <strong>资料库 · {files.length}</strong>
          <p className="stash-library__summary">机器读取层 · 全文可搜 {ready}{empty > 0 ? ` · 空文件 ${empty}` : ''}{pending > 0 ? ` · 待处理 ${pending}` : ''}</p>
        </div>
        <label className={busy ? 'stash-inline-btn stash-inline-btn--accent stash-library__upload is-disabled' : 'stash-inline-btn stash-inline-btn--accent stash-library__upload'}>
          + 上传文件
          <input type="file" accept=".txt,.md,.markdown,.pdf,.docx,.epub,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip" multiple disabled={busy} onChange={handleUpload} />
        </label>
      </div>
      <p className="stash-library__hint">
        Stash 负责人类整理；这里负责文件、解析、全文检索和向量状态。当前支持 TXT / Markdown / PDF / DOCX / EPUB。PDF 保留页码定位；扫描 PDF 会复用当前视觉模型做 OCR，并支持暂停后续建。
      </p>
      {files.length === 0 ? (
        <p className="stash-section__empty">机器资料库还是空的。可以上传 TXT / Markdown / PDF / DOCX / EPUB，或把有正文的收藏提升进来。</p>
      ) : (
        <div className="stash-library__list">
          {files.map((file) => {
            const emptyFile = isEmptyFile(file)
            const canContinue = Boolean(file.latestParseJobId) && ['pending', 'partial', 'failed', 'parsing'].includes(file.parseStatus)
            const vectorLabel = !file.activeProfileId
              ? '向量未配置'
              : file.chunkCount === 0
                ? '等待全文解析'
                : file.missingVectorCount === 0 && file.staleVectorCount === 0
                  ? `向量 ${file.vectorCount}/${file.chunkCount}`
                  : `向量 ${file.vectorCount}/${file.chunkCount} · 缺 ${file.missingVectorCount} · 旧 ${file.staleVectorCount}`
            const canBuildVector = Boolean(file.activeProfileId) && file.chunkCount > 0 && (file.missingVectorCount > 0 || file.staleVectorCount > 0)
            return (
              <article key={file.id} className="stash-library-file">
                <div className="stash-library-file__main">
                  <strong>{file.fileName}</strong>
                  <span>{prettyBytes(file.sizeBytes)} · {file.parser || 'unknown'}</span>
                </div>
                <div className="stash-library-file__status">
                  <span className={`stash-chip stash-chip--library stash-chip--library-${file.parseStatus}`}>{emptyFile ? '空文件' : parseLabel[file.parseStatus]}</span>
                  <span className="stash-chip">chunks {file.chunkCount}</span>
                  <span className="stash-chip">{vectorLabel}</span>
                </div>
                {file.latestParseError ? <p className="stash-library-file__error">{file.latestParseError}</p> : null}
                {file.chunkCount > 0 ? <Link className="stash-inline-btn" to={`/library/${file.id}`}>阅读</Link> : null}
                {canContinue ? (
                  <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => onContinue(file)}>
                    {file.latestParseJobStatus === 'paused'
                      ? '继续 OCR / 解析'
                      : file.parseStatus === 'failed' ? '重试解析' : '继续解析'}
                  </button>
                ) : null}
                {canBuildVector ? (
                  <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => onBuildVector(file)}>
                    补建向量
                  </button>
                ) : null}
                {file.activeProfileId && file.chunkCount > 0 ? (
                  <>
                    <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => onRebuildVector(file)}>重建向量</button>
                    {file.vectorCount > 0 ? <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => onClearVector(file)}>清空向量</button> : null}
                  </>
                ) : null}
                <button type="button" className="stash-inline-btn stash-inline-btn--danger" disabled={busy} onClick={() => onDelete(file)}>移出资料库</button>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default LibraryShelf
