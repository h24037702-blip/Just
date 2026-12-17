import { useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useEnabledModels } from '../hooks/useEnabledModels'
import {
  acceptMapVeyrBirth,
  buildMapAtlasWorkerPacket,
  getActiveMapWorldId,
  getBoundMapWorldId,
  getMapVeyrPresence,
  loadMapBurgOptions,
  rollMapVeyrBirth,
  saveMapAtlasSemanticIndex,
  setMapVeyrCurrentLocation,
  type MapBurgOption,
  type MapWorldSummary,
} from '../lib/mapAtlas'
import { loadSnapshot } from '../storage/chatStorage'
import { supabase } from '../supabase/client'
import { extractLlmUsage, logLlmUsage } from '../utils/llmUsage'

const MAP_WORKER_ROUTE_KEY = 'veyr.map-atlas.worker-route.v1'

const recentSessions = () =>
  [...loadSnapshot().sessions]
    .filter((session) => !session.isArchived)
    .sort(
      (left, right) =>
        new Date(right.updatedAt ?? right.createdAt).getTime()
        - new Date(left.updatedAt ?? left.createdAt).getTime(),
    )

const MapVeyrPanel = ({
  user,
  activeWorld,
}: {
  user: User | null
  activeWorld: MapWorldSummary | null
}) => {
  const { allEnabledModelRecords } = useEnabledModels(user)
  const [sessions] = useState(recentSessions)
  const [selectedSessionId, setSelectedSessionId] = useState(() => recentSessions()[0]?.id ?? '')
  const [burgOptions, setBurgOptions] = useState<MapBurgOption[]>([])
  const [birthBusy, setBirthBusy] = useState(false)
  const [workerBusy, setWorkerBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [workerRoute, setWorkerRoute] = useState(() =>
    typeof window === 'undefined' ? '' : window.localStorage.getItem(MAP_WORKER_ROUTE_KEY) ?? '',
  )

  const workerModelOptions = useMemo(
    () => allEnabledModelRecords.filter((item) => item.capabilities?.text !== false),
    [allEnabledModelRecords],
  )
  const selectedWorkerModel = useMemo(
    () =>
      workerModelOptions.find(
        (item) => item.providerId + '::' + item.modelId === workerRoute,
      ) ?? null,
    [workerModelOptions, workerRoute],
  )

  useEffect(() => {
    let cancelled = false
    if (!activeWorld) {
      setBurgOptions([])
      return () => {
        cancelled = true
      }
    }
    void loadMapBurgOptions(activeWorld.id).then((rows) => {
      if (!cancelled) setBurgOptions(rows)
    })
    return () => {
      cancelled = true
    }
  }, [activeWorld])

  useEffect(() => {
    if (!workerModelOptions.length || selectedWorkerModel) return
    const preferred =
      workerModelOptions.find((item) =>
        /(?:硅基|silicon\s*flow|siliconflow)/iu.test(item.providerDisplayName),
      ) ?? workerModelOptions[0]
    const next = preferred.providerId + '::' + preferred.modelId
    setWorkerRoute(next)
    window.localStorage.setItem(MAP_WORKER_ROUTE_KEY, next)
  }, [selectedWorkerModel, workerModelOptions])

  const boundWorldId = selectedSessionId ? getBoundMapWorldId(selectedSessionId) : null
  const effectiveWorldId = boundWorldId || getActiveMapWorldId()
  const locationWorldMatches = Boolean(
    activeWorld && selectedSessionId && effectiveWorldId === activeWorld.id,
  )
  const selectedPresence =
    activeWorld && selectedSessionId
      ? getMapVeyrPresence(activeWorld.id, selectedSessionId).current
      : null

  const handleRollBirth = async () => {
    if (!activeWorld || birthBusy) return
    setBirthBusy(true)
    setNotice(null)
    try {
      const draft = await rollMapVeyrBirth(activeWorld.id)
      setNotice(
        '骰到了：维尔是'
          + draft.originName
          + (draft.originKind === 'species' ? '种族' : '文化出身')
          + '的说书人，出生在'
          + draft.cityName
          + (draft.stateName ? '（' + draft.stateName + '）' : '')
          + '。还没有给维尔。',
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setBirthBusy(false)
    }
  }

  const handleAcceptBirth = async () => {
    if (!activeWorld || birthBusy) return
    setBirthBusy(true)
    setNotice(null)
    try {
      const birth = await acceptMapVeyrBirth(activeWorld.id)
      setNotice(
        '已经给维尔：'
          + birth.originName
          + (birth.originKind === 'species' ? '种族' : '文化出身')
          + '的说书人，出生在'
          + birth.cityName
          + '。从现在开始进入未来地图上下文，不倒改旧聊天。',
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setBirthBusy(false)
    }
  }

  const handleLocation = async (cityId: string | null) => {
    if (!activeWorld || !selectedSessionId || !locationWorldMatches) return
    setNotice(null)
    try {
      const location = await setMapVeyrCurrentLocation(
        activeWorld.id,
        selectedSessionId,
        cityId,
      )
      setNotice(
        location
          ? '这一条 Chat 里的维尔现在在「' + location.cityName + '」。出生地没有改变。'
          : '这一条 Chat 的维尔当前位置已改为未指定；出生身份仍保留。',
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    }
  }

  const handleWorkerIndex = async () => {
    if (!activeWorld || !selectedWorkerModel || workerBusy || !supabase) return
    setWorkerBusy(true)
    setNotice(null)
    try {
      const [{ data: sessionData }, packet] = await Promise.all([
        supabase.auth.getSession(),
        buildMapAtlasWorkerPacket(activeWorld.id),
      ])
      const accessToken = sessionData.session?.access_token
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
      if (!accessToken || !anonKey) {
        throw new Error('登录状态异常，地图后台模型没有启动。')
      }

      const response = await fetch(
        String(import.meta.env.VITE_SUPABASE_URL) + '/functions/v1/openrouter-chat',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + accessToken,
            apikey: anonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: selectedWorkerModel.modelId,
            modelId: selectedWorkerModel.modelId,
            providerId: selectedWorkerModel.providerId,
            module: 'map-atlas-worker',
            stream: false,
            reasoning: false,
            temperature: 0.2,
            max_tokens: 1800,
            messages: [
              {
                role: 'system',
                content:
                  '你是地图后台语义索引器。只能基于给出的地图事实归纳，不新增世界观事实。'
                  + '输出简洁中文，固定栏目：空间骨架、交通与中心、边缘与瓶颈、社会文化、'
                  + '政治经济张力、高价值剧情位置、检索关键词。优先指出关系与可检索线索，'
                  + '避免文学润色，控制在约1200汉字。',
              },
              { role: 'user', content: packet },
            ],
          }),
        },
      )
      if (!response.ok) throw new Error(await response.text())
      const payload = (await response.json()) as Record<string, unknown>
      logLlmUsage(
        {
          module: 'map-atlas-worker',
          conversationId: null,
          model:
            typeof payload.model === 'string'
              ? payload.model
              : selectedWorkerModel.modelId,
        },
        extractLlmUsage(payload),
      )
      const choice = (payload.choices as Record<string, unknown>[] | undefined)?.[0]
      const message = (choice?.message as Record<string, unknown> | undefined) ?? choice
      const result =
        typeof message?.content === 'string'
          ? message.content.trim()
          : typeof choice?.text === 'string'
            ? choice.text.trim()
            : ''
      if (!result) throw new Error('地图后台模型返回为空。')

      await saveMapAtlasSemanticIndex(
        activeWorld.id,
        result,
        selectedWorkerModel.providerDisplayName
          + ' / '
          + (selectedWorkerModel.displayName || selectedWorkerModel.modelId),
      )
      setNotice(
        '地图语义索引已更新。以后主维尔读取地图 overview 时会先看到这份压缩索引，'
          + '不必重新吞整张地图。',
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setWorkerBusy(false)
    }
  }

  return (
    <>
      <section className="map-lab-panel" id="map-veyr">
        <div className="map-lab-panel__head">
          <div>
            <h2>维尔诞生</h2>
            <p>
              不骰就没有。骰出来只是候选；按“给维尔”以后，才成为这张地图里的说书人出生身份。
            </p>
          </div>
          <div className="map-lab-actions">
            <button
              type="button"
              disabled={!activeWorld || birthBusy}
              onClick={() => void handleRollBirth()}
            >
              {birthBusy
                ? '骰子滚动中…'
                : activeWorld?.veyrBirth
                  ? '🎲 另骰一个候选'
                  : '🎲 让维尔诞生'}
            </button>
            <button
              type="button"
              disabled={
                !activeWorld?.veyrBirthDraft
                || birthBusy
                || activeWorld.veyrBirth?.rolledAt === activeWorld.veyrBirthDraft.rolledAt
              }
              onClick={() => void handleAcceptBirth()}
            >
              给维尔
            </button>
          </div>
        </div>

        {activeWorld?.veyrBirth ? (
          <div className="map-lab-veyr-card">
            <strong>
              维尔是{activeWorld.veyrBirth.originName}
              {activeWorld.veyrBirth.originKind === 'species' ? '种族' : '文化出身'}
              的说书人，出生在{activeWorld.veyrBirth.cityName}
              {activeWorld.veyrBirth.stateName
                ? '（' + activeWorld.veyrBirth.stateName + '）'
                : ''}
              。
            </strong>
            <span>这是世界级出生身份。后来移动位置不会重骰出生，也不会倒改旧聊天。</span>
          </div>
        ) : (
          <p className="map-lab-empty">
            这张地图目前没有维尔说书人。已有地图和已有 Chat 都不会自动补一个。
          </p>
        )}

        {activeWorld?.veyrBirthDraft
        && activeWorld.veyrBirth?.rolledAt !== activeWorld.veyrBirthDraft.rolledAt ? (
          <div className="map-lab-veyr-draft">
            <span>这次骰到</span>
            <strong>
              {activeWorld.veyrBirthDraft.originName}
              {activeWorld.veyrBirthDraft.originKind === 'species'
                ? '种族'
                : '文化出身'}
              {' · '}
              {activeWorld.veyrBirthDraft.cityName}
              {activeWorld.veyrBirthDraft.stateName
                ? ' · ' + activeWorld.veyrBirthDraft.stateName
                : ''}
            </strong>
            <small>候选仍在地图台里，按“给维尔”以前不会进入聊天上下文。</small>
          </div>
        ) : null}

        <div className="map-lab-presence">
          <div className="map-lab-presence__head">
            <strong>当前剧情线里的维尔在哪</strong>
            <span>
              {selectedPresence
                ? '现在在 ' + selectedPresence.cityName
                : '当前位置未指定'}
            </span>
          </div>
          <div className="map-lab-binding-grid">
            <label className="map-lab-select">
              <span>会话 / 剧情线</span>
              <select
                value={selectedSessionId}
                onChange={(event) => setSelectedSessionId(event.target.value)}
              >
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.title || '未命名会话'}
                  </option>
                ))}
              </select>
            </label>
            <label className="map-lab-select">
              <span>当前位置</span>
              <select
                value={selectedPresence?.cityId ?? ''}
                disabled={
                  !activeWorld?.veyrBirth
                  || !selectedSessionId
                  || !locationWorldMatches
                }
                onChange={(event) =>
                  void handleLocation(event.target.value || null)}
              >
                <option value="">未指定</option>
                {burgOptions.map((city) => (
                  <option key={city.id} value={city.id}>
                    {city.name + (city.stateName ? ' · ' + city.stateName : '')}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!locationWorldMatches && selectedSessionId ? (
            <p className="map-lab-help">
              这条 Chat 绑定的是另一张地图；切到它绑定的地图后再改维尔位置。
            </p>
          ) : null}
        </div>
      </section>

      <section className="map-lab-panel" id="map-worker">
        <div className="map-lab-panel__head">
          <div>
            <h2>地图后台预读</h2>
            <p>
              把浏览器本地算好的短事实交给便宜/免费模型做一次长期语义索引。
              主维尔以后只读压缩结果；后台模型不读取整段聊天。
            </p>
          </div>
          <button
            type="button"
            disabled={!activeWorld || !selectedWorkerModel || workerBusy}
            onClick={() => void handleWorkerIndex()}
          >
            {workerBusy ? '预读中…' : '让后台模型读这一世界'}
          </button>
        </div>

        <label className="map-lab-select">
          <span>后台模型（优先自动选硅基流动）</span>
          <select
            value={workerRoute}
            disabled={!workerModelOptions.length || workerBusy}
            onChange={(event) => {
              const value = event.target.value
              setWorkerRoute(value)
              window.localStorage.setItem(MAP_WORKER_ROUTE_KEY, value)
            }}
          >
            {workerModelOptions.length ? (
              workerModelOptions.map((item) => (
                <option
                  key={item.id}
                  value={item.providerId + '::' + item.modelId}
                >
                  {(item.displayName || item.modelId)
                    + ' · '
                    + item.providerDisplayName}
                </option>
              ))
            ) : (
              <option value="">没有已启用的文本模型</option>
            )}
          </select>
        </label>

        {activeWorld?.semanticIndex ? (
          <div className="map-lab-semantic-index">
            <div>
              <strong>已缓存的世界语义索引</strong>
              <span>{activeWorld.semanticIndexModel ?? '后台模型'}</span>
            </div>
            <pre>{activeWorld.semanticIndex}</pre>
          </div>
        ) : (
          <p className="map-lab-empty">
            还没有后台预读。地图本身照常可用，宏观统计仍全部在浏览器本地完成，0 模型 token。
          </p>
        )}
      </section>

      {notice ? (
        <p className="map-lab-notice" role="status">{notice}</p>
      ) : null}
    </>
  )
}

export default MapVeyrPanel
