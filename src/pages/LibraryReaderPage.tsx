import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { callMcpTool, type McpAuth } from '../lib/mcpTools'
import {
  LIBRARY_READER_PROGRESS_PREFIX,
  hasExplicitLibrarySpoilerOverrideIntent,
  noteLibraryReaderVisibleChunk,
} from '../lib/librarySpoilerBoundary'
import { supabase } from '../supabase/client'
import './LibraryReaderPage.css'

type LibraryFileMeta = {
  id: string
  file_name: string
  mime_type: string | null
  parse_status: string
  parser: string | null
  parser_version: string | null
  page_count: number | null
  metadata: Record<string, unknown> | null
}

type LibraryChunk = {
  id: string
  chunk_index: number
  content: string
  heading: string | null
  chapter: string | null
  page_start: number | null
  page_end: number | null
  start_offset: number | null
  end_offset: number | null
  source_locator: Record<string, unknown> | null
}

type ReadPayload = {
  file: LibraryFileMeta
  chunks: LibraryChunk[]
  next_chunk: number | null
}

type FileSearchHit = {
  chunk_id: string
  chunk_index: number
  content: string
  heading: string | null
  chapter: string | null
  page_start: number | null
  page_end: number | null
}

type TocSection = {
  key: string
  label: string
  start_chunk: number
  end_chunk: number
  page_start: number | null
  page_end: number | null
}

type TocPayload = {
  file: LibraryFileMeta
  mode: 'document' | 'pages' | 'chunks' | 'empty'
  section_size: number | null
  size_kind: 'chapter' | 'pages' | 'chunks' | null
  sections: TocSection[]
}


const CHUNKS_PER_PAGE = 12
const READER_PROGRESS_PREFIX = LIBRARY_READER_PROGRESS_PREFIX
const READER_SEGMENT_SIZE_PREFIX = 'veyr.library.reader.segment-size.v1:'
const READER_SECTION_NAMES_PREFIX = 'veyr.library.reader.section-names.v1:'

const parseJson = (value: string): unknown => {
  try { return JSON.parse(value) } catch { return null }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

const numberParam = (value: string | null): number | null => {
  if (value === null || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null
}

const readStoredStartChunk = (fileId: string): number | null => {
  if (!fileId || typeof window === 'undefined') return null
  try {
    return numberParam(window.localStorage.getItem(`${READER_PROGRESS_PREFIX}${fileId}`))
  } catch {
    return null
  }
}

const storeStartChunk = (fileId: string, start: number) => {
  if (!fileId || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${READER_PROGRESS_PREFIX}${fileId}`, String(Math.max(0, start)))
  } catch {
    // Reading still works when localStorage is blocked.
  }
}

const readStoredSegmentSize = (fileId: string): number | null => {
  if (!fileId || typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(`${READER_SEGMENT_SIZE_PREFIX}${fileId}`)
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isInteger(parsed) && parsed >= 5 && parsed <= 120 ? parsed : null
  } catch {
    return null
  }
}

const storeSegmentSize = (fileId: string, size: number | null) => {
  if (!fileId || typeof window === 'undefined') return
  try {
    if (size === null) window.localStorage.removeItem(`${READER_SEGMENT_SIZE_PREFIX}${fileId}`)
    else window.localStorage.setItem(`${READER_SEGMENT_SIZE_PREFIX}${fileId}`, String(size))
  } catch {
    // Reader settings are optional.
  }
}

const readStoredSectionNames = (fileId: string): Record<string, string> => {
  if (!fileId || typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(`${READER_SECTION_NAMES_PREFIX}${fileId}`)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Boolean(entry[1].trim())),
    )
  } catch {
    return {}
  }
}

const storeSectionNames = (fileId: string, names: Record<string, string>) => {
  if (!fileId || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${READER_SECTION_NAMES_PREFIX}${fileId}`, JSON.stringify(names))
  } catch {
    // Reader settings are optional.
  }
}

const locatorLabel = (chunk: LibraryChunk) => {
  if (chunk.page_start !== null) {
    return chunk.page_end && chunk.page_end !== chunk.page_start
      ? `第 ${chunk.page_start}–${chunk.page_end} 页`
      : `第 ${chunk.page_start} 页`
  }
  const locator = asRecord(chunk.source_locator)
  const href = typeof locator.href === 'string' ? locator.href : ''
  if (href) return href
  if (chunk.chapter) return chunk.chapter
  if (chunk.heading) return chunk.heading
  return `chunk ${chunk.chunk_index}`
}

const readAuth = async (): Promise<McpAuth> => {
  if (!supabase) throw new Error('Supabase 尚未配置')
  const { data, error } = await supabase.auth.getSession()
  const accessToken = data.session?.access_token
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (error || !accessToken || !anonKey) throw new Error('登录状态或 Supabase 配置不可用')
  return { accessToken, anonKey }
}

const LibraryReaderPage = () => {
  const navigate = useNavigate()
  const { fileId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const targetChunk = numberParam(searchParams.get('chunk'))
  const hitChunkId = searchParams.get('hit')?.trim() || null
  const explicitStart = numberParam(searchParams.get('start'))
  const routeStart = explicitStart ?? (targetChunk === null ? null : Math.max(0, targetChunk - 3))
  const initialStart = routeStart ?? readStoredStartChunk(fileId) ?? 0

  const [startChunk, setStartChunk] = useState(initialStart)
  const [payload, setPayload] = useState<ReadPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [jumpChunkDraft, setJumpChunkDraft] = useState('')
  const [readerNotice, setReaderNotice] = useState<string | null>(null)
  const [activeTargetChunk, setActiveTargetChunk] = useState<number | null>(targetChunk)
  const [activeHitChunkId, setActiveHitChunkId] = useState<string | null>(hitChunkId)
  const [fileQuery, setFileQuery] = useState('')
  const [fileHits, setFileHits] = useState<FileSearchHit[]>([])
  const [fileSearchStatus, setFileSearchStatus] = useState<'idle' | 'loading' | 'ready'>('idle')
  const [fileSearchError, setFileSearchError] = useState<string | null>(null)
  const [toc, setToc] = useState<TocPayload | null>(null)
  const [tocLoading, setTocLoading] = useState(false)
  const [tocError, setTocError] = useState<string | null>(null)
  const [segmentSizeDraft, setSegmentSizeDraft] = useState(() => {
    const stored = readStoredSegmentSize(fileId)
    return stored === null ? '' : String(stored)
  })
  const [sectionNames, setSectionNames] = useState<Record<string, string>>(() => readStoredSectionNames(fileId))
  const [activeSectionKey, setActiveSectionKey] = useState<string | null>(null)

  const load = useCallback(async (start: number, endChunk: number | null = null) => {
    if (!fileId) return
    setLoading(true)
    setError(null)
    try {
      const auth = await readAuth()
      const result = await callMcpTool(auth, 'library_read', JSON.stringify({
        file_id: fileId,
        start_chunk: start,
        limit: endChunk === null
          ? CHUNKS_PER_PAGE
          : Math.max(1, Math.min(CHUNKS_PER_PAGE, endChunk - start + 1)),
        // Direct Reader navigation is the act of reading forward itself.
        allow_spoilers: true,
      }), undefined, { allowLibrarySpoilers: true })
      if (!result.ok) throw new Error(result.text || '读取资料库失败')
      const parsed = parseJson(result.text)
      const row = asRecord(parsed)
      const file = asRecord(row.file) as LibraryFileMeta
      const chunks = Array.isArray(row.chunks) ? row.chunks as LibraryChunk[] : []
      const next = typeof row.next_chunk === 'number' ? row.next_chunk : null
      setPayload({ file, chunks, next_chunk: next })
      setStartChunk(start)
      storeStartChunk(fileId, start)
      const lastVisible = chunks.at(-1)?.chunk_index
      if (typeof lastVisible === 'number') noteLibraryReaderVisibleChunk(fileId, lastVisible)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '读取资料库失败')
    } finally {
      setLoading(false)
    }
  }, [fileId])

  const loadToc = useCallback(async (requestedSize: number | null = readStoredSegmentSize(fileId)) => {
    if (!fileId) return
    setTocLoading(true)
    setTocError(null)
    try {
      const auth = await readAuth()
      const args: Record<string, unknown> = { file_id: fileId }
      if (requestedSize !== null) {
        args.pages_per_section = requestedSize
        args.chunks_per_section = requestedSize
      }
      const result = await callMcpTool(auth, 'library_toc', JSON.stringify(args))
      if (!result.ok) throw new Error(result.text || '读取目录失败')
      const row = asRecord(parseJson(result.text))
      const sections = (Array.isArray(row.sections) ? row.sections : []).map((value) => {
        const section = asRecord(value)
        return {
          key: String(section.key ?? ''),
          label: String(section.label ?? ''),
          start_chunk: Number(section.start_chunk ?? 0),
          end_chunk: Number(section.end_chunk ?? 0),
          page_start: typeof section.page_start === 'number' ? section.page_start : null,
          page_end: typeof section.page_end === 'number' ? section.page_end : null,
        }
      }).filter((section): section is TocSection =>
        Boolean(section.key)
        && Boolean(section.label)
        && Number.isInteger(section.start_chunk)
        && Number.isInteger(section.end_chunk)
        && section.start_chunk >= 0
        && section.end_chunk >= section.start_chunk
      )
      const nextToc: TocPayload = {
        file: asRecord(row.file) as LibraryFileMeta,
        mode: row.mode === 'document' || row.mode === 'pages' || row.mode === 'chunks' ? row.mode : 'empty',
        section_size: typeof row.section_size === 'number' ? row.section_size : null,
        size_kind: row.size_kind === 'chapter' || row.size_kind === 'pages' || row.size_kind === 'chunks' ? row.size_kind : null,
        sections,
      }
      setToc(nextToc)
      const cursor = routeStart ?? readStoredStartChunk(fileId) ?? 0
      const containing = sections.find((section) => cursor >= section.start_chunk && cursor <= section.end_chunk)
      setActiveSectionKey(containing?.key ?? null)
    } catch (cause) {
      setTocError(cause instanceof Error ? cause.message : '读取目录失败')
    } finally {
      setTocLoading(false)
    }
  }, [fileId, routeStart])

  useEffect(() => {
    const entryStart = routeStart ?? readStoredStartChunk(fileId) ?? 0
    setActiveTargetChunk(targetChunk)
    setActiveHitChunkId(hitChunkId)
    setJumpChunkDraft(targetChunk === null ? '' : String(targetChunk))
    setSegmentSizeDraft(readStoredSegmentSize(fileId)?.toString() ?? '')
    setSectionNames(readStoredSectionNames(fileId))
    setActiveSectionKey(null)
    void load(entryStart)
    void loadToc()
    // URL target state is consumed when entering a file; later in-reader jumps update state explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId])

  const visibleRange = useMemo(() => {
    if (!payload?.chunks.length) return null
    return {
      first: payload.chunks[0].chunk_index,
      last: payload.chunks[payload.chunks.length - 1].chunk_index,
    }
  }, [payload])

  const activeSection = useMemo(
    () => toc?.sections.find((section) => section.key === activeSectionKey) ?? null,
    [activeSectionKey, toc],
  )

  const sectionLabel = useCallback(
    (section: TocSection) => sectionNames[section.key]?.trim() || section.label,
    [sectionNames],
  )

  const canGoPrevious = activeSection ? startChunk > activeSection.start_chunk : startChunk > 0
  const canGoNext = Boolean(
    payload?.next_chunk !== null
    && payload?.next_chunk !== undefined
    && (!activeSection || payload.next_chunk <= activeSection.end_chunk),
  )

  const goPrevious = () => {
    const floor = activeSection?.start_chunk ?? 0
    void load(Math.max(floor, startChunk - CHUNKS_PER_PAGE), activeSection?.end_chunk ?? null)
  }
  const goNext = () => {
    if (canGoNext && payload?.next_chunk !== null && payload?.next_chunk !== undefined) {
      void load(payload.next_chunk, activeSection?.end_chunk ?? null)
    }
  }

  const handleRestart = () => {
    setActiveTargetChunk(null)
    setActiveHitChunkId(null)
    setJumpChunkDraft('')
    setSearchParams({}, { replace: true })
    setActiveSectionKey(toc?.sections[0]?.key ?? null)
    void load(0, toc?.sections[0]?.end_chunk ?? null)
  }

  const handleJumpChunk = () => {
    const target = Number(jumpChunkDraft)
    if (!Number.isInteger(target) || target < 0) {
      setReaderNotice('请输入 0 或更大的 chunk 编号')
      return
    }
    setReaderNotice(null)
    setActiveTargetChunk(target)
    setActiveHitChunkId(null)
    const containing = toc?.sections.find((section) => target >= section.start_chunk && target <= section.end_chunk) ?? null
    setActiveSectionKey(containing?.key ?? null)
    setSearchParams({ chunk: String(target), start: String(target) }, { replace: true })
    void load(target, containing?.end_chunk ?? null)
  }

  const handleFileSearch = async () => {
    const clean = fileQuery.trim()
    if (!clean || !fileId) return
    setFileSearchStatus('loading')
    setFileSearchError(null)
    try {
      const auth = await readAuth()
      const explicitSpoilerSearch = hasExplicitLibrarySpoilerOverrideIntent(clean)
      const result = await callMcpTool(auth, 'library_search', JSON.stringify({
        query: clean,
        file_id: fileId,
        limit: 12,
        neighbors: 0,
        allow_spoilers: explicitSpoilerSearch,
      }), undefined, { allowLibrarySpoilers: explicitSpoilerSearch })
      if (!result.ok) throw new Error(result.text || '本文搜索失败')
      const parsed = asRecord(parseJson(result.text))
      const rows = Array.isArray(parsed.results) ? parsed.results : []
      const hits = rows.map((value) => {
        const row = asRecord(value)
        return {
          chunk_id: typeof row.chunk_id === 'string' ? row.chunk_id : '',
          chunk_index: typeof row.chunk_index === 'number' ? row.chunk_index : Number(row.chunk_index ?? -1),
          content: typeof row.content === 'string' ? row.content : '',
          heading: typeof row.heading === 'string' ? row.heading : null,
          chapter: typeof row.chapter === 'string' ? row.chapter : null,
          page_start: typeof row.page_start === 'number' ? row.page_start : null,
          page_end: typeof row.page_end === 'number' ? row.page_end : null,
        }
      }).filter((row): row is FileSearchHit => Boolean(row.chunk_id) && Number.isInteger(row.chunk_index) && row.chunk_index >= 0)
      setFileHits(hits)
      setFileSearchStatus('ready')
    } catch (cause) {
      setFileHits([])
      setFileSearchError(cause instanceof Error ? cause.message : '本文搜索失败')
      setFileSearchStatus('ready')
    }
  }

  const handleFileHit = (hit: FileSearchHit) => {
    const start = Math.max(0, hit.chunk_index - 3)
    setActiveTargetChunk(hit.chunk_index)
    setActiveHitChunkId(hit.chunk_id)
    setJumpChunkDraft(String(hit.chunk_index))
    const containing = toc?.sections.find((section) => hit.chunk_index >= section.start_chunk && hit.chunk_index <= section.end_chunk) ?? null
    setActiveSectionKey(containing?.key ?? null)
    const boundedStart = containing ? Math.max(containing.start_chunk, start) : start
    setSearchParams({ chunk: String(hit.chunk_index), hit: hit.chunk_id, start: String(boundedStart) }, { replace: true })
    void load(boundedStart, containing?.end_chunk ?? null)
  }

  const handleOpenSection = (section: TocSection) => {
    setActiveSectionKey(section.key)
    setActiveTargetChunk(section.start_chunk)
    setActiveHitChunkId(null)
    setJumpChunkDraft(String(section.start_chunk))
    setSearchParams({ chunk: String(section.start_chunk), start: String(section.start_chunk) }, { replace: true })
    void load(section.start_chunk, section.end_chunk)
  }

  const handleApplySegmentSize = () => {
    const clean = segmentSizeDraft.trim()
    if (!clean) {
      storeSegmentSize(fileId, null)
      setReaderNotice('已恢复自动分段。')
      void loadToc(null)
      return
    }
    const parsed = Number(clean)
    if (!Number.isInteger(parsed) || parsed < 5 || parsed > 120) {
      setReaderNotice('每段大小请输入 5–120 之间的整数。')
      return
    }
    storeSegmentSize(fileId, parsed)
    setReaderNotice(`已把这本文件的分段大小设为 ${parsed}。`)
    void loadToc(parsed)
  }

  const handleResetSegmentSize = () => {
    setSegmentSizeDraft('')
    storeSegmentSize(fileId, null)
    setReaderNotice('已恢复自动分段。')
    void loadToc(null)
  }

  const handleRenameSection = (section: TocSection) => {
    const current = sectionLabel(section)
    const next = window.prompt('给这一段起一个更好记的名字', current)
    if (next === null) return
    const clean = next.trim()
    const updated = { ...sectionNames }
    if (!clean || clean === section.label) delete updated[section.key]
    else updated[section.key] = clean
    setSectionNames(updated)
    storeSectionNames(fileId, updated)
  }

  const handleCopyVisible = async () => {
    if (!payload?.chunks.length) return
    const text = [
      `# ${payload.file.file_name}`,
      ...payload.chunks.flatMap((chunk) => [
        `\n## ${chunk.chapter || chunk.heading || `chunk ${chunk.chunk_index}`} · ${locatorLabel(chunk)}`,
        chunk.content,
      ]),
    ].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setReaderNotice(`已复制 ${payload.chunks.length} 个 chunk`)
    } catch (cause) {
      console.warn('复制资料库段落失败', cause)
      setReaderNotice('复制失败')
    }
  }

  return (
    <main className="library-reader-page">
      <header className="library-reader-header">
        <div className="library-reader-header__actions">
          <button type="button" className="ghost" onClick={() => navigate('/stash')}>← 资料库</button>
          <button type="button" className="ghost" onClick={() => navigate('/search')}>搜索</button>
        </div>
        <div className="library-reader-title">
          <p className="library-reader-kicker">VEYR LIBRARY READER</p>
          <h1 className="ui-title">{payload?.file.file_name || '资料库阅读器'}</h1>
          {payload?.file ? (
            <p>
              {payload.file.parser || 'parser'} · {payload.file.parse_status}
              {payload.file.page_count ? ` · ${payload.file.page_count} 页` : ''}
            </p>
          ) : null}
        </div>
      </header>

      {error ? <div className="library-reader-error">{error}</div> : null}
      {loading ? <p className="library-reader-loading">正在读取这一段…</p> : null}

      <section className="library-reader-toc glass-card">
        <div className="library-reader-toc__header">
          <div>
            <strong>目录 / 阅读分段</strong>
            <span>
              {tocLoading
                ? '正在读取目录…'
                : toc?.mode === 'document'
                  ? `已识别 ${toc.sections.length} 个原始章节`
                  : toc?.mode === 'pages'
                    ? `没有可靠章节目录 · 当前约每段 ${toc.section_size ?? '?'} 页`
                    : toc?.mode === 'chunks'
                      ? `没有可靠页码 · 当前约每段 ${toc.section_size ?? '?'} 个 chunk`
                      : '暂时没有目录'}
            </span>
          </div>
          {toc?.mode === 'pages' || toc?.mode === 'chunks' ? (
            <div className="library-reader-segment-control">
              <label>
                {toc.mode === 'pages' ? '每段页数' : '每段 chunk'}
                <input
                  type="number"
                  min="5"
                  max="120"
                  inputMode="numeric"
                  value={segmentSizeDraft}
                  onChange={(event) => setSegmentSizeDraft(event.target.value)}
                  placeholder={toc.section_size ? `自动 ${toc.section_size}` : '自动'}
                />
              </label>
              <button type="button" className="ghost" onClick={handleApplySegmentSize}>应用</button>
              <button type="button" className="ghost" onClick={handleResetSegmentSize}>自动</button>
            </div>
          ) : null}
        </div>
        {tocError ? <p className="library-reader-search__error">{tocError}</p> : null}
        {toc?.sections.length ? (
          <div className="library-reader-toc__list">
            {toc.sections.map((section) => (
              <div key={section.key} className={section.key === activeSectionKey ? 'is-active' : ''}>
                <button type="button" className="library-reader-toc__open" onClick={() => handleOpenSection(section)}>
                  <strong>{sectionLabel(section)}</strong>
                  <span>
                    {section.page_start !== null
                      ? section.page_end && section.page_end !== section.page_start
                        ? `第 ${section.page_start}–${section.page_end} 页`
                        : `第 ${section.page_start} 页`
                      : `chunk ${section.start_chunk}–${section.end_chunk}`}
                  </span>
                </button>
                <button type="button" className="ghost small" onClick={() => handleRenameSection(section)}>改名</button>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <div className="library-reader-jump glass-card">
        <label>
          跳到 chunk
          <input
            type="number"
            min="0"
            inputMode="numeric"
            value={jumpChunkDraft}
            onChange={(event) => setJumpChunkDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') handleJumpChunk() }}
            placeholder={String(startChunk)}
          />
        </label>
        <button type="button" className="ghost" onClick={handleJumpChunk}>跳转</button>
        <button type="button" className="ghost" disabled={!payload?.chunks.length} onClick={() => void handleCopyVisible()}>复制当前段落</button>
        {readerNotice ? <span>{readerNotice}</span> : null}
      </div>

      <section className="library-reader-search glass-card">
        <div className="library-reader-search__form">
          <input
            type="search"
            value={fileQuery}
            onChange={(event) => setFileQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void handleFileSearch() }}
            placeholder="在本文搜索关键词或问题"
          />
          <button type="button" className="ghost" disabled={!fileQuery.trim() || fileSearchStatus === 'loading'} onClick={() => void handleFileSearch()}>
            {fileSearchStatus === 'loading' ? '搜索中…' : '本文搜索'}
          </button>
        </div>
        <p className="library-reader-search__hint">
          防剧透：本文搜索和 Chat 陪读默认只返回已经读到的位置；明确写“全书搜索 / 可以剧透 / 后文也看”时才越过进度。
        </p>
        {fileSearchError ? <p className="library-reader-search__error">{fileSearchError}</p> : null}
        {fileSearchStatus === 'ready' && !fileSearchError ? (
          <div className="library-reader-search__results">
            {fileHits.length ? fileHits.map((hit) => (
              <button type="button" key={hit.chunk_id} onClick={() => handleFileHit(hit)}>
                <strong>{hit.chapter || hit.heading || `chunk ${hit.chunk_index}`}</strong>
                <span>{hit.page_start ? `第 ${hit.page_start}${hit.page_end && hit.page_end !== hit.page_start ? `–${hit.page_end}` : ''} 页` : `chunk ${hit.chunk_index}`}</span>
                <p>{hit.content}</p>
              </button>
            )) : <p className="empty-state">本文没有命中。</p>}
          </div>
        ) : null}
      </section>

      {payload && !loading ? (
        <>
          <div className="library-reader-toolbar glass-card">
            <button type="button" className="ghost" disabled={!canGoPrevious} onClick={goPrevious}>← 上一段</button>
            <span>{visibleRange ? `${activeSection ? sectionLabel(activeSection) + ' · ' : ''}chunk ${visibleRange.first}–${visibleRange.last} · 已记住位置` : '没有正文'}</span>
            <div className="library-reader-toolbar__actions">
              {startChunk > 0 ? <button type="button" className="ghost" onClick={handleRestart}>从头</button> : null}
              <button type="button" className="ghost" disabled={!canGoNext} onClick={goNext}>下一段 →</button>
            </div>
          </div>

          <article className="library-reader-document">
            {payload.chunks.length ? payload.chunks.map((chunk) => {
              const highlighted = chunk.id === activeHitChunkId || (activeHitChunkId === null && activeTargetChunk === chunk.chunk_index)
              return (
                <section
                  key={chunk.id}
                  className={`library-reader-chunk glass-card${highlighted ? ' is-hit' : ''}`}
                  id={`chunk-${chunk.chunk_index}`}
                >
                  <div className="library-reader-chunk-meta">
                    <strong>{chunk.chapter || chunk.heading || `chunk ${chunk.chunk_index}`}</strong>
                    <span>{locatorLabel(chunk)}</span>
                  </div>
                  <div className="library-reader-content">{chunk.content}</div>
                </section>
              )
            }) : <p className="empty-state">这个文件当前没有可读取的 chunk。</p>}
          </article>

          <div className="library-reader-toolbar library-reader-toolbar--bottom glass-card">
            <button type="button" className="ghost" disabled={!canGoPrevious} onClick={goPrevious}>← 上一段</button>
            <button type="button" className="ghost" disabled={!canGoNext} onClick={goNext}>下一段 →</button>
          </div>
        </>
      ) : null}
    </main>
  )
}

export default LibraryReaderPage
