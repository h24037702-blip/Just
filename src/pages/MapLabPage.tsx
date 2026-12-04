import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  buildMultiEntityContext,
  findMapEntities,
  formatScopeSummaryForModel,
  listContinents,
  parseAzgaarExport,
  summarizeMapScope,
  type MapEntity,
  type MapEntityType,
  type MapEyeMode,
  type MapScope,
} from '../lib/mapLab'
import {
  formatBurgBatchForModel,
  formatMapMacroForModel,
  summarizeBurgBatch,
  summarizeMapMacro,
  type MapMacroFocus,
} from '../lib/mapMacro'
import {
  getActiveMapStoryScope,
  getActiveMapWorldId,
  listMapWorlds,
  loadMapWorld,
  readMapLore,
  saveMapLore,
  saveMapWorld,
  setActiveMapStoryScope,
  setActiveMapWorldId,
  setMapEyeMode,
  type MapLoreScope,
  type MapWorldMeta,
  type MapWorldRecord,
} from '../storage/mapLabStorage'
import './MapLabPage.css'

type ImportMode = 'new' | 'replace'

const splitQueries = (value: string) =>
  value
    .split(/[，,、;；\n]+/u)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 8)

const MapLabPage = () => {
  const [worlds, setWorlds] = useState<MapWorldMeta[]>([])
  const [world, setWorld] = useState<MapWorldRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const [importMode, setImportMode] = useState<ImportMode>('new')
  const [areaKind, setAreaKind] = useState<'world' | 'feature' | 'state'>('world')
  const [areaId, setAreaId] = useState('')
  const [batchText, setBatchText] = useState('')
  const [loreQuery, setLoreQuery] = useState('')
  const [loreEntity, setLoreEntity] = useState<MapEntity | null>(null)
  const [loreText, setLoreText] = useState('')
  const [scopeMode, setScopeMode] = useState<'canon' | 'story'>(() =>
    getActiveMapStoryScope() === 'canon' ? 'canon' : 'story',
  )
  const [storyName, setStoryName] = useState(() => {
    const scope = getActiveMapStoryScope()
    return scope.startsWith('story:') ? scope.slice('story:'.length) : ''
  })
  const fileRef = useRef<HTMLInputElement | null>(null)

  const refresh = useCallback(async (preferredId?: string | null) => {
    const rows = await listMapWorlds()
    setWorlds(rows)
    const active = preferredId ?? getActiveMapWorldId() ?? rows[0]?.worldId ?? null
    if (!active) {
      setWorld(null)
      setLoading(false)
      return
    }
    setActiveMapWorldId(active)
    setWorld(await loadMapWorld(active))
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const snapshot = world?.snapshot ?? null
  const continents = useMemo(() => snapshot ? listContinents(snapshot) : [], [snapshot])
  const states = useMemo(() =>
    snapshot?.entities.filter((entity) => entity.type === 'state') ?? [],
  [snapshot])

  const mapScope = useMemo<MapScope>(() => {
    if (areaKind === 'feature') return { kind: 'feature', id: Number(areaId || continents[0]?.id || 0) }
    if (areaKind === 'state') return { kind: 'state', id: Number(areaId || states[0]?.id || 0) }
    return { kind: 'world' }
  }, [areaId, areaKind, continents, states])

  const areaSummary = useMemo(() =>
    snapshot ? summarizeMapScope(snapshot, mapScope) : null,
  [mapScope, snapshot])
  const areaMacro = useMemo(() =>
    snapshot ? summarizeMapMacro(snapshot, mapScope) : null,
  [mapScope, snapshot])
  const overviewFocus = useMemo(() => new Set<MapMacroFocus>(['overview']), [])

  const batchEntities = useMemo(() => {
    if (!snapshot) return []
    return findMapEntities(
      snapshot,
      splitQueries(batchText),
      8,
      new Set<MapEntityType>(['burg', 'state', 'province', 'feature', 'river', 'marker']),
    )
  }, [batchText, snapshot])

  const batchContext = useMemo(() =>
    snapshot ? buildMultiEntityContext(snapshot, batchEntities) : null,
  [batchEntities, snapshot])
  const batchMacro = useMemo(() =>
    snapshot ? formatBurgBatchForModel(summarizeBurgBatch(snapshot, batchEntities), overviewFocus) : '',
  [batchEntities, overviewFocus, snapshot])

  const counts = useMemo(() => {
    if (!snapshot) return {}
    return snapshot.entities.reduce<Record<string, number>>((acc, entity) => {
      acc[entity.type] = (acc[entity.type] ?? 0) + 1
      return acc
    }, {})
  }, [snapshot])

  const currentLoreScope: MapLoreScope = scopeMode === 'canon'
    ? 'canon'
    : `story:${storyName.trim() || '未命名剧情'}`

  const handleImport = async (file: File) => {
    try {
      setNotice('正在解析地图…')
      const raw = await file.text()
      const next = parseAzgaarExport(raw)
      const saved = await saveMapWorld(next, {
        replaceWorldId: importMode === 'replace' ? world?.worldId : null,
        eyeMode: world?.eyeMode ?? 'auto',
      })
      await refresh(saved.worldId)
      setNotice(
        saved.snapshot.exportMode === 'full'
          ? '地图已导入。Full JSON 可在本地先算气候、地形、人口、社会、政治经济、交通水系与故事结构，再给聊天发送压缩摘要。'
          : '地图已导入。当前是 Minimal JSON，可读实体与关系；气候统计需要 Full JSON。',
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '地图导入失败')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const handleWorldChange = async (worldId: string) => {
    setActiveMapWorldId(worldId)
    const next = await loadMapWorld(worldId)
    setWorld(next)
    setAreaKind('world')
    setAreaId('')
    setLoreEntity(null)
    setLoreText('')
  }

  const handleEyeMode = async (mode: MapEyeMode) => {
    if (!world) return
    await setMapEyeMode(world.worldId, mode)
    setWorld({ ...world, eyeMode: mode })
  }

  const handleLoreSearch = async () => {
    if (!snapshot) return
    const match = findMapEntities(snapshot, [loreQuery], 1)[0] ?? null
    setLoreEntity(match)
    if (!match) {
      setLoreText('')
      setNotice('没有命中这个地图实体。')
      return
    }
    const existing = await readMapLore(world!.worldId, match.key, currentLoreScope)
    setLoreText(existing?.content ?? '')
    setNotice(`已选择：${match.name}（${match.key}）`)
  }

  const handleLoreSave = async () => {
    if (!world || !loreEntity) return
    setActiveMapStoryScope(currentLoreScope)
    await saveMapLore({
      worldId: world.worldId,
      entityKey: loreEntity.key,
      scope: currentLoreScope,
      content: loreText,
      aliases: loreEntity.aliases,
    })
    setNotice(currentLoreScope === 'canon' ? '世界正典已保存。' : '这条剧情线的地点记忆已保存。')
  }

  if (loading) {
    return <main className="map-lab-page"><div className="map-lab-card">地图工作台加载中…</div></main>
  }

  return (
    <main className="map-lab-page">
      <header className="map-lab-header">
        <div>
          <p className="map-lab-kicker">Veyr Map Lab</p>
          <h1>地图工作台</h1>
          <p>Azgaar 底图留在浏览器本地。模型只看当前需要的区域摘要、实体关系和剧情层。</p>
        </div>
      </header>

      <section className="map-lab-card map-lab-import">
        <div>
          <h2>世界</h2>
          <p>推荐从 Azgaar 导出 <strong>Full JSON</strong>。Minimal 也能用，但没有逐区域气候格点。</p>
        </div>
        <div className="map-lab-row">
          <select
            value={world?.worldId ?? ''}
            onChange={(event) => void handleWorldChange(event.target.value)}
            disabled={!worlds.length}
          >
            {!worlds.length && <option value="">尚未导入地图</option>}
            {worlds.map((item) => (
              <option value={item.worldId} key={item.worldId}>
                {item.name} · {item.exportMode === 'full' ? 'Full' : 'Minimal'}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => { setImportMode('new'); fileRef.current?.click() }}>
            导入新世界
          </button>
          <button
            type="button"
            disabled={!world}
            onClick={() => { setImportMode('replace'); fileRef.current?.click() }}
          >
            替换当前底图
          </button>
          <input
            ref={fileRef}
            className="map-lab-hidden"
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void handleImport(file)
            }}
          />
        </div>
        {notice && <p className="map-lab-notice">{notice}</p>}
      </section>

      {world && snapshot && (
        <>
          <section className="map-lab-grid map-lab-grid-three">
            <div className="map-lab-card">
              <h2>{snapshot.name}</h2>
              <p className="map-lab-muted">
                {snapshot.exportMode === 'full' ? 'Full JSON 深层视野' : 'Minimal JSON 轻量视野'}
              </p>
              <div className="map-lab-stats">
                <span>城市 {counts.burg ?? 0}</span>
                <span>国家 {counts.state ?? 0}</span>
                <span>省份 {counts.province ?? 0}</span>
                <span>大陆 {continents.length}</span>
                <span>河流 {counts.river ?? 0}</span>
                <span>标记 {counts.marker ?? 0}</span>
              </div>
            </div>

            <div className="map-lab-card">
              <h2>地图眼睛</h2>
              <div className="map-lab-segmented">
                {(['off', 'auto', 'explore'] as MapEyeMode[]).map((mode) => (
                  <button
                    type="button"
                    className={world.eyeMode === mode ? 'is-active' : ''}
                    key={mode}
                    onClick={() => void handleEyeMode(mode)}
                  >
                    {mode === 'off' ? '关闭' : mode === 'auto' ? '自动' : '探索'}
                  </button>
                ))}
              </div>
              <p className="map-lab-muted">
                自动只在地理相关对话附带小视野；探索会额外保留少量跨区域关联，给小说留出意外发现。
              </p>
            </div>

            <div className="map-lab-card">
              <h2>故事层</h2>
              <div className="map-lab-segmented">
                <button
                  type="button"
                  className={scopeMode === 'canon' ? 'is-active' : ''}
                  onClick={() => setScopeMode('canon')}
                >
                  世界正典
                </button>
                <button
                  type="button"
                  className={scopeMode === 'story' ? 'is-active' : ''}
                  onClick={() => setScopeMode('story')}
                >
                  当前剧情
                </button>
              </div>
              {scopeMode === 'story' && (
                <input
                  value={storyName}
                  onChange={(event) => setStoryName(event.target.value)}
                  placeholder="例如：Vern线 / 小说A / RP黑鸦港"
                />
              )}
            </div>
          </section>

          <section className="map-lab-card">
            <h2>区域总体视野</h2>
            <div className="map-lab-row">
              <select
                value={areaKind}
                onChange={(event) => {
                  const value = event.target.value as typeof areaKind
                  setAreaKind(value)
                  setAreaId('')
                }}
              >
                <option value="world">整张世界</option>
                <option value="feature">一个大陆</option>
                <option value="state">一个国家</option>
              </select>
              {areaKind === 'feature' && (
                <select value={areaId || String(continents[0]?.id ?? '')} onChange={(event) => setAreaId(event.target.value)}>
                  {continents.map((entity) => <option key={entity.key} value={String(entity.id)}>{entity.name}</option>)}
                </select>
              )}
              {areaKind === 'state' && (
                <select value={areaId || String(states[0]?.id ?? '')} onChange={(event) => setAreaId(event.target.value)}>
                  {states.map((entity) => <option key={entity.key} value={String(entity.id)}>{entity.name}</option>)}
                </select>
              )}
            </div>
            <pre className="map-lab-preview">
              {areaMacro
                ? formatMapMacroForModel(areaMacro, overviewFocus)
                : areaSummary
                  ? formatScopeSummaryForModel(areaSummary)
                  : '暂无摘要'}
            </pre>
            <p className="map-lab-muted">
              这里展示的是模型实际适合读取的压缩结果。原始百分比、格点数组不会直接进入聊天上下文。
            </p>
          </section>

          <section className="map-lab-card">
            <h2>一次看多个地点</h2>
            <p className="map-lab-muted">最多 8 个。共同国家 / 大陆 / 文化只写一次，避免重复吃 token。</p>
            <textarea
              value={batchText}
              onChange={(event) => setBatchText(event.target.value)}
              placeholder="例如：灰港，黑松镇，王都，旧灯塔"
              rows={3}
            />
            <pre className="map-lab-preview">
              {[batchContext?.compactText, batchMacro].filter(Boolean).join('\n\n')
                || '输入多个城市、国家、地貌、河流或 Marker 名称，预览批量视野。'}
            </pre>
          </section>

          <section className="map-lab-card">
            <h2>地点记忆</h2>
            <p className="map-lab-muted">
              Azgaar 负责底图；这里负责不会随底图替换消失的设定。剧情层只在选中的故事线里可见。
            </p>
            <div className="map-lab-row">
              <input
                value={loreQuery}
                onChange={(event) => setLoreQuery(event.target.value)}
                placeholder="城市 / 国家 / 河流 / Marker 名"
              />
              <button type="button" onClick={() => void handleLoreSearch()}>找到实体</button>
            </div>
            {loreEntity && (
              <>
                <p className="map-lab-entity">
                  {loreEntity.name} <span>{loreEntity.key}</span>
                  {loreEntity.aliases.length ? <small>旧名/别名：{loreEntity.aliases.join('、')}</small> : null}
                </p>
                <textarea
                  value={loreText}
                  onChange={(event) => setLoreText(event.target.value)}
                  rows={7}
                  placeholder={scopeMode === 'canon'
                    ? '这个地点跨故事都成立的正典设定…'
                    : '只在当前剧情线成立的变化、人物状态、秘密、毁坏、占领等…'}
                />
                <button type="button" onClick={() => void handleLoreSave()}>
                  保存到{scopeMode === 'canon' ? '世界正典' : `「${storyName.trim() || '未命名剧情'}」`}
                </button>
              </>
            )}
          </section>
        </>
      )}
    </main>
  )
}

export default MapLabPage
