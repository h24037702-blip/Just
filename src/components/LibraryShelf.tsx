import { Link } from 'react-router-dom'
import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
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
  onBatchUpdateTags: (fileIds: string[], tags: string[], mode: 'add' | 'remove') => Promise<void>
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
const PAGE_SIZES = [12, 24, 48]

const LibraryShelf = ({
  files,
  busy,
  onUpload,
  onContinue,
  onBuildVector,
  onRebuildVector,
  onClearVector,
  onSaveOrganization,
  onBatchUpdateTags,
  onDelete,
}: Props) => {
  const ready = files.filter((file) => file.parseStatus === 'ready').length
  const pending = files.length - ready
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [sourceFilter, setSourceFilter] = useState<LibrarySourceType | 'all'>('all')
  const [fileQuery, setFileQuery] = useState('')
  const [editingFileId, setEditingFileId] = useState<string | null>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [sourceDraft, setSourceDraft] = useState<LibrarySourceType>('document')
  const [savingMeta, setSavingMeta] = useState(false)
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [batchTagDraft, setBatchTagDraft] = useState('')
  const [batchSaving, setBatchSaving] = useState(false)
  const [pageSize, setPageSize] = useState(12)
  const [page, setPage] = useState(1)
  const [numberedView, setNumberedView] = useState(false)

  const sequenceById = useMemo(
    () => new Map(files.map((file, index) => [file.id, index + 1] as const)),
    [files],
  )

  const tagStats = useMemo(() => {
    const counts = new Map<string, number>()
    files.forEach((file) => file.tags.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)))
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
  }, [files])

  const visibleFiles = useMemo(() => {
    const query = fileQuery.trim().toLocaleLowerCase('zh-CN')
    return files.filter((file) => {
      if (activeTag && !file.tags.includes(activeTag)) return false
      if (sourceFilter !== 'all' && file.sourceType !== sourceFilter) return false
      if (query) {
        const matched = file.fileName.toLocaleLowerCase('zh-CN').includes(query)
          || file.tags.some((tag) => tag.toLocaleLowerCase('zh-CN').includes(query))
        if (!matched) return false
      }
      return true
    })
  }, [files, activeTag, sourceFilter, fileQuery])

  const pageCount = Math.max(1, Math.ceil(visibleFiles.length / pageSize))
  const safePage = Math.min(page, pageCount)
  const pagedFiles = useMemo(
    () => visibleFiles.slice((safePage - 1) * pageSize, safePage * pageSize),
    [visibleFiles, safePage, pageSize],
  )

  useEffect(() => {
    setPage(1)
  }, [activeTag, sourceFilter, fileQuery, pageSize])

  useEffect(() => {
    if (page > pageCount) setPage(pageCount)
  }, [page, pageCount])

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

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectCurrentPage = () => {
    setSelectedIds((current) => {
      const next = new Set(current)
      pagedFiles.forEach((file) => next.add(file.id))
      return next
    })
  }

  const runBatchTags = async (mode: 'add' | 'remove') => {
    const tags = normalizeLibraryTags(batchTagDraft)
    if (!selectedIds.size || !tags.length) return
    setBatchSaving(true)
    try {
      await onBatchUpdateTags([...selectedIds], tags, mode)
      setBatchTagDraft('')
      setSelectedIds(new Set())
    } finally {
      setBatchSaving(false)
    }
  }

  return (
    <section className="stash-library" aria-label="资料库">
      <div className="stash-section__top">
        <div>
          <strong>资料库 · {files.length}</strong>
          <p className="stash-library__summary">机器读取层 · 全文可搜 {ready}{pending > 0 ? ` · 待处理 ${pending}` : ''}</p>
        </div>
        <div className="stash-library__top-actions">
          <button
            type="button"
            className={numberedView ? 'stash-inline-btn stash-inline-btn--accent' : 'stash-inline-btn'}
            onClick={() => setNumberedView((value) => !value)}
          >
            {numberedView ? '隐藏序号' : '显示序号'}
          </button>
          <button
            type="button"
            className={batchMode ? 'stash-inline-btn stash-inline-btn--accent' : 'stash-inline-btn'}
            onClick={() => {
              setBatchMode((value) => !value)
              setSelectedIds(new Set())
            }}
            disabled={busy}
          >
            {batchMode ? '退出批量' : '批量管理'}
          </button>
          <label className={busy ? 'stash-inline-btn stash-inline-btn--accent stash-library__upload is-disabled' : 'stash-inline-btn stash-inline-btn--accent stash-library__upload'}>
            + 上传文件
            <input
              type="file"
              className="stash-library__native-file-input"
              aria-label="上传本地资料文件"
              accept=".txt,.md,.markdown,.pdf,.docx,.epub,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip"
              multiple
              disabled={busy}
              onChange={handleUpload}
            />
          </label>
        </div>
      </div>

      <p className="stash-library__hint">
        <strong>库读</strong>只负责直接开放 Library；<strong>自建章</strong>才会尝试本地定位阅读分段，失败就回到 Library 纠正。两词可连写为<strong>库读自建章</strong>。需要忘书名时可用当前资料库顺序：<strong>书1 </strong> / <strong>书一 </strong>，序号后必须有空格；它只是当前排序位置，不绑定永久 file_id。点「显示序号」可在书名前看到同一套顺序。
      </p>

      <div className="stash-library-filterbar" aria-label="资料库标签筛选">
        <input
          type="search"
          className="stash-library-file-search"
          value={fileQuery}
          onChange={(event) => setFileQuery(event.target.value)}
          placeholder="搜书名 / 标签"
          aria-label="搜索资料库文件"
        />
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

      {batchMode ? (
        <div className="stash-library-batch">
          <div className="stash-library-batch__top">
            <strong>已选 {selectedIds.size} 本</strong>
            <button type="button" className="stash-inline-btn" onClick={selectCurrentPage}>选中本页</button>
            <button type="button" className="stash-inline-btn" onClick={() => setSelectedIds(new Set())}>清空选择</button>
          </div>
          <div className="stash-library-batch__controls">
            <input
              type="text"
              value={batchTagDraft}
              onChange={(event) => setBatchTagDraft(event.target.value)}
              placeholder="标签，逗号分隔，例如：海魂, 40K"
            />
            <button type="button" className="stash-inline-btn stash-inline-btn--accent" disabled={batchSaving || !selectedIds.size || !normalizeLibraryTags(batchTagDraft).length} onClick={() => void runBatchTags('add')}>
              批量添加
            </button>
            <button type="button" className="stash-inline-btn" disabled={batchSaving || !selectedIds.size || !normalizeLibraryTags(batchTagDraft).length} onClick={() => void runBatchTags('remove')}>
              批量移除
            </button>
          </div>
        </div>
      ) : null}

      {files.length === 0 ? (
        <p className="stash-section__empty">机器资料库还是空的。可以上传 TXT / Markdown / PDF / DOCX / EPUB，或把有正文的收藏提升进来。</p>
      ) : visibleFiles.length === 0 ? (
        <p className="stash-section__empty">这个搜索 / 标签 / 来源组合暂时没有文件。</p>
      ) : (
        <>
          <div className="stash-library__list">
            {pagedFiles.map((file) => {
              const canContinue = Boolean(file.latestParseJobId) && ['pending', 'partial', 'failed', 'parsing'].includes(file.parseStatus)
              const vectorLabel = !file.activeProfileId
                ? '当前向量索引未启用'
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
                    <div className="stash-library-file__title">
                      {batchMode ? (
                        <input
                          type="checkbox"
                          checked={selectedIds.has(file.id)}
                          onChange={() => toggleSelected(file.id)}
                          aria-label={`选择 ${file.fileName}`}
                        />
                      ) : null}
                      {numberedView ? (
                        <span className="stash-library-file__sequence" aria-label={`资料库序号 ${sequenceById.get(file.id) ?? 0}`}>
                          {String(sequenceById.get(file.id) ?? 0).padStart(Math.max(2, String(files.length).length), '0')}
                        </span>
                      ) : null}
                      <strong>{file.fileName}</strong>
                    </div>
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
                        标签 / 短名
                        <input
                          type="text"
                          value={tagDraft}
                          onChange={(event) => setTagDraft(event.target.value)}
                          placeholder="例如：海魂, 40K, 小说"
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
                    <button type="button" className="stash-inline-btn" disabled={busy} onClick={() => startEdit(file)}>编辑标签 / 来源</button>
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

          <div className="stash-library-pagination" aria-label="资料库分页">
            <span>共 {visibleFiles.length} 本 · 第 {safePage}/{pageCount} 页</span>
            <div>
              <button type="button" className="stash-inline-btn" disabled={safePage <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>← 上一页</button>
              <button type="button" className="stash-inline-btn" disabled={safePage >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>下一页 →</button>
              <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))} aria-label="每页显示数量">
                {PAGE_SIZES.map((size) => <option key={size} value={size}>每页 {size}</option>)}
              </select>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

export default LibraryShelf
