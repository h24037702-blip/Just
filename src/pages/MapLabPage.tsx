import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  getActiveMapWorldId,
  getMapEyeMode,
  importAzgaarJsonFile,
  loadMapEntityLore,
  loadMapWorlds,
  saveMapEntityLore,
  searchMapEntitiesForUi,
  setActiveMapWorldId,
  setMapEyeMode,
  type MapEntityHit,
  type MapEyeMode,
  type MapWorldSummary,
} from '../lib/mapAtlas'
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

const MapLabPage = () => {
  const [worlds, setWorlds] = useState<MapWorldSummary[]>([])
  const [activeWorldId, setActiveWorldIdState] = useState<string | null>(getActiveMapWorldId())
  const [mode, setModeState] = useState<MapEyeMode>(getMapEyeMode())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<MapEntityHit[]>([])
  const [selected, setSelected] = useState<MapEntityHit | null>(null)
  const [lore, setLore] = useState('')
  const [loreBusy, setLoreBusy] = useState(false)
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const replaceInputRef = useRef<HTMLInputElement | null>(null)

  const activeWorld = useMemo(
    () => worlds.find((world) => world.id === activeWorldId) ?? null,
    [activeWorldId, worlds],
  )

  const refresh = useCallback(async () => {
    const next = await loadMapWorlds()
    setWorlds(next)
    const active = getActiveMapWorldId()
    const valid = next.some((world) => world.id === active)
    const nextActive = valid ? active : next[0]?.id ?? null
    if (nextActive !== active) setActiveMapWorldId(nextActive)
    setActiveWorldIdState(nextActive)
    setModeState(getMapEyeMode())
  }, [])

  useEffect(() => {
    void refresh()
    const handle = () => void refresh()
    window.addEventListener('veyr-map-atlas-changed', handle)
    return () => window.removeEventListener('veyr-map-atlas-changed', handle)
  }, [refresh])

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
    if (!selected) {
      setLore('')
      return
    }
    let cancelled = false
    void loadMapEntityLore(selected.key).then((value) => {
      if (!cancelled) setLore(value)
    })
    return () => {
      cancelled = true
    }
  }, [selected])

  const handleImport = async (file: File, replace: boolean) => {
    setBusy(true)
    setNotice(null)
    try {
      const world = await importAzgaarJsonFile(file, replace ? activeWorldId : null)
      await refresh()
      setSelected(null)
      setQuery('')
      setNotice(
        replace
          ? `已替换「${world.name}」地图快照；同 ID 实体的别名与 Veyr lore 已保留。`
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

  const handleSaveLore = async () => {
    if (!selected) return
    setLoreBusy(true)
    setNotice(null)
    try {
      await saveMapEntityLore(selected.key, lore)
      setNotice(`已保存「${selected.name}」的世界正典。以后替换地图快照也会保留。`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setLoreBusy(false)
    }
  }

  return (
    <main className="map-lab-page">
      <header className="map-lab-header">
        <Link className="map-lab-back" to="/">返回</Link>
        <p className="map-lab-kicker">LOCAL MAP ATLAS</p>
        <h1>地图工作台</h1>
        <p>Azgaar 地图留在浏览器本地。Veyr 只按需读取小范围资料，完整 Chat 提示词始终照常继承。</p>
      </header>

      <section className="map-lab-panel">
        <div className="map-lab-panel__head">
          <div>
            <h2>地图快照</h2>
            <p>首次导入可用 Minimal JSON；想让 Veyr 统计降水、温度和大陆/国家气候时，使用 Full JSON。</p>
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
              <span>当前世界</span>
              <select
                value={activeWorldId ?? ''}
                onChange={(event) => {
                  const value = event.target.value || null
                  setActiveMapWorldId(value)
                  setActiveWorldIdState(value)
                  setSelected(null)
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
                  <span>{activeWorld.climateReady ? 'Full JSON · 气候可读' : 'Minimal JSON · 轻量设定可读'}</span>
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

      <section className="map-lab-panel">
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
          这个开关只决定地图工具是否对普通 Chat 可见，不替换 Veyr 的 system prompt，也不启动另一个聊天模型。RP / 小说页后续可复用同一地图层，不另造缩水聊天。
        </p>
      </section>

      <section className="map-lab-panel">
        <h2>世界正典</h2>
        <p className="map-lab-help">地图负责地理；这里保存不会因重新导出地图而丢失的城市、国家和地点设定。</p>
        <label className="map-lab-search">
          <span>找地图实体</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="输入城市、国家、大陆、河流……"
            disabled={!activeWorld}
          />
        </label>
        <div className="map-lab-hit-list">
          {hits.slice(0, 12).map((hit) => (
            <button
              key={hit.key}
              type="button"
              className={selected?.key === hit.key ? 'is-active' : ''}
              onClick={() => setSelected(hit)}
            >
              <strong>{hit.name}</strong>
              <span>{hit.type}{hit.aliases.length ? ` · 旧名 ${hit.aliases.join(' / ')}` : ''}</span>
            </button>
          ))}
        </div>

        {selected ? (
          <div className="map-lab-lore-editor">
            <div>
              <strong>{selected.name}</strong>
              <span>{selected.type} · {selected.id}</span>
            </div>
            <textarea
              value={lore}
              onChange={(event) => setLore(event.target.value)}
              rows={8}
              placeholder="写这里真正长期成立的设定。地图更新后仍保留。剧情分支状态以后单独放在对应 RP / 小说线，不会污染这里。"
            />
            <button type="button" onClick={() => void handleSaveLore()} disabled={loreBusy}>
              {loreBusy ? '保存中…' : '保存世界正典'}
            </button>
          </div>
        ) : null}
      </section>

      {notice ? <p className="map-lab-notice" role="status">{notice}</p> : null}
    </main>
  )
}

export default MapLabPage
