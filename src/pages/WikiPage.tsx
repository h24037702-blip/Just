import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { WikiEntry, WikiEntryStatus, WikiEntryType } from '../types'
import MarkdownRenderer from '../components/MarkdownRenderer'
import ChatAssetGallery from '../components/ChatAssetGallery'
import ConfirmDialog from '../components/ConfirmDialog'
import { listChatImageAssets, uploadImageLibraryAsset, type ChatAsset } from '../storage/chatAssets'
import { createWikiEntry, deleteWikiEntry, listWikiEntries, setWikiRelationshipColor, updateWikiEntry } from '../storage/supabaseSync'
import { invalidateWikiPeopleCache, WIKI_RELATIONSHIP_TAGS, type WikiRelationshipColor } from '../storage/wikiSocialContext'
import {
  listWikiNameCandidates,
  resolveWikiNameCandidate,
  type WikiNameCandidate,
} from '../storage/wikiNameCandidates'
import './WikiPage.css'

type EditorState = {
  id?: string
  title: string
  content: string
  category: string
  tags: string
  status: WikiEntryStatus
  entryType: WikiEntryType
  aliases: string
  machineKeys: string
  primaryAssetId: string | null
  secondaryAssetId: string | null
  visualProfile: string
  imagePromptNotes: string
}

const COLLAPSED_TAG_COUNT = 12
const WIKI_PAGE_CACHE_TTL_MS = 60_000

let wikiPageCache: {
  entries: WikiEntry[]
  nameCandidates: WikiNameCandidate[]
  at: number
} | null = null

const emptyEditor = (): EditorState => ({
  title: '', content: '', category: '', tags: '', status: 'draft', entryType: 'note', aliases: '', machineKeys: '',
  primaryAssetId: null, secondaryAssetId: null, visualProfile: '', imagePromptNotes: '',
})

const parseTags = (value: string) =>
  value
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter(Boolean)

const toEditorState = (entry: WikiEntry): EditorState => ({
  id: entry.id,
  title: entry.title,
  content: entry.content,
  category: entry.category,
  tags: entry.tags.join(', '),
  status: entry.status,
  entryType: entry.entryType,
  aliases: entry.aliases.join(', '),
  machineKeys: entry.machineKeys.join(', '),
  primaryAssetId: entry.primaryAssetId,
  secondaryAssetId: entry.secondaryAssetId,
  visualProfile: entry.visualProfile,
  imagePromptNotes: entry.imagePromptNotes,
})

const WikiPage = () => {
  const navigate = useNavigate()
  const [entries, setEntries] = useState<WikiEntry[]>(() => wikiPageCache?.entries ?? [])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [tagsExpanded, setTagsExpanded] = useState(false)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(() => !wikiPageCache)
  const [editing, setEditing] = useState(false)
  const [editor, setEditor] = useState<EditorState>(emptyEditor())
  const [imageAssets, setImageAssets] = useState<ChatAsset[]>([])
  const [visualPicker, setVisualPicker] = useState<'primary' | 'secondary' | null>(null)
  const [visualUploading, setVisualUploading] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<WikiEntry | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [nameCandidates, setNameCandidates] = useState<WikiNameCandidate[]>(() => wikiPageCache?.nameCandidates ?? [])
  const [candidateLinks, setCandidateLinks] = useState<Record<string, string>>({})
  const [candidateError, setCandidateError] = useState<string | null>(null)
  const [creatingFromCandidateId, setCreatingFromCandidateId] = useState<string | null>(null)
  const browseScrollRef = useRef(0)
  const visualUploadInputRef = useRef<HTMLInputElement | null>(null)
  const visualUploadTargetRef = useRef<'primary' | 'secondary' | null>(null)

  const refresh = useCallback(async (force = false) => {
    const cached = wikiPageCache
    const cacheFresh = Boolean(cached && Date.now() - cached.at < WIKI_PAGE_CACHE_TTL_MS)
    if (!force && cacheFresh && cached) {
      setEntries(cached.entries)
      setNameCandidates(cached.nameCandidates)
      setLoading(false)
      return
    }

    // Stale-while-revalidate: keep a previously rendered Wiki visible while
    // refreshing it in the background instead of flashing an empty page.
    if (!cached) setLoading(true)
    try {
      const data = await listWikiEntries()
      let candidates = cached?.nameCandidates ?? []
      try {
        candidates = await listWikiNameCandidates()
        setCandidateError(null)
      } catch (error) {
        console.warn('读取待认领 Wiki 名字失败', error)
        setCandidateError('待认领名字暂时无法读取。')
      }
      wikiPageCache = { entries: data, nameCandidates: candidates, at: Date.now() }
      setEntries(data)
      setNameCandidates(candidates)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh(false)
  }, [refresh])

  useEffect(() => {
    if (!editing || editor.entryType !== 'person') return
    let cancelled = false
    void listChatImageAssets({ source: 'all', limit: 120 })
      .then((assets) => { if (!cancelled) setImageAssets(assets) })
      .catch((error) => console.warn('读取人物视觉图片失败', error))
    return () => { cancelled = true }
  }, [editing, editor.entryType])

  const categories = useMemo(() => Array.from(new Set(entries.map((e) => e.category))).sort(), [entries])

  // tag 按使用频次降序排列，频次相同按字典序，供折叠展示与编辑器快捷选择复用
  const rankedTags = useMemo(() => {
    const counts = new Map<string, number>()
    entries.forEach((entry) => entry.tags.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)))
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN'))
      .map(([tag]) => tag)
  }, [entries])

  const visibleTags = useMemo(() => {
    if (tagsExpanded) return rankedTags
    const top = rankedTags.slice(0, COLLAPSED_TAG_COUNT)
    if (tagFilter && !top.includes(tagFilter)) top.push(tagFilter)
    return top
  }, [rankedTags, tagsExpanded, tagFilter])

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return entries.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false
      if (tagFilter && !entry.tags.includes(tagFilter)) return false
      if (!keyword) return true
      return (
        entry.title.toLowerCase().includes(keyword) ||
        entry.content.toLowerCase().includes(keyword) ||
        entry.tags.some((tag) => tag.toLowerCase().includes(keyword)) ||
        entry.aliases.some((alias) => alias.toLowerCase().includes(keyword)) ||
        entry.machineKeys.some((key) => key.toLowerCase().includes(keyword))
      )
    })
  }, [entries, search, categoryFilter, tagFilter])

  const grouped = useMemo(() => {
    const map = new Map<string, WikiEntry[]>()
    filtered.forEach((entry) => {
      const list = map.get(entry.category) ?? []
      list.push(entry)
      map.set(entry.category, list)
    })
    return Array.from(map.entries())
  }, [filtered])

  const selected = entries.find((entry) => entry.id === selectedId) ?? null

  const linkedTitles = useMemo(() => {
    if (!selected) return []
    const re = /\[\[([^\]]+)\]\]/g
    const found = new Set<string>()
    let m: RegExpExecArray | null
    while ((m = re.exec(selected.content))) found.add(m[1].trim())
    return Array.from(found)
  }, [selected])

  const backlinkEntries = useMemo(() => {
    if (!selected) return []
    const marker = `[[${selected.title}]]`
    return entries.filter((entry) => entry.id !== selected.id && entry.content.includes(marker))
  }, [selected, entries])

  const openEntry = (entry: WikiEntry) => {
    if (!reading && !editing) browseScrollRef.current = window.scrollY
    setSelectedId(entry.id)
    setEditing(false)
    setReading(true)
    window.scrollTo(0, 0)
  }

  const backToList = () => {
    setReading(false)
    requestAnimationFrame(() => window.scrollTo(0, browseScrollRef.current))
  }

  const filterByTag = (tag: string) => {
    setTagFilter(tag)
    setReading(false)
    requestAnimationFrame(() => window.scrollTo(0, 0))
  }

  const startCreate = () => {
    setSelectedId(null)
    setReading(false)
    setEditor(emptyEditor())
    setCreatingFromCandidateId(null)
    setEditing(true)
    window.scrollTo(0, 0)
  }

  const startCreateCandidate = (candidate: WikiNameCandidate) => {
    setSelectedId(null)
    setReading(false)
    setEditor({
      ...emptyEditor(),
      title: candidate.name,
      category: '人物',
      entryType: 'person',
      status: 'draft',
    })
    setCreatingFromCandidateId(candidate.id)
    setEditing(true)
    window.scrollTo(0, 0)
  }

  const resolveCandidate = async (
    candidate: WikiNameCandidate,
    status: 'fictional' | 'ignored',
  ) => {
    try {
      await resolveWikiNameCandidate(candidate.id, status)
      await refresh(true)
    } catch (error) {
      console.warn('处理 Wiki 名字候选失败', error)
      setCandidateError('这个名字暂时无法处理，请稍后重试。')
    }
  }

  const linkCandidate = async (candidate: WikiNameCandidate) => {
    const entry = entries.find((item) => item.id === candidateLinks[candidate.id] && item.entryType === 'person')
    if (!entry) return
    const aliases = entry.aliases.some((alias) => alias.toLocaleLowerCase() === candidate.name.toLocaleLowerCase())
      || entry.title.toLocaleLowerCase() === candidate.name.toLocaleLowerCase()
      ? entry.aliases
      : [...entry.aliases, candidate.name]
    try {
      await updateWikiEntry(entry.id, { ...entry, aliases })
      await resolveWikiNameCandidate(candidate.id, 'linked', entry.id)
      invalidateWikiPeopleCache()
      await refresh(true)
    } catch (error) {
      console.warn('关联 Wiki 名字候选失败', error)
      setCandidateError('名字关联暂时失败，请稍后重试。')
    }
  }

  const startEdit = () => {
    if (!selected) return
    setEditor(toEditorState(selected))
    setEditing(true)
    window.scrollTo(0, 0)
  }

  const setRelationshipColor = (color: WikiRelationshipColor | null) => {
    setEditor((prev) => {
      const tags = parseTags(prev.tags).filter((tag) => !WIKI_RELATIONSHIP_TAGS.includes(tag as typeof WIKI_RELATIONSHIP_TAGS[number]))
      if (color) tags.push(`关系:${color}`)
      return { ...prev, tags: tags.join(', ') }
    })
  }

  const toggleEditorTag = (tag: string) => {
    setEditor((prev) => {
      const tags = parseTags(prev.tags)
      const next = tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag]
      return { ...prev, tags: next.join(', ') }
    })
  }

  const uploadLocalVisual = async (files: FileList | null) => {
    const file = files?.[0]
    const target = visualUploadTargetRef.current
    if (!file || !target || visualUploading) return
    setVisualUploading(true)
    try {
      const asset = await uploadImageLibraryAsset(file)
      setImageAssets((current) => [asset, ...current.filter((item) => item.id !== asset.id)])
      setEditor((prev) => target === 'primary'
        ? { ...prev, primaryAssetId: asset.id, secondaryAssetId: prev.secondaryAssetId === asset.id ? null : prev.secondaryAssetId }
        : { ...prev, secondaryAssetId: asset.id, primaryAssetId: prev.primaryAssetId === asset.id ? null : prev.primaryAssetId })
      setVisualPicker(null)
    } catch (error) {
      console.warn('Wiki 本地图片上传失败', error)
      window.alert(error instanceof Error ? error.message : '上传图片失败')
    } finally {
      setVisualUploading(false)
      visualUploadTargetRef.current = null
      if (visualUploadInputRef.current) visualUploadInputRef.current.value = ''
    }
  }

  const save = async () => {
    const relationshipColor = editor.entryType === 'person' ? editorRelationshipColor : null
    const payload = {
      title: editor.title.trim(),
      content: editor.content,
      category: editor.category.trim(),
      tags: parseTags(editor.tags).filter((tag) => !WIKI_RELATIONSHIP_TAGS.includes(tag as typeof WIKI_RELATIONSHIP_TAGS[number])),
      status: editor.status,
      entryType: editor.entryType,
      aliases: parseTags(editor.aliases),
      machineKeys: parseTags(editor.machineKeys),
      primaryAssetId: editor.entryType === 'person' ? editor.primaryAssetId : null,
      secondaryAssetId: editor.entryType === 'person' ? editor.secondaryAssetId : null,
      visualProfile: editor.entryType === 'person' ? editor.visualProfile : '',
      imagePromptNotes: editor.entryType === 'person' ? editor.imagePromptNotes : '',
    }
    if (!payload.title || !payload.category) return
    let savedEntryId = editor.id ?? null
    if (editor.id) {
      await updateWikiEntry(editor.id, payload)
      setSelectedId(editor.id)
    } else {
      const created = await createWikiEntry(payload)
      savedEntryId = created.id
      setSelectedId(created.id)
    }
    if (savedEntryId && editor.entryType === 'person') {
      await setWikiRelationshipColor(savedEntryId, relationshipColor)
    }
    if (creatingFromCandidateId && savedEntryId) {
      await resolveWikiNameCandidate(creatingFromCandidateId, 'linked', savedEntryId)
      setCreatingFromCandidateId(null)
    }
    invalidateWikiPeopleCache()
    setEditing(false)
    await refresh(true)
  }

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return
    setDeleting(true)
    try {
      await deleteWikiEntry(pendingDelete.id)
      invalidateWikiPeopleCache()
      if (selectedId === pendingDelete.id) {
        setSelectedId(null)
        setReading(false)
        setEditing(false)
      }
      setPendingDelete(null)
      await refresh(true)
    } finally {
      setDeleting(false)
    }
  }

  const view = editing ? 'edit' : reading && selected ? 'read' : 'browse'
  const editorTags = parseTags(editor.tags)
  const editorRelationshipColor = (['红', '绿', '蓝'] as WikiRelationshipColor[])
    .find((color) => editorTags.includes(`关系:${color}`)) ?? null
  const availableEditorTags = rankedTags.filter((tag) =>
    !editorTags.includes(tag)
    && !WIKI_RELATIONSHIP_TAGS.includes(tag as typeof WIKI_RELATIONSHIP_TAGS[number])
  )

  return (
    <div className="wiki-page">
      {view === 'browse' && (
        <aside className="wiki-nav" aria-label="Wiki 导航筛选区">
          <div className="wiki-header">
            <button type="button" className="wiki-back" onClick={() => navigate('/')}>← 返回</button>
            <div className="wiki-title-wrap">
              <p className="wiki-kicker">VEYR · ARCHIVE</p>
              <h1 className="ui-title">Wiki</h1>
            </div>
            <button type="button" className="wiki-create" onClick={startCreate}>+ 新建</button>
          </div>
          <div className="wiki-filter-card">
            <div className="wiki-filter-dot" aria-hidden="true" />
            <div className="wiki-filter-grid">
              <input className="wiki-input" placeholder="搜索标题/正文/tag" value={search} onChange={(e) => setSearch(e.target.value)} />
              <select className="wiki-input" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="all">全部分类</option>
                {categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </div>
            <div className="wiki-tags">
              <button type="button" className={!tagFilter ? 'pill active' : 'pill'} onClick={() => setTagFilter(null)}>全部</button>
              {visibleTags.map((tag) => (
                <button key={tag} type="button" className={tagFilter === tag ? 'pill active' : 'pill'} onClick={() => setTagFilter(tagFilter === tag ? null : tag)}>{tag}</button>
              ))}
              {rankedTags.length > COLLAPSED_TAG_COUNT && (
                <button type="button" className="pill wiki-tags-toggle" onClick={() => setTagsExpanded((prev) => !prev)}>
                  {tagsExpanded ? '收起 ▴' : `全部 ${rankedTags.length} 个 ▾`}
                </button>
              )}
            </div>
          </div>
          {(nameCandidates.length > 0 || candidateError) && (
            <section className="wiki-candidates" aria-label="待认领名字">
              <div className="wiki-candidates-heading">
                <strong>待认领名字</strong>
                <span>只表示这些称呼近期重复出现；不会自动建卡或参与关系评价。忽略只针对完整称呼，不会屏蔽包含这些字的其他名字。</span>
              </div>
              {nameCandidates.map((candidate) => (
                <div className="wiki-candidate" key={candidate.id}>
                  <div>
                    <strong>{candidate.name}</strong>
                    <span>出现 {candidate.mentionCount} 次</span>
                  </div>
                  <div className="wiki-candidate-link">
                    <select className="wiki-input" value={candidateLinks[candidate.id] ?? ''} onChange={(event) => setCandidateLinks((current) => ({ ...current, [candidate.id]: event.target.value }))}>
                      <option value="">关联到已有现实人物…</option>
                      {entries.filter((entry) => entry.entryType === 'person').map((entry) => <option value={entry.id} key={entry.id}>{entry.title}</option>)}
                    </select>
                    <button type="button" className="pill" disabled={!candidateLinks[candidate.id]} onClick={() => void linkCandidate(candidate)}>关联</button>
                  </div>
                  <div className="wiki-candidate-actions">
                    <button type="button" className="pill" onClick={() => startCreateCandidate(candidate)}>新建现实人物卡</button>
                    <button type="button" className="pill" onClick={() => void resolveCandidate(candidate, 'fictional')}>虚构人物</button>
                    <button type="button" className="pill" onClick={() => void resolveCandidate(candidate, 'ignored')}>忽略此候选</button>
                  </div>
                </div>
              ))}
              {candidateError ? <p className="wiki-candidate-error">{candidateError}</p> : null}
            </section>
          )}
          <div className="wiki-groups">
            {grouped.map(([category, list]) => (
              <section key={category}>
                <button type="button" className="wiki-group-title" onClick={() => setCollapsed((prev) => ({ ...prev, [category]: !prev[category] }))}>{collapsed[category] ? '▸' : '▾'} {category}<span className="wiki-group-count">{list.length}</span></button>
                {!collapsed[category] && list.map((entry) => (
                  <button type="button" key={entry.id} className="wiki-item" onClick={() => openEntry(entry)}>
                    {entry.title}
                    {entry.entryType === 'person' && <span className="wiki-person-mark">人物</span>}
                    {entry.status === 'draft' && <span className="wiki-draft-mark">草稿</span>}
                  </button>
                ))}
              </section>
            ))}
            {!loading && grouped.length === 0 && <p className="wiki-empty">暂无条目</p>}
          </div>
        </aside>
      )}

      {view === 'read' && selected && (
        <main className="wiki-main">
          <article className="wiki-reader">
            <header className="wiki-reader-top">
              <button type="button" className="wiki-back" onClick={backToList}>← 目录</button>
              <div className="wiki-reader-actions">
                <button type="button" className="wiki-back" onClick={() => setPendingDelete(selected)}>删除</button>
                <button type="button" className="wiki-create" onClick={startEdit}>编辑</button>
              </div>
            </header>
            <h1 className="wiki-reader-title">{selected.title}</h1>
            <p className="wiki-meta">{selected.entryType === 'person' ? '人物卡 · ' : ''}{selected.category} · {selected.status}</p>
            {selected.tags.length > 0 && (
              <div className="wiki-entry-tags">
                {selected.tags.map((tag) => (
                  <button key={tag} type="button" className="pill" onClick={() => filterByTag(tag)}>{tag}</button>
                ))}
              </div>
            )}
            {selected.entryType === 'person' && (
              <section className="wiki-person-card">
                {(selected.primaryAssetId || selected.secondaryAssetId) && (
                  <ChatAssetGallery assetIds={[selected.primaryAssetId, selected.secondaryAssetId].filter((id): id is string => Boolean(id))} />
                )}
                {selected.visualProfile ? <div><h3>视觉档案</h3><p>{selected.visualProfile}</p></div> : null}
                {(selected.aliases.length > 0 || selected.machineKeys.length > 0 || selected.imagePromptNotes) && (
                  <details className="wiki-machine-fields">
                    <summary>人物索引与生图备注</summary>
                    {selected.aliases.length > 0 ? <p><strong>aliases：</strong>{selected.aliases.join('、')}</p> : null}
                    {selected.machineKeys.length > 0 ? <p><strong>machine keys：</strong>{selected.machineKeys.join('、')}</p> : null}
                    {selected.imagePromptNotes ? <p><strong>生图备注：</strong>{selected.imagePromptNotes}</p> : null}
                  </details>
                )}
              </section>
            )}
            <div className="wiki-content-body">
              <MarkdownRenderer
                content={selected.content}
                onWikiLinkClick={(title) => {
                  const target = entries.find((entry) => entry.title === title)
                  if (target) openEntry(target)
                }}
              />
            </div>
            {linkedTitles.length > 0 && <p className="wiki-linked">链接到：{linkedTitles.join('、')}</p>}
            <section className="wiki-backlinks">
              <h3>反向链接</h3>
              {backlinkEntries.length === 0 ? <p>暂无反向链接</p> : backlinkEntries.map((entry) => <button type="button" key={entry.id} className="wiki-item" onClick={() => openEntry(entry)}>{entry.title}</button>)}
            </section>
          </article>
        </main>
      )}

      {view === 'edit' && (
        <main className="wiki-main">
          <section className="wiki-editor">
            <header className="wiki-reader-top">
              <button type="button" className="wiki-back" onClick={() => setEditing(false)}>← 取消</button>
              <span className="wiki-editor-heading">{editor.id ? '编辑条目' : '新建条目'}</span>
            </header>
            <select className="wiki-input" value={editor.entryType} onChange={(e) => setEditor((prev) => ({ ...prev, entryType: e.target.value as WikiEntryType }))}>
              <option value="note">普通 Wiki 条目</option>
              <option value="person">人物卡</option>
            </select>
            <input className="wiki-input" placeholder="标题" value={editor.title} onChange={(e) => setEditor((prev) => ({ ...prev, title: e.target.value }))} />
            <input className="wiki-input" placeholder="分类" value={editor.category} onChange={(e) => setEditor((prev) => ({ ...prev, category: e.target.value }))} list="wiki-category-options" />
            <datalist id="wiki-category-options">
              {categories.map((category) => <option key={category} value={category} />)}
            </datalist>
            <input className="wiki-input" placeholder="标签（逗号分隔）" value={editor.tags} onChange={(e) => setEditor((prev) => ({ ...prev, tags: e.target.value }))} />
            {rankedTags.length > 0 ? (
              <div className="wiki-tag-suggest">
                <select
                  className="wiki-input wiki-tag-picker"
                  value=""
                  onChange={(event) => {
                    const tag = event.target.value
                    if (tag) toggleEditorTag(tag)
                    event.currentTarget.value = ''
                  }}
                >
                  <option value="">＋ 从已有标签选择…</option>
                  {availableEditorTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
                {editorTags
                  .filter((tag) => !WIKI_RELATIONSHIP_TAGS.includes(tag as typeof WIKI_RELATIONSHIP_TAGS[number]))
                  .map((tag) => (
                    <button key={tag} type="button" className="pill active" onClick={() => toggleEditorTag(tag)}>{tag} ×</button>
                  ))}
              </div>
            ) : null}
            <select className="wiki-input" value={editor.status} onChange={(e) => setEditor((prev) => ({ ...prev, status: e.target.value as WikiEntryStatus }))}>
              <option value="draft">draft</option>
              <option value="published">published</option>
            </select>
            {editor.entryType === 'person' && (
              <section className="wiki-person-editor">
                <div className="wiki-relationship-picker">
                  <strong>我的人际关系</strong>
                  <span className="tips">红 / 绿 / 蓝显示累计关系档位；人物反复出现在对话中时，模型可自行决定是否打开复评并提交一次方向推动，你也可以手动修改。</span>
                  <div className="wiki-relationship-buttons">
                    <button
                      type="button"
                      className={editorRelationshipColor === null ? 'pill active' : 'pill'}
                      onClick={() => setRelationshipColor(null)}
                    >
                      未设置
                    </button>
                    {(['红','绿','蓝'] as WikiRelationshipColor[]).map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={editorRelationshipColor === color ? `pill active relation-${color}` : `pill relation-${color}`}
                        onClick={() => setRelationshipColor(color)}
                      >
                        {color}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea className="wiki-textarea wiki-visual-profile" placeholder="视觉档案：五官、体态、服装、材质、色彩、固定识别特征……" value={editor.visualProfile} onChange={(e) => setEditor((prev) => ({ ...prev, visualProfile: e.target.value }))} />
                <textarea className="wiki-textarea wiki-image-notes" placeholder="生图备注：只记录需要稳定传给生图模型的补充约束" value={editor.imagePromptNotes} onChange={(e) => setEditor((prev) => ({ ...prev, imagePromptNotes: e.target.value }))} />
                <div className="wiki-visual-slots">
                  <div>
                    <strong>主视觉</strong>
                    {editor.primaryAssetId ? <ChatAssetGallery assetIds={[editor.primaryAssetId]} /> : <span>未选择</span>}
                    <div className="wiki-visual-actions">
                      <button type="button" className="pill" onClick={() => setVisualPicker('primary')}>从图像库选择</button>
                      <button type="button" className="pill" disabled={visualUploading} onClick={() => { visualUploadTargetRef.current = 'primary'; visualUploadInputRef.current?.click() }}>{visualUploading ? '上传中…' : '本地图片'}</button>
                      {editor.primaryAssetId ? <button type="button" className="pill" onClick={() => setEditor((prev) => ({ ...prev, primaryAssetId: null }))}>清除</button> : null}
                    </div>
                  </div>
                  <div>
                    <strong>补充 / 三视图</strong>
                    {editor.secondaryAssetId ? <ChatAssetGallery assetIds={[editor.secondaryAssetId]} /> : <span>未选择</span>}
                    <div className="wiki-visual-actions">
                      <button type="button" className="pill" onClick={() => setVisualPicker('secondary')}>从图像库选择</button>
                      <button type="button" className="pill" disabled={visualUploading} onClick={() => { visualUploadTargetRef.current = 'secondary'; visualUploadInputRef.current?.click() }}>{visualUploading ? '上传中…' : '本地图片'}</button>
                      {editor.secondaryAssetId ? <button type="button" className="pill" onClick={() => setEditor((prev) => ({ ...prev, secondaryAssetId: null }))}>清除</button> : null}
                    </div>
                  </div>
                </div>
                <input
                  ref={visualUploadInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => void uploadLocalVisual(event.target.files)}
                />
                {visualPicker ? (
                  <div className="wiki-visual-picker">
                    <div className="wiki-reader-top"><strong>选择{visualPicker === 'primary' ? '主视觉' : '补充视觉'}</strong><button type="button" className="wiki-back" onClick={() => setVisualPicker(null)}>关闭</button></div>
                    {imageAssets.length ? (
                      <ChatAssetGallery assetIds={imageAssets.map((asset) => asset.id)} onReference={(asset) => {
                        setEditor((prev) => visualPicker === 'primary'
                          ? { ...prev, primaryAssetId: asset.id, secondaryAssetId: prev.secondaryAssetId === asset.id ? null : prev.secondaryAssetId }
                          : { ...prev, secondaryAssetId: asset.id, primaryAssetId: prev.primaryAssetId === asset.id ? null : prev.primaryAssetId })
                        setVisualPicker(null)
                      }} />
                    ) : <p className="wiki-empty">图像库里还没有图片。</p>}
                  </div>
                ) : null}
                <details className="wiki-machine-fields">
                  <summary>模型索引（默认隐藏）</summary>
                  <input className="wiki-input" placeholder="aliases（逗号分隔）" value={editor.aliases} onChange={(e) => setEditor((prev) => ({ ...prev, aliases: e.target.value }))} />
                  <input className="wiki-input" placeholder="machine keys（逗号分隔，不在普通阅读页展开）" value={editor.machineKeys} onChange={(e) => setEditor((prev) => ({ ...prev, machineKeys: e.target.value }))} />
                </details>
              </section>
            )}
            <textarea className="wiki-textarea" placeholder="Markdown 正文，支持 [[词条]]" value={editor.content} onChange={(e) => setEditor((prev) => ({ ...prev, content: e.target.value }))} />
            <div className="wiki-editor-actions">
              <button type="button" className="wiki-create" onClick={save}>保存</button>
              <button type="button" className="wiki-back" onClick={() => setEditing(false)}>取消</button>
            </div>
          </section>
        </main>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete ? `删除「${pendingDelete.title}」？` : '删除 Wiki 条目？'}
        description="会删除这个 Wiki 条目本身。条目引用的图片仍保留在图像库中。"
        confirmLabel={deleting ? '删除中…' : '删除'}
        confirmDisabled={deleting}
        cancelDisabled={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}

export default WikiPage
