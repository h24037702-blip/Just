import { useEffect, useState } from 'react'
import {
  fetchWebSearchSettings,
  saveWebSearchSettings,
  type WebSearchProvider,
  type WebSearchKeyMap,
  type WebSearchSettings,
} from '../storage/webSearchSettings'
import { invalidateMcpToolsCache } from '../lib/mcpTools'
import { describeError } from '../utils/errorDetails'

type Props = {
  userId: string | null
}

const WebSearchSettingsPanel = ({ userId }: Props) => {
  const [enabled, setEnabled] = useState(false)
  const [provider, setProvider] = useState<WebSearchProvider>('keenable')
  const [maxResults, setMaxResults] = useState(5)
  const [apiKey, setApiKey] = useState('')
  const [apiKeys, setApiKeys] = useState<WebSearchKeyMap>({})
  const [showApiKey, setShowApiKey] = useState(false)
  const [status, setStatus] = useState<'idle' | 'loading' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    let active = true
    const loadingTimer = window.setTimeout(() => {
      if (!active) return
      setStatus('loading')
      setError(null)
    }, 0)
    void fetchWebSearchSettings(userId)
      .then((settings) => {
        if (!active) return
        setEnabled(settings.enabled)
        setProvider(settings.provider)
        setMaxResults(settings.maxResults)
        setApiKey(settings.apiKey)
        setApiKeys(settings.apiKeys)
        setStatus('idle')
      })
      .catch(async (cause) => {
        if (!active) return
        setStatus('error')
        setError(await describeError(cause, '读取 Web Search 设置失败'))
      })
    return () => {
      active = false
      window.clearTimeout(loadingTimer)
    }
  }, [userId])


  const persistSettings = async (next: WebSearchSettings) => {
    if (!userId) return null
    setStatus('saving')
    setError(null)
    try {
      const saved = await saveWebSearchSettings(userId, next)
      setEnabled(saved.enabled)
      setProvider(saved.provider)
      setMaxResults(saved.maxResults)
      setApiKey(saved.apiKey)
      setApiKeys(saved.apiKeys)
      invalidateMcpToolsCache()
      setStatus('saved')
      return saved
    } catch (cause) {
      setStatus('error')
      setError(await describeError(cause, '保存 Web Search 设置失败'))
      return null
    }
  }

  const handleEnabledChange = async (nextEnabled: boolean) => {
    const previousEnabled = enabled
    setEnabled(nextEnabled)
    const saved = await persistSettings({ enabled: nextEnabled, provider, maxResults, apiKey, apiKeys })
    if (!saved) setEnabled(previousEnabled)
  }

  const handleSave = async () => {
    await persistSettings({ enabled, provider, maxResults, apiKey, apiKeys })
  }

  const handleProviderChange = (next: WebSearchProvider) => {
    const nextKeys = { ...apiKeys, [provider]: apiKey }
    setApiKeys(nextKeys)
    setProvider(next)
    setApiKey(nextKeys[next] ?? '')
    setShowApiKey(false)
    setStatus('idle')
  }

  return (
    <div className="web-search-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">Web Search</h2>
        <p>Web 是统一「搜索」中的外部网络来源。启用后，聊天里打开「搜索」时才会把 web_search 提供给模型；普通「工具」不会加载它。</p>
      </div>

      <div className="field-group">
        <label className="toggle-control">
          <input
            type="checkbox"
            checked={enabled}
            disabled={!userId || status === 'saving' || status === 'loading'}
            onChange={(event) => { void handleEnabledChange(event.target.checked) }}
          />
          <span>{status === 'saving' ? '正在保存 Web Search…' : enabled ? 'Web Search 来源已启用' : 'Web Search 来源已关闭'}</span>
        </label>
      </div>

      <div className="field-group">
        <label htmlFor="web-search-provider">Search Provider</label>
        <select id="web-search-provider" value={provider} disabled={status === 'loading' || status === 'saving'} onChange={(event) => handleProviderChange(event.target.value as WebSearchProvider)}>
          <option value="keenable">Keenable Pro（Key 可选）</option>
          <option value="exa">Exa</option>
          <option value="brave">Brave Search</option>
          <option value="tavily">Tavily</option>
          <option value="serpapi">SerpApi（Google）</option>
          <option value="duckduckgo">DuckDuckGo（免 Key）</option>
        </select>
        <p className="field-hint">各家 Key 独立保存，切换后恢复对应 Key。聊天中的「来源筛选」仅调整 Web 渠道，不增加模型工具；DuckDuckGo 是尽力而为的备用通道。</p>
      </div>

      <div className="field-group">
        <label htmlFor="web-search-api-key">API Key</label>
        {provider === 'duckduckgo' ? (
          <p className="field-hint">DuckDuckGo 直连无需 API Key；这里保存的其他 Provider Key 不会发送给 DuckDuckGo。</p>
        ) : (
          <div className="provider-key-row">
            <input
              id="web-search-api-key"
              type={showApiKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(event) => { setApiKey(event.target.value); setStatus('idle') }}
              placeholder={provider === 'keenable' ? '可留空，使用公共额度' : provider === 'exa' ? '粘贴 Exa API Key' : '粘贴搜索服务 API Key'}
              autoComplete="off"
            />
            <button type="button" className="ghost small" onClick={() => setShowApiKey((value) => !value)}>
              {showApiKey ? '隐藏' : '显示'}
            </button>
          </div>
        )}
      </div>

      {provider === 'keenable' ? <p className="field-hint">留空时使用官方共享公共额度；填写 Key 时使用自己的账户额度。</p> : null}
      {provider === 'serpapi' ? <p className="field-hint">免费计划每月 250 次，无需新增 VPS。</p> : null}

      <div className="field-group">
        <label htmlFor="web-search-max-results">默认结果数</label>
        <input id="web-search-max-results" type="number" min={1} max={10} value={maxResults} onChange={(event) => { setMaxResults(Number(event.target.value)); setStatus('idle') }} />
      </div>

      <div className="system-prompt-actions">
        <button type="button" className="primary" disabled={!userId || status === 'saving' || status === 'loading'} onClick={() => void handleSave()}>
          {status === 'saving' ? '保存中…' : '保存 Web Search'}
        </button>
        {status === 'saved' ? <span className="system-prompt-status">已更新</span> : null}
        {status === 'error' && error ? <span className="field-error">{error}</span> : null}
      </div>
    </div>
  )
}

export default WebSearchSettingsPanel
