import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { Link } from 'react-router-dom'
import MapVeyrPanel from '../components/MapVeyrPanel'
import {
  bindMapWorldToSession,
  getActiveMapWorldId,
  getBoundMapWorldId,
  getMapEyeMode,
  getWorldRootEntityKey,
  importAzgaarJsonFile,
  loadMapEntityLore,
  loadMapLoreIndex,
  loadMapWorlds,
  saveMapEntityLore,
  searchMapEntitiesForUi,
  setActiveMapWorldId,
  setMapEyeMode,
  type MapEntityHit,
  type MapEyeMode,
  type MapLoreIndexItem,
  type MapWorldSummary,
} from '../lib/mapAtlas'
import { loadSnapshot } from '../storage/chatStorage'
import './MapLabPage.css'

const modeCopy: Record<MapEyeMode, { label: string; detail: string }> = {
  off: {
    label: '关闭',
    detail: '聊天完全不暴露地图工具，Veyr 原有提示词与普通 Chat 保持原样。',
  },
  auto: {
    label: '自动',
    detail: '仅在文本出现地图意图或真实地名时开放地图工具，平时不增加工具上下文。',
  },
  explore: {
    label: '探索',
    detail: '持续允许 Veyr 主动读地图与发现关联地点，适合小说、RP 和世界构建。',
  },
}

const sortRecentSessions = () =>
  [...loadSnapshot().sessions]
    .filter((session) => !session.isArchived)
    .sort((left, right) =>
      new Date(right.updatedAt ?? right.createdAt).getTime()
      - new Date(left.updatedAt ?? left.createdAt).getTime(),
    )

const MapLabPage = ({ user }: { user: User | null }) => {
  const [worlds, setWorlds] = useState<MapWorldSummary[]>([])
  const [activeWorldId, setActiveWorldIdState] = useState<string | null>(getActiveMapWorldId())
  const [mode, setModeState] = useState<MapEyeMode>(getMapEyeMode())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<MapEntityHit[]>([])
  const [selected, setSelected] = useState<MapEntityHit | null>(null)
  const [worldRootSelected, setWorldRootSelected] = useState(true)
  const [loreScope, setLoreScope] = useState<'world' | 'session'>('world')
  const [lore, setLore] = useState('')
  const [loreBusy, setLoreBusy] = useState(false)
  const [loreIndex, setLoreIndex] = useState<MapLoreIndexItem[]>([])
  const [sessions] = useState(sortRecentSessions)
  const [selectedSessionId, setSelectedSessionId] = useState(() => sortRecentSessions()[0]?.id ?? '')
  const [boundWorldId, setBoundWorldId] = useState<string | null>(() => {
    const first = sortRecentSessions()[0]?.id
    return first ? getBoundMapWorldId(first) : null
  })
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const replaceInputRef = useRef<HTMLInputElement | null>(null)

  const activeWorld = useMemo(
    () => worlds.find((world) => world.id === activeWorldId) ?? null,
    [activeWorldId, worlds],
  )

  const selectedEntityKey = worldRootSelected
    ? getWorldRootEntityKey()
    : selected?.key ?? null
  const selectedEntityName = worldRootSelected
    ? activeWorld?.name ?? '整张世界'
    : selected?.name ?? ''
  const loreScopeId = loreScope === 'session' ? selectedSessionId : ''

  const refresh = useCallback(async () => {
    const next = await loadMapWorlds()
    setWorlds(next)
    const active = getActiveMapWorldId()
    const valid = next.some((world) => world.id === active)
    const nextActive = valid ? active : next[0]?.id ?? null
    if (nextActive !== active) setActiveMapWorldId(nextActive)
    setActiveWorldIdState(nextActive)
    setModeState(getMapEyeMode())
    if (selectedSessionId) setBoundWorldId(getBoundMapWorldId(selectedSessionId))
  }, [selectedSessionId])

  const refreshLoreIndex = useCallback(async () => {
    if (!activeWorldId) {
      setLoreIndex([])
      return
    }
    const next = await loadMapLoreIndex(
      activeWorldId,
      loreScope,
      loreScope === 'session' ? selectedSessionId : '',
    )
    setLoreIndex(next)
  }, [activeWorldId, loreScope, selectedSessionId])

  useEffect(() => {
    void refresh()
    const handle = () => {
      void refresh()
      void refreshLoreIndex()
    }
    window.addEventListener('veyr-map-atlas-changed', handle)
    return () => window.removeEventListener('veyr-map-atlas-changed', handle)
  }, [refresh, refreshLoreIndex])

  useEffect(() => {
    void refreshLoreIndex()
  }, [refreshLoreIndex])

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      const result = await searchMapEntitiesForUi(query)
      if (!cancelled) setHits(result)
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [activeWorldId, query])

  useEffect(() => {
    if (!selectedEntityKey || !activeWorldId || (loreScope === 'session' && !selectedSessionId)) {
      setLore('')
      return
    }
    let cancelled = false
    void loadMapEntityLore(
      selectedEntityKey,
      loreScope,
      loreScopeId,
      activeWorldId,
    ).then((value) => {
      if (!cancelled) setLore(value)
    })
    return () => {
      cancelled = true
    }
  }, [activeWorldId, loreScope, loreScopeId, selectedEntityKey, selectedSessionId])

  useEffect(() => {
    setBoundWorldId(selectedSessionId ? getBoundMapWorldId(selectedSessionId) : null)
  }, [selectedSessionId])

  const handleImport = async (file: File, replace: boolean) => {
    setBusy(true)
    setNotice(null)
    try {
      const world = await importAzgaarJsonFile(file, replace ? activeWorldId : null)
      await refresh()
      setSelected(null)
      setWorldRootSelected(true)
      setQuery('')
      setNotice(
        replace
          ? `已替换「${world.name}」地图快照；同 ID 实体的别名、世界正典和剧情状态都保留。`
          : `已导入「${world.name}」。地图眼睛已切到自动。`,
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const handleMode = (next: MapEyeMode) => {
    setMapEyeMode(next)
    setModeState(next)
  }

  const handleBinding = (worldId: string | null) => {
    if (!selectedSessionId) return
    bindMapWorldToSession(selectedSessionId, worldId)
    setBoundWorldId(worldId)
    const session = sessions.find((item) => item.id === selectedSessionId)
    const world = worlds.find((item) => item.id === worldId)
    setNotice(
      worldId
        ? `「${session?.title ?? '当前会话'}」已绑定「${world?.name ?? '该地图'}」。这个 Chat 以后优先读取自己的地图。`
        : `已取消「${session?.title ?? '当前会话'}」的专属地图绑定；它会回退到全局当前世界。`,
    )
  }

  const handleSaveLore = async () => {
    if (!selectedEntityKey || !activeWorldId) return
    if (loreScope === 'session' && !selectedSessionId) {
      setNotice('先选择一个 Chat / 剧情线，再保存剧情状态。')
      return
    }
    setLoreBusy(true)
    setNotice(null)
    try {
      await saveMapEntityLore(
        selectedEntityKey,
        lore,
        loreScope,
        loreScopeId,
        activeWorldId,
      )
      await refreshLoreIndex()
      setNotice(
        loreScope === 'world'
          ? `已保存「${selectedEntityName}」的世界正典。替换地图快照也会保留。`
          : `已保存「${selectedEntityName}」在当前 Chat / 剧情线里的状态；其他剧情线不会被污染。`,
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setLoreBusy(false)
    }
  }

  const openLoreItem = async (item: MapLoreIndexItem) => {
    if (item.entityKey === getWorldRootEntityKey()) {
      setWorldRootSelected(true)
      setSelected(null)
      return
    }
    const result = await searchMapEntitiesForUi(item.entityName, 24)
    const hit = result.find((candidate) => candidate.key === item.entityKey)
    if (hit) {
      setSelected(hit)
      setWorldRootSelected(false)
      setQuery(hit.name)
    }
  }

  return (
    <main className="map-lab-page">
      <header className="map-lab-header">
        <Link className="map-lab-back" to="/">返回</Link>
        <p className="map-lab-kicker">LOCAL MAP ATLAS</p>
        <h1>地图工作台</h1>
        <p>Azgaar 地图留在浏览器本地。这里管理地图、Chat 绑定、世界正典和各剧情线状态；真正聊天仍使用原来的完整 Veyr Chat。</p>
        <nav className="map-lab-jump" aria-label="地图工作台区域">
          <a href="#map-snapshot">地图快照</a>
          <a href="#map-veyr">维尔诞生</a>
          <a href="#map-worker">后台预读</a>
          <a href="#map-binding">Chat 绑定</a>
          <a href="#map-eye">地图眼睛</a>
          <a href="#map-lore">设定档案</a>
        </nav>
      </header>

      <section className="map-lab-panel" id="map-snapshot">
        <div className="map-lab-panel__head">
          <div>
            <h2>地图快照</h2>
            <p>首次导入可用 Minimal JSON；想让 Veyr 统计降水、温度和大陆/国家宏观数据时，使用 Full JSON。</p>
          </div>
          <div className="map-lab-actions">
            <button type="button" disabled={busy} onClick={() => importInputRef.current?.click()}>
              导入新世界
            </button>
            <button
              type="button"
              disabled={busy || !activeWorld}
              onClick={() => replaceInputRef.current?.click()}
            >
              替换当前地图
            </button>
          </div>
        </div>

        <input
          ref={importInputRef}
          className="map-lab-file"
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void handleImport(file, false)
            event.currentTarget.value = ''
          }}
        />
        <input
          ref={replaceInputRef}
          className="map-lab-file"
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void handleImport(file, true)
            event.currentTarget.value = ''
          }}
        />

        {worlds.length > 0 ? (
          <>
            <label className="map-lab-select">
              <span>全局当前世界</span>
              <select
                value={activeWorldId ?? ''}
                onChange={(event) => {
                  const value = event.target.value || null
                  setActiveMapWorldId(value)
                  setActiveWorldIdState(value)
                  setSelected(null)
                  setWorldRootSelected(true)
                  setQuery('')
                }}
              >
                {worlds.map((world) => (
                  <option key={world.id} value={world.id}>{world.name}</option>
                ))}
              </select>
            </label>

            {activeWorld ? (
              <div className="map-lab-world-card">
                <div>
                  <strong>{activeWorld.name}</strong>
                  <span>{activeWorld.climateReady ? 'Full JSON · 宏观数据可算' : 'Minimal JSON · 轻量设定可读'}</span>
                </div>
                <dl>
                  <div><dt>城市</dt><dd>{activeWorld.counts.burg ?? 0}</dd></div>
                  <div><dt>国家</dt><dd>{activeWorld.counts.state ?? 0}</dd></div>
                  <div><dt>河流</dt><dd>{activeWorld.counts.river ?? 0}</dd></div>
                  <div><dt>道路</dt><dd>{activeWorld.counts.route ?? 0}</dd></div>
                  <div><dt>标记</dt><dd>{activeWorld.counts.marker ?? 0}</dd></div>
                  <div><dt>大陆/地貌</dt><dd>{activeWorld.counts.feature ?? 0}</dd></div>
                </dl>
              </div>
            ) : null}
          </>
        ) : (
          <p className="map-lab-empty">还没有地图。手机浏览器也可以直接导入 Azgaar 导出的 JSON。</p>
        )}
      </section>

      <MapVeyrPanel user={user} activeWorld={activeWorld} />

      <section className="map-lab-panel" id="map-binding">
        <h2>Chat 绑定</h2>
        <p className="map-lab-help">
          某个 Chat / RP / 小说会话可以固定使用自己的地图。没有专属绑定时才回退到上面的“全局当前世界”。
        </p>
        {sessions.length ? (
          <div className="map-lab-binding-grid">
            <label className="map-lab-select">
              <span>会话 / 剧情线</span>
              <select value={selectedSessionId} onChange={(event) => setSelectedSessionId(event.target.value)}>
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>{session.title || '未命名会话'}</option>
                ))}
              </select>
            </label>
            <label className="map-lab-select">
              <span>绑定地图</span>
              <select
                value={boundWorldId ?? ''}
                onChange={(event) => handleBinding(event.target.value || null)}
              >
                <option value="">使用全局当前世界</option>
                {worlds.map((world) => (
                  <option key={world.id} value={world.id}>{world.name}</option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <p className="map-lab-empty">还没有可绑定的 Chat。正常聊过一条会话后，这里就会出现。</p>
        )}
      </section>

      <section className="map-lab-panel" id="map-eye">
        <h2>地图眼睛</h2>
        <div className="map-lab-modes" role="radiogroup" aria-label="地图眼睛模式">
          {(Object.keys(modeCopy) as MapEyeMode[]).map((key) => (
            <label key={key} className={mode === key ? 'is-active' : ''}>
              <input
                type="radio"
                name="map-eye-mode"
                value={key}
                checked={mode === key}
                onChange={() => handleMode(key)}
              />
              <strong>{modeCopy[key].label}</strong>
              <span>{modeCopy[key].detail}</span>
            </label>
          ))}
        </div>
        <p className="map-lab-note">
          这个开关只控制普通 Chat 是否能读取地图。它不替换 Veyr 的 system prompt、Skill、连续性或情绪层，也不启动另一个聊天模型。关闭时地图消失，Veyr 本身不变。
        </p>
      </section>

      <section className="map-lab-panel" id="map-lore">
        <div className="map-lab-panel__head">
          <div>
            <h2>设定档案</h2>
            <p>地图数据负责“地理长什么样”；这里负责“这个世界已经确定了什么”。</p>
          </div>
          <div className="map-lab-lore-tabs" role="tablist" aria-label="设定作用域">
            <button
              type="button"
              className={loreScope === 'world' ? 'is-active' : ''}
              onClick={() => setLoreScope('world')}
            >
              世界正典
            </button>
            <button
              type="button"
              className={loreScope === 'session' ? 'is-active' : ''}
              onClick={() => setLoreScope('session')}
            >
              当前剧情线
            </button>
          </div>
        </div>

        {loreScope === 'session' ? (
          <label className="map-lab-select">
            <span>查看哪条剧情线</span>
            <select value={selectedSessionId} onChange={(event) => setSelectedSessionId(event.target.value)}>
              {sessions.map((session) => (
                <option key={session.id} value={session.id}>{session.title || '未命名会话'}</option>
              ))}
            </select>
          </label>
        ) : null}

        <div className="map-lab-target-row">
          <button
            type="button"
            className={worldRootSelected ? 'is-active' : ''}
            onClick={() => {
              setWorldRootSelected(true)
              setSelected(null)
            }}
          >
            <strong>{activeWorld?.name ?? '整张世界'}</strong>
            <span>world · 整体设定</span>
          </button>
        </div>

        <label className="map-lab-search">
          <span>或者找具体实体</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="城市、国家、大陆、河流、道路、Marker……"
            disabled={!activeWorld}
          />
        </label>
        <div className="map-lab-hit-list">
          {hits.slice(0, 12).map((hit) => (
            <button
              key={hit.key}
              type="button"
              className={!worldRootSelected && selected?.key === hit.key ? 'is-active' : ''}
              onClick={() => {
                setSelected(hit)
                setWorldRootSelected(false)
              }}
            >
              <strong>{hit.name}</strong>
              <span>{hit.type}{hit.aliases.length ? ` · 旧名 ${hit.aliases.join(' / ')}` : ''}</span>
            </button>
          ))}
        </div>

        {selectedEntityKey ? (
          <div className="map-lab-lore-editor">
            <div>
              <strong>{selectedEntityName}</strong>
              <span>
                {loreScope === 'world'
                  ? '所有使用这张地图的剧情共享'
                  : `仅「${sessions.find((session) => session.id === selectedSessionId)?.title ?? '当前剧情线'}」可见`}
              </span>
            </div>
            <textarea
              value={lore}
              onChange={(event) => setLore(event.target.value)}
              rows={9}
              placeholder={
                loreScope === 'world'
                  ? '写已经确定、长期成立的设定。地图重新导出后仍保留。'
                  : '写这一条剧情线当前发生到哪里的状态，例如“东码头已焚毁”“城主已失踪”。不会污染其他剧情线。'
              }
            />
            <button
              type="button"
              onClick={() => void handleSaveLore()}
              disabled={loreBusy || (loreScope === 'session' && !selectedSessionId)}
            >
              {loreBusy ? '保存中…' : loreScope === 'world' ? '保存世界正典' : '保存当前剧情状态'}
            </button>
          </div>
        ) : null}

        <div className="map-lab-lore-index">
          <div className="map-lab-lore-index__head">
            <strong>{loreScope === 'world' ? '已记录的世界正典' : '这条剧情线已经记住的状态'}</strong>
            <span>{loreIndex.length} 条</span>
          </div>
          {loreIndex.length ? (
            <div className="map-lab-lore-index__list">
              {loreIndex.map((item) => (
                <button key={`${item.entityKey}|${item.scope}|${item.scopeId}`} type="button" onClick={() => void openLoreItem(item)}>
                  <strong>{item.entityName}</strong>
                  <span>{item.entityType}</span>
                  <p>{item.content}</p>
                </button>
              ))}
            </div>
          ) : (
            <p className="map-lab-empty">
              {loreScope === 'world'
                ? '这张地图还没有额外世界正典。'
                : '这条剧情线还没有单独状态。你可以在这里写，也可以在 Chat 明确说“记到当前剧情线”。'}
            </p>
          )}
        </div>
      </section>

      {notice ? <p className="map-lab-notice" role="status">{notice}</p> : null}
    </main>
  )
}

export default MapLabPage
