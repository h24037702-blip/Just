import { useEffect, useMemo, useState } from 'react'
import type { EnabledModelRecord, LlmProvider } from '../storage/llmProviders'
import {
  DEFAULT_SCRAPLING_PREFILTER_SETTINGS,
  fetchScraplingPrefilterSettings,
  saveScraplingPrefilterSettings,
  type ScraplingPrefilterCandidate,
  type ScraplingPrefilterSettings,
} from '../storage/scraplingPrefilterSettings'
import { describeError } from '../utils/errorDetails'

type Props = {
  userId: string | null
  providers: LlmProvider[]
  enabledModels: EnabledModelRecord[]
}

const cloneDefault = (): ScraplingPrefilterSettings => ({
  ...DEFAULT_SCRAPLING_PREFILTER_SETTINGS,
  candidates: [],
})

const ScraplingPrefilterSettingsPanel = ({ userId, providers, enabledModels }: Props) => {
  const [draft, setDraft] = useState<ScraplingPrefilterSettings>(cloneDefault)
  const [status, setStatus] = useState<'idle' | 'loading' | 'saving' | 'saved' | 'error'>('idle')
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) {
      setDraft(cloneDefault())
      return
    }
    let active = true
    setStatus('loading')
    void fetchScraplingPrefilterSettings(userId)
      .then((value) => {
        if (!active) return
        setDraft({ ...value, candidates: [...value.candidates] })
        setStatus('idle')
      })
      .catch(async (error) => {
        if (!active) return
        setStatus('error')
        setMessage(await describeError(error, '读取 Scrapling 预过滤设置失败'))
      })
    return () => { active = false }
  }, [userId])

  const modelMap = useMemo(() => {
    const next = new Map<string, EnabledModelRecord[]>()
    for (const model of enabledModels) {
      const rows = next.get(model.providerId) ?? []
      rows.push(model)
      next.set(model.providerId, rows)
    }
    return next
  }, [enabledModels])

  const updateCandidate = (index: number, patch: Partial<ScraplingPrefilterCandidate>) => {
    setDraft((current) => ({
      ...current,
      candidates: current.candidates.map((candidate, candidateIndex) =>
        candidateIndex === index ? { ...candidate, ...patch } : candidate,
      ),
    }))
    setStatus('idle')
    setMessage(null)
  }

  const addCandidate = () => {
    const provider = providers.find((item) => (modelMap.get(item.id)?.length ?? 0) > 0) ?? providers[0]
    const firstModel = provider ? modelMap.get(provider.id)?.[0] : undefined
    setDraft((current) => ({
      ...current,
      candidates: [
        ...current.candidates,
        { providerId: provider?.id ?? '', modelId: firstModel?.modelId ?? '' },
      ],
    }))
    setStatus('idle')
  }

  const removeCandidate = (index: number) => {
    setDraft((current) => ({
      ...current,
      candidates: current.candidates.filter((_, candidateIndex) => candidateIndex !== index),
    }))
    setStatus('idle')
  }

  const save = async () => {
    if (!userId) return
    const valid = draft.candidates.filter((candidate) => candidate.providerId && candidate.modelId)
    const unique = new Set(valid.map((candidate) => candidate.providerId + ':' + candidate.modelId))
    if (draft.enabled && unique.size < 2) {
      setStatus('error')
      setMessage('启用后至少需要两个不同的候选模型，才能轮换或故障切换。')
      return
    }

    setStatus('saving')
    setMessage(null)
    try {
      await saveScraplingPrefilterSettings(userId, {
        ...draft,
        candidates: valid,
      })
      setDraft((current) => ({ ...current, candidates: valid }))
      setStatus('saved')
      setMessage('Scrapling 预过滤设置已保存。')
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '保存 Scrapling 预过滤设置失败'))
    }
  }

  return (
    <div className="scrapling-prefilter-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">Scrapling 预过滤 / 中间模型池</h2>
        <p>大网页先交给便宜模型挑出相关原文块，再把原文交给聊天模型。短结果直接跳过；过滤层出错默认绕过，不阻塞 Scrapling。</p>
      </div>

      <label className="toggle-control">
        <input
          type="checkbox"
          checked={draft.enabled}
          disabled={!userId || status === 'loading' || status === 'saving'}
          onChange={(event) => {
            setDraft((current) => ({ ...current, enabled: event.target.checked }))
            setStatus('idle')
          }}
        />
        <span>{draft.enabled ? '预过滤已开启' : '预过滤已关闭'}</span>
      </label>

      <div className="field-group">
        <label htmlFor="scrapling-prefilter-strategy">候选策略</label>
        <select
          id="scrapling-prefilter-strategy"
          value={draft.strategy}
          onChange={(event) => {
            setDraft((current) => ({
              ...current,
              strategy: event.target.value === 'failover' ? 'failover' : 'round_robin',
            }))
            setStatus('idle')
          }}
        >
          <option value="round_robin">轮换：每次从下一个模型开始</option>
          <option value="failover">优先级：从第一项开始，失败再切换</option>
        </select>
      </div>

      <div className="field-group">
        <label htmlFor="scrapling-prefilter-min-chars">开始过滤的最小文本长度</label>
        <input
          id="scrapling-prefilter-min-chars"
          type="number"
          min={8000}
          max={500000}
          step={1000}
          value={draft.minChars}
          onChange={(event) => {
            setDraft((current) => ({ ...current, minChars: Number(event.target.value) || 32000 }))
            setStatus('idle')
          }}
        />
        <p className="field-hint">默认 32000 字符，约等于几千到八千余 token 的量级。低于阈值不调用中间模型。</p>
      </div>

      <div className="field-group">
        <label htmlFor="scrapling-prefilter-failure">全部候选失败时</label>
        <select
          id="scrapling-prefilter-failure"
          value={draft.failureMode}
          onChange={(event) => {
            setDraft((current) => ({
              ...current,
              failureMode: event.target.value === 'stop' ? 'stop' : 'bypass',
            }))
            setStatus('idle')
          }}
        >
          <option value="bypass">直接把 Scrapling 原文交给聊天模型</option>
          <option value="stop">停止本次工具链并报告错误</option>
        </select>
      </div>

      <div className="field-group">
        <label>候选模型（启用时至少两个）</label>
        {draft.candidates.map((candidate, index) => {
          const providerModels = modelMap.get(candidate.providerId) ?? []
          return (
            <div className="provider-key-row" key={index}>
              <select
                value={candidate.providerId}
                onChange={(event) => {
                  const providerId = event.target.value
                  const first = modelMap.get(providerId)?.[0]
                  updateCandidate(index, { providerId, modelId: first?.modelId ?? '' })
                }}
              >
                <option value="">选择 Provider</option>
                {providers.map((provider) => (
                  <option key={provider.id} value={provider.id}>{provider.displayName}</option>
                ))}
              </select>
              <select
                value={candidate.modelId}
                onChange={(event) => updateCandidate(index, { modelId: event.target.value })}
              >
                <option value="">选择已启用模型</option>
                {providerModels.map((model) => (
                  <option key={model.id} value={model.modelId}>{model.displayName || model.modelId}</option>
                ))}
                {candidate.modelId && !providerModels.some((model) => model.modelId === candidate.modelId) ? (
                  <option value={candidate.modelId}>{candidate.modelId}（旧配置 / 当前未启用）</option>
                ) : null}
              </select>
              <button type="button" className="ghost small" onClick={() => removeCandidate(index)}>移除</button>
            </div>
          )
        })}
        <button type="button" className="ghost small" onClick={addCandidate}>添加候选模型</button>
        <p className="field-hint">模型只返回“保留哪些原文块”的编号，不负责重写或总结网页事实。建议选择便宜、快速、32K 以上上下文的文本模型。</p>
      </div>

      <div className="system-prompt-actions">
        <button
          type="button"
          className="primary"
          disabled={!userId || status === 'loading' || status === 'saving'}
          onClick={() => void save()}
        >
          {status === 'saving' ? '保存中…' : '保存预过滤设置'}
        </button>
        {message ? <span className={status === 'error' ? 'field-error' : 'field-hint'}>{message}</span> : null}
      </div>
    </div>
  )
}

export default ScraplingPrefilterSettingsPanel
