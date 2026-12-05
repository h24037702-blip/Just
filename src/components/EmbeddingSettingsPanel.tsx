import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchEnabledModelsForProvider, type EnabledModelRecord, type LlmProvider } from '../storage/llmProviders'
import RoleProviderQuickAdd from './RoleProviderQuickAdd'
import {
  activateEmbeddingProfile,
  continueEmbeddingJob,
  createEmbeddingProfile,
  deleteEmbeddingProfile,
  enqueueEmbeddingJob,
  getEmbeddingIndexStatus,
  listEmbeddingJobs,
  listEmbeddingProfiles,
  setEmbeddingJobAction,
  verifyEmbeddingProfile,
  type EmbeddingIndexStatus,
  type EmbeddingJob,
  type EmbeddingProfile,
} from '../storage/embeddingIndex'

import { describeError } from '../utils/errorDetails'
import { supabase } from '../supabase/client'
type EmbeddingSettingsPanelProps = {
  userId: string | null
  providers: LlmProvider[]
  onProviderCreated?: (provider: LlmProvider) => void
}

type PanelStatus = 'idle' | 'loading' | 'working' | 'error'

type ProviderCatalogModel = {
  id: string
  name?: string
  capabilities?: Record<string, boolean>
}

const progressText = (job: EmbeddingJob) => {
  if (job.totalItems <= 0) return job.status === 'completed' ? '完成' : '0 项'
  const percent = Math.min(100, Math.round((job.completedItems / job.totalItems) * 100))
  return `${job.completedItems}/${job.totalItems} · ${percent}%`
}

const sourceLabel = (sourceType: string) => {
  switch (sourceType) {
    case 'library_all': return '全部资料库'
    case 'library_file': return '单个资料库文件'
    case 'memory_all': return '全部记忆'
    case 'memory': return '单条记忆'
    case 'profile_rebuild': return '完整重建'
    default: return sourceType
  }
}

const EmbeddingSettingsPanel = ({ userId, providers, onProviderCreated }: EmbeddingSettingsPanelProps) => {
  const [profiles, setProfiles] = useState<EmbeddingProfile[]>([])
  const [jobs, setJobs] = useState<EmbeddingJob[]>([])
  const [statusByProfile, setStatusByProfile] = useState<Record<string, EmbeddingIndexStatus[]>>({})
  const [panelStatus, setPanelStatus] = useState<PanelStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [newName, setNewName] = useState('Veyr Embedding')
  const [newProviderId, setNewProviderId] = useState('')
  const [newModelId, setNewModelId] = useState('')
  const [newDimensions, setNewDimensions] = useState('')
  const [providerModels, setProviderModels] = useState<EnabledModelRecord[]>([])
  const [providerCatalog, setProviderCatalog] = useState<ProviderCatalogModel[]>([])
  const [workingId, setWorkingId] = useState<string | null>(null)

  const providerMap = useMemo(() => new Map(providers.map((provider) => [provider.id, provider])), [providers])

  useEffect(() => {
    if (!newProviderId && providers.length > 0) {
      setNewProviderId(providers.find((provider) => provider.active)?.id ?? providers[0].id)
    }
  }, [newProviderId, providers])

  useEffect(() => {
    const client = supabase
    if (!userId || !newProviderId) {
      setProviderModels([])
      setProviderCatalog([])
      return
    }
    let active = true
    void Promise.allSettled([
      fetchEnabledModelsForProvider(userId, newProviderId),
      client
        ? client.functions.invoke('openrouter-models', { body: { provider_id: newProviderId } })
        : Promise.reject(new Error('Supabase client unavailable')),
    ]).then(([enabledResult, catalogResult]) => {
      if (!active) return
      setProviderModels(enabledResult.status === 'fulfilled' ? enabledResult.value : [])
      if (catalogResult.status === 'fulfilled' && !catalogResult.value.error) {
        setProviderCatalog((catalogResult.value.data?.models ?? []) as ProviderCatalogModel[])
      } else {
        setProviderCatalog([])
      }
    })
    return () => { active = false }
  }, [userId, newProviderId])

  const embeddingModels = useMemo(() => {
    const byId = new Map<string, { id: string; modelId: string; displayName: string; capabilities: Record<string, boolean> }>()
    for (const model of providerModels) {
      byId.set(model.modelId, {
        id: `enabled:${model.id}`,
        modelId: model.modelId,
        displayName: model.displayName || model.modelId,
        capabilities: model.capabilities || {},
      })
    }
    for (const model of providerCatalog) {
      const existing = byId.get(model.id)
      byId.set(model.id, {
        id: existing?.id ?? `catalog:${newProviderId}:${model.id}`,
        modelId: model.id,
        displayName: model.name || existing?.displayName || model.id,
        capabilities: { ...(existing?.capabilities || {}), ...(model.capabilities || {}) },
      })
    }
    const all = Array.from(byId.values())
    const likely = all.filter((model) =>
      model.capabilities.embedding || /embed|embedding/i.test(`${model.modelId} ${model.displayName}`),
    )
    return likely.length > 0 ? likely : all
  }, [newProviderId, providerCatalog, providerModels])

  const refresh = useCallback(async () => {
    if (!userId) {
      setProfiles([])
      setJobs([])
      setStatusByProfile({})
      return
    }
    setPanelStatus('loading')
    setError(null)
    try {
      const profileRows = await listEmbeddingProfiles()
      const [jobRows, statusPairs] = await Promise.all([
        listEmbeddingJobs(),
        Promise.all(profileRows.map(async (profile) => [profile.id, await getEmbeddingIndexStatus(profile.id)] as const)),
      ])
      setProfiles(profileRows)
      setJobs(jobRows)
      setStatusByProfile(Object.fromEntries(statusPairs))
      setPanelStatus('idle')
    } catch (cause) {
      console.warn('加载 Embedding 索引状态失败', cause)
      setPanelStatus('error')
      setError(await describeError(cause, '加载 Embedding 索引状态失败'))
    }
  }, [userId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const handleCreate = async () => {
    if (!userId) return
    const name = newName.trim()
    const modelId = newModelId.trim()
    const parsedDimensions = newDimensions.trim() ? Number(newDimensions) : null
    if (!name || !newProviderId || !modelId) {
      setError('请填写 Profile 名称、Provider 和 Embedding 模型 ID。')
      return
    }
    if (parsedDimensions !== null && (!Number.isInteger(parsedDimensions) || parsedDimensions <= 0)) {
      setError('向量维度必须是正整数；不知道时可以留空，由第一次请求自动识别。')
      return
    }
    setPanelStatus('working')
    setError(null)
    try {
      const created = await createEmbeddingProfile({
        userId,
        providerId: newProviderId,
        name,
        modelId,
        dimensions: parsedDimensions,
      })
      let verificationError: string | null = null
      try {
        await verifyEmbeddingProfile(created.id)
      } catch (cause) {
        verificationError = await describeError(cause, '模型验证失败')
      }
      setNewModelId('')
      setNewDimensions('')
      await refresh()
      if (verificationError) {
        setPanelStatus('error')
        setError(`Profile 已创建，但验证失败：${verificationError}`)
      }
    } catch (cause) {
      setPanelStatus('error')
      setError(await describeError(cause, '创建 Embedding Profile 失败'))
    }
  }

  const runNewJob = async (
    profile: EmbeddingProfile,
    sourceType: 'library_all' | 'memory_all' | 'profile_rebuild',
    mode: 'missing' | 'rebuild',
  ) => {
    setWorkingId(profile.id)
    setPanelStatus('working')
    setError(null)
    try {
      const jobId = await enqueueEmbeddingJob({ profileId: profile.id, sourceType, mode })
      await continueEmbeddingJob(jobId, 8)
      await refresh()
    } catch (cause) {
      setPanelStatus('error')
      setError(await describeError(cause, 'Embedding 任务失败'))
      await refresh().catch(() => undefined)
    } finally {
      setWorkingId(null)
    }
  }

  const handleContinue = async (job: EmbeddingJob) => {
    setWorkingId(job.id)
    setPanelStatus('working')
    setError(null)
    try {
      if (job.status === 'paused') await setEmbeddingJobAction(job.id, 'resume')
      if (job.status === 'failed') await setEmbeddingJobAction(job.id, 'retry')
      await continueEmbeddingJob(job.id, 8)
      await refresh()
    } catch (cause) {
      setPanelStatus('error')
      setError(await describeError(cause, '继续 Embedding 任务失败'))
      await refresh().catch(() => undefined)
    } finally {
      setWorkingId(null)
    }
  }

  const handleJobAction = async (job: EmbeddingJob, action: 'pause' | 'cancel') => {
    setWorkingId(job.id)
    setError(null)
    try {
      await setEmbeddingJobAction(job.id, action)
      await refresh()
    } catch (cause) {
      setError(await describeError(cause, '更新 Embedding 任务失败'))
    } finally {
      setWorkingId(null)
    }
  }

  const handleVerify = async (profile: EmbeddingProfile) => {
    setWorkingId(profile.id)
    setPanelStatus('working')
    setError(null)
    try {
      await verifyEmbeddingProfile(profile.id)
      await refresh()
    } catch (cause) {
      setPanelStatus('error')
      setError(await describeError(cause, 'Embedding 模型验证失败'))
      await refresh().catch(() => undefined)
    } finally {
      setWorkingId(null)
    }
  }

  const handleActivate = async (profile: EmbeddingProfile) => {
    setWorkingId(profile.id)
    setError(null)
    try {
      await activateEmbeddingProfile(profile.id)
      await refresh()
    } catch (cause) {
      setError(await describeError(cause, '切换 Embedding Profile 失败'))
    } finally {
      setWorkingId(null)
    }
  }

  const handleDelete = async (profile: EmbeddingProfile) => {
    setWorkingId(profile.id)
    setError(null)
    try {
      await deleteEmbeddingProfile(profile.id)
      await refresh()
    } catch (cause) {
      setError(await describeError(cause, '删除 Embedding Profile 失败'))
    } finally {
      setWorkingId(null)
    }
  }

  return (
    <div className="embedding-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">Embedding / 向量索引</h2>
        <p>资料库与记忆共用 Provider 系统。旧索引会保留，新的 Profile 完整后才允许切为 active。</p>
      </div>

      <div className="field-group embedding-create-grid">
        <label htmlFor="embedding-profile-name">新建 Embedding Profile</label>
        <RoleProviderQuickAdd
          userId={userId}
          roleLabel="Embedding"
          onCreated={(provider) => { onProviderCreated?.(provider); setNewProviderId(provider.id); setNewModelId('') }}
        />
        <input id="embedding-profile-name" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Profile 名称" />
        <select value={newProviderId} onChange={(event) => { setNewProviderId(event.target.value); setNewModelId('') }}>
          <option value="">选择 Provider</option>
          {providers.map((provider) => (
            <option key={provider.id} value={provider.id}>{provider.displayName}</option>
          ))}
        </select>
        <select value={embeddingModels.some((model) => model.modelId === newModelId) ? newModelId : ''} onChange={(event) => setNewModelId(event.target.value)}>
          <option value="">从所选 Provider 模型目录选择（可选）</option>
          {embeddingModels.map((model) => <option key={model.id} value={model.modelId}>{model.displayName || model.modelId}</option>)}
        </select>
        <input value={newModelId} onChange={(event) => setNewModelId(event.target.value)} placeholder="或直接手动填写 Embedding 模型 ID" />
        <p className="field-hint">自动读取失败也能直接手填；Provider、Key 与模型 ID 正确即可创建 Profile。</p>
        <input inputMode="numeric" value={newDimensions} onChange={(event) => setNewDimensions(event.target.value)} placeholder="维度（可留空自动识别）" />
        <div className="system-prompt-actions">
          <button type="button" className="primary" onClick={() => void handleCreate()} disabled={panelStatus === 'working' || !userId}>
            新建 Profile
          </button>
          <button type="button" className="ghost" onClick={() => void refresh()} disabled={panelStatus === 'loading'}>
            刷新索引状态
          </button>
        </div>
      </div>

      {error ? <div className="field-error embedding-error">{error}</div> : null}
      {panelStatus === 'loading' ? <div className="catalog-status">正在读取向量索引…</div> : null}
      {profiles.length === 0 && panelStatus !== 'loading' ? (
        <div className="empty-state">还没有 Embedding Profile。资料库全文搜索仍然可以使用 FTS，不会因为没有向量而失效。</div>
      ) : null}

      <div className="embedding-profile-list">
        {profiles.map((profile) => {
          const statusRows = statusByProfile[profile.id] ?? []
          const memory = statusRows.find((row) => row.sourceType === 'memory')
          const library = statusRows.find((row) => row.sourceType === 'library')
          const profileJobs = jobs.filter((job) => job.profileId === profile.id).slice(0, 6)
          const complete = statusRows.length > 0 && statusRows.every((row) => row.missingItems === 0 && row.staleItems === 0)
          const busy = workingId === profile.id
          const completeButInactive = complete && profile.status === 'ready' && !profile.active
          return (
            <div key={profile.id} className={`embedding-profile-card${profile.active ? ' active' : ''}`}>
              <div className="embedding-profile-head">
                <div>
                  <strong>{profile.name}</strong>
                  <span className="model-id">{profile.modelId}</span>
                  <span className="context-length">
                    {providerMap.get(profile.providerId ?? '')?.displayName ?? 'Provider 未找到'}
                    {' · '}{profile.dimensions ? `${profile.dimensions} 维` : '维度待识别'}
                    {profile.active ? ' · active' : ''}
                  </span>
                </div>
                <span className={`badge subtle embedding-profile-status ${profile.status}`}>{profile.status}</span>
              </div>

              <div className="embedding-status-grid">
                {[['资料库', library], ['记忆', memory]].map(([label, row]) => {
                  const value = row as EmbeddingIndexStatus | undefined
                  return (
                    <div key={label as string} className="embedding-status-card">
                      <strong>{label as string}</strong>
                      <span>{value ? `${value.indexedItems}/${value.totalItems} 已索引` : '状态未读取'}</span>
                      {value ? <span>缺失 {value.missingItems} · 过期 {value.staleItems}</span> : null}
                    </div>
                  )
                })}
              </div>

              {completeButInactive ? (
                <p className="field-hint">这个 Profile 已经把当前资料库 / 记忆索引建完，但还没有启用；资料库只使用 active Profile。</p>
              ) : null}

              <div className="system-prompt-actions embedding-actions">
                <button type="button" className="ghost" disabled={busy} onClick={() => void handleVerify(profile)}>
                  {profile.status === 'ready' ? '重新验证' : '验证模型'}
                </button>
                <button type="button" className="ghost" disabled={busy || profile.status !== 'ready'} onClick={() => void runNewJob(profile, 'library_all', 'missing')}>补建资料库</button>
                <button type="button" className="ghost" disabled={busy || profile.status !== 'ready'} onClick={() => void runNewJob(profile, 'memory_all', 'missing')}>补建记忆</button>
                <button type="button" className="ghost" disabled={busy || profile.status !== 'ready'} onClick={() => void runNewJob(profile, 'profile_rebuild', 'rebuild')}>完整重建</button>
                {!profile.active ? (
                  <button type="button" className="primary" disabled={busy || profile.status !== 'ready' || !complete} onClick={() => void handleActivate(profile)}>启用为当前向量索引</button>
                ) : <span className="system-prompt-status">当前索引</span>}
                {!profile.active ? <button type="button" className="ghost danger" disabled={busy} onClick={() => void handleDelete(profile)}>删除</button> : null}
              </div>

              {profileJobs.length > 0 ? (
                <div className="embedding-jobs">
                  {profileJobs.map((job) => (
                    <div key={job.id} className="embedding-job-row">
                      <div>
                        <strong>{sourceLabel(job.sourceType)}</strong>
                        <span>{job.status} · {progressText(job)}</span>
                        {job.lastError ? <span className="field-error">{job.lastError}</span> : null}
                      </div>
                      <div className="embedding-job-actions">
                        {['queued', 'paused', 'failed'].includes(job.status) ? (
                          <button type="button" className="ghost small" disabled={workingId === job.id} onClick={() => void handleContinue(job)}>
                            {job.status === 'failed' ? '重试' : '继续'}
                          </button>
                        ) : null}
                        {['queued', 'running'].includes(job.status) ? (
                          <button type="button" className="ghost small" disabled={workingId === job.id} onClick={() => void handleJobAction(job, 'pause')}>暂停</button>
                        ) : null}
                        {!['completed', 'cancelled'].includes(job.status) ? (
                          <button type="button" className="ghost danger small" disabled={workingId === job.id} onClick={() => void handleJobAction(job, 'cancel')}>取消</button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default EmbeddingSettingsPanel
