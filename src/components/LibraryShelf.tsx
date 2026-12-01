import { Link } from 'react-router-dom'
import { useMemo, useState, type ChangeEvent } from 'react'
import {
  LIBRARY_SOURCE_TYPE_LABELS,
  normalizeLibraryTags,
  type LibraryFileStatus,
  type LibraryOrganizationUpdate,
  type LibrarySourceType,
} from '../storage/libraryFiles'

type Props = {
  files: LibraryFileStatus[]
  busy: boolean
  onUpload: (files: File[]) => void
  onContinue: (file: LibraryFileStatus) => void
  onBuildVector: (file: LibraryFileStatus) => void
  onRebuildVector: (file: LibraryFileStatus) => void
  onClearVector: (file: LibraryFileStatus) => void
  onSaveOrganization: (file: LibraryFileStatus, update: LibraryOrganizationUpdate) => Promise<void>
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

const sourceTypes = Object.entries(LIBRARY_SOURCE_TYPE_LABELS) as Array<[LibrarySourceType, string]>

const LibraryShelf = ({
  files,
  busy,
  onUpload,
  onContinue,
  onBuildVector,
  onRebuildVector,
  onClearVector,
  onSaveOrganization,
  onDelete,
}: Props) => {
  const ready = files.filter((file) => file.parseStatus === 'ready').length
  const pending = files.length - ready
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [sourceFilter, setSourceFilter] = useState<LibrarySourceType | 'all'>('all')
  const [editingFileId, setEditingFileId] = useState<string | null>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [sourceDraft, setSourceDraft] = useState<LibrarySourceType>('document')
  const [savingMeta, setSavingMeta] = useState(false)

  const tagStats = useMemo(() => {
    const counts = new Map<string, number>()
    files.forEach((file) => file.tags.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)))
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
  }, [files])

  const visibleFiles = useMemo(() => files.filter((file) => {
    if (activeTag && !file.tags.includes(activeTag)) return false
    if (sourceFilter !== 'all' && file.sourceType !== sourceFilter) return false
    return true
  }), [files, activeTag, sourceFilter])

  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files?.length) onUpload(Array.from(event.target.files))
    event.target.value = ''
  }

  const startEdit = (file: LibraryFileStatus) => {
    setEditingFileId(file.id)
    setTagDraft(file.tags.join(', '))
    setSourceDraft(file.sourceType)
  }

  const toggleSuggestedTag = (tag: string) => {
    const current = normalizeLibraryTags(tagDraft)
    const next = current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag]
    setTagDraft(next.join(', '))
  }

  const saveOrganization = async (file: LibraryFileStatus) => {
    setSavingMeta(true)
    try {
      await onSaveOrganization(file, { tags: normalizeLibraryTags(tagDraft), sourceType: sourceDraft })
      setEditingFileId(null)
    } finally {
      setSavingMeta(false)
    }
  }

  return (
    <section className="stash-library" aria-label="资料库">
      <div className="stash-section__top">
        <div>
          <strong>资料库 · {files.length}</strong>
          <p className="stash-library__summary">机器读取层 · 全文可搜 {ready}{pending > 0 ? ` · 待处理 ${pending}` : ''}</p>
        </div>
        <label className={busy ? 'stash-inline-btn stash-inline-btn--accent stash-library__upload is-disabled' : 'stash-inline-btn stash-inline-btn--accent stash-library__upload'}>
          + 上传文件
          <input type="file" accept=".txt,.md,.markdown,.pdf,.docx,.epub,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip" multiple disabled={busy} onChange={handleUpload} />
        </label>
      </div>
      <p className="stash-library__hint">
        标签只管检索范围，不改文件位置。直接点文件上的「标签」就能改；常用标签会自动出现在快速筛选里。来源类型单独保存，找原文时可以避开摘要和 Skill。
      </p>

      <div className="stash-library-filterbar" aria-label="资料库标签筛选">
        <div className="stash-library-tagstrip">
          <button type="button" className={activeTag === null ? 'stash-library-tag is-active' : 'stash-library-tag'} onClick={() => setActiveTag(null)}>全部</button>
          {tagStats.slice(0, 20).map(([tag, count]) => (
            <button type="button" key={tag} className={activeTag === tag ? 'stash-library-tag is-active' : 'stash-library-tag'} onClick={() => setActiveTag(activeTag === tag ? null : tag)}>
              {tag} <small>{count}</small>
            </button>
          ))}
        </div>
        <select aria-label="按来源类型筛选" value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value as LibrarySourceType | 'all')}>
          <option value="all">全部来源</option>
          {sourceTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      {files.length === 0 ? (
        <p className="stash-section__empty">机器资料库还是空的。可以上传 TXT / Markdown / PDF / DOCX / EPUB，或把有正文的收藏提升进来。</p>
      ) : visibleFiles.length === 0 ? (
        <p className="stash-section__empty">这个标签 / 来源组合暂时没有文件。</p>
      ) : (
        <div className="stash-library__list">
          {visibleFiles.map((file) => {
            const canContinue = Boolean(file.latestParseJobId) && ['pending', 'partial', 'failed', 'parsing'].includes(file.parseStatus)
            const vectorLabel = !file.activeProfileId
              ? '向量未配置'
              : file.chunkCount === 0
                ? '等待全文解析'
                : file.missingVectorCount === 0 && file.staleVectorCount === 0
                  ? `向量 ${file.vectorCount}/${file.chunkCount}`
                  : `向量 ${file.vectorCount}/${file.chunkCount} · 缺 ${file.missingVectorCount} · 旧 ${file.staleVectorCount}`
            const canBuildVector = Boolean(file.activeProfileId) && file.chunkCount > 0 && (file.missingVectorCount > 0 || file.staleVectorCount > 0)
            const editing = editingFileId === file.id
            return (
              <article key={file.id} className="stash-library-file">
                <div className="stash-library-file__main">
                  <strong>{file.fileName}</strong>
                  <span>{prettyBytes(file.sizeBytes)} · {file.parser || 'unknown'}</span>
                </div>
                <div className="stash-library-file__status">
                  <span className={`stash-chip stash-chip--library stash-chip--library-${file.parseStatus}`}>{parseLabel[file.parseStatus]}</span>
                  <span className="stash-chip">{LIBRARY_SOURCE_TYPE_LABELS[file.sourceType]}</span>
                  <span className="stash-chip">chunks {file.chunkCount}</span>
                  <span className="stash-chip">{vectorLabel}</span>
                </div>
                {file.tags.length ? (
                  <div className="stash-library-file__tags">
                    {file.tags.map((tag) => (
                      <button type="button" key={tag} className="stash-library-tag" onClick={() => setActiveTag(tag)}>#{tag}</button>
                    ))}
                  </div>
                ) : <span className="stash-library-file__untagged">还没标签</span>}

                {editing ? (
                  <div className="stash-library-meta-editor">
                    <label>
                      来源类型
                      <select value={sourceDraft} onChange={(event) => setSourceDraft(event.target.value as LibrarySourceType)}>
                        {sourceTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                    <label>
                      标签
                      <input
                        type="text"
                        value={tagDraft}
                        onChange={(event) => setTagDraft(event.target.value)}
                        placeholder="例如：Vern, 30K, 洛嘉"
                        enterKeyHint="done"
                      />
                    </label>
                    {tagStats.length ? (
                      <div className="stash-library-suggestions" aria-label="已有标签，点一下加入或移除">
                        {tagStats.slice(0, 16).map(([tag]) => {
                          const selected = normalizeLibraryTags(tagDraft).includes(tag)
                          return (
                            <button type="button" key={tag} className={selected ? 'stash-library-tag is-active' : 'stash-library-tag'} onClick={() => toggleSuggestedTag(tag)}>
                              {selected ? '✓ ' : '+'}{tag}
                            </button>
                          )
                        })}
                      </div>
                    ) : null}
                    <div className="stash-library-meta-editor__actions">
                      <button type="button" className="stash-inline-btn stash-inline-btn--accent" disabled={busy || savingMeta} onClick={() => void saveOrganization(file)}>
                        {savingMeta ? '保存中…' : '保存标签'}
                      </button>
                      <button type="button" className="stash-inline-btn" disabled={savingMeta} onClick={() => setEditingFileId(null)}>取消</button>
                    </div>
                  </div>
                ) : null}

                {file.latestParseError ? <p className="stash-library-file__error">{file.latestParseError}</p> : null}
                <div className="stash-library-file__actions">
                  <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => startEdit(file)}>标签</button>
                  {file.chunkCount > 0 ? <Link className="stash-inline-btn" to={`/library/${file.id}`}>阅读</Link> : null}
                  {canContinue ? (
                    <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => onContinue(file)}>
                      {file.latestParseJobStatus === 'paused'
                        ? '继续 OCR / 解析'
                        : file.parseStatus === 'failed' ? '重试解析' : '继续解析'}
                    </button>
                  ) : null}
                  {canBuildVector ? <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => onBuildVector(file)}>补建向量</button> : null}
                  {file.activeProfileId && file.chunkCount > 0 ? (
                    <>
                      <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => onRebuildVector(file)}>重建向量</button>
                      {file.vectorCount > 0 ? <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => onClearVector(file)}>清空向量</button> : null}
                    </>
                  ) : null}
                  <button type="button" className="stash-inline-btn stash-inline-btn--danger" disabled={busy} onClick={() => onDelete(file)}>移出资料库</button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default LibraryShelf
