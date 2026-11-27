import { useEffect, useState } from 'react'
import {
  fetchWebSearchSettings,
  saveWebSearchSettings,
  type WebSearchProvider,
} from '../storage/webSearchSettings'
import { invalidateMcpToolsCache } from '../lib/mcpTools'
import { describeError } from '../utils/errorDetails'

type Props = {
  userId: string | null
}

const WebSearchSettingsPanel = ({ userId }: Props) => {
  const [enabled, setEnabled] = useState(false)
  const [provider, setProvider] = useState<WebSearchProvider>('brave')
  const [maxResults, setMaxResults] = useState(5)
  const [apiKey, setApiKey] = useState('')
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


  const handleSave = async () => {
    if (!userId) return
    setStatus('saving')
    setError(null)
    try {
      const saved = await saveWebSearchSettings(userId, { enabled, provider, maxResults, apiKey })
      setEnabled(saved.enabled)
      setProvider(saved.provider)
      setMaxResults(saved.maxResults)
      setApiKey(saved.apiKey)
      invalidateMcpToolsCache()
      setStatus('saved')
    } catch (cause) {
      setStatus('error')
      setError(await describeError(cause, '保存 Web Search 设置失败'))
    }
  }

  return (
    <div className="web-search-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">Web Search</h2>
        <p>搜索是独立只读工具。Key 直接在这里查看和修改；关闭后普通聊天不会加载搜索工具。</p>
      </div>

      <div className="field-group">
        <label className="toggle-control">
          <input type="checkbox" checked={enabled} onChange={(event) => { setEnabled(event.target.checked); setStatus('idle') }} />
          <span>{enabled ? 'Web Search 已开启' : 'Web Search 已关闭'}</span>
        </label>
      </div>

      <div className="field-group">
        <label htmlFor="web-search-provider">Search Provider</label>
        <select id="web-search-provider" value={provider} onChange={(event) => { setProvider(event.target.value as WebSearchProvider); setStatus('idle') }}>
          <option value="brave">Brave Search</option>
          <option value="tavily">Tavily</option>
        </select>
        <p className="field-hint">Endpoint 使用对应服务的官方地址。</p>
      </div>

      <div className="field-group">
        <label htmlFor="web-search-api-key">API Key</label>
        <div className="provider-key-row">
          <input
            id="web-search-api-key"
            type={showApiKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(event) => { setApiKey(event.target.value); setStatus('idle') }}
            placeholder="粘贴搜索服务 API Key"
            autoComplete="off"
          />
          <button type="button" className="ghost small" onClick={() => setShowApiKey((value) => !value)}>
            {showApiKey ? '隐藏' : '显示'}
          </button>
        </div>
      </div>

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
