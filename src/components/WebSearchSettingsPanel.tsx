import { useEffect, useMemo, useState } from 'react'
import {
  fetchWebSearchSettings,
  saveWebSearchSettings,
  webSearchSecretName,
  type WebSearchProvider,
} from '../storage/webSearchSettings'
import { invalidateMcpToolsCache } from '../lib/mcpTools'

type Props = {
  userId: string | null
}

const WebSearchSettingsPanel = ({ userId }: Props) => {
  const [enabled, setEnabled] = useState(false)
  const [provider, setProvider] = useState<WebSearchProvider>('brave')
  const [maxResults, setMaxResults] = useState(5)
  const [status, setStatus] = useState<'idle' | 'loading' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    let active = true
    setStatus('loading')
    setError(null)
    void fetchWebSearchSettings(userId)
      .then((settings) => {
        if (!active) return
        setEnabled(settings.enabled)
        setProvider(settings.provider)
        setMaxResults(settings.maxResults)
        setStatus('idle')
      })
      .catch((cause) => {
        if (!active) return
        setStatus('error')
        setError(cause instanceof Error ? cause.message : '读取 Web Search 设置失败')
      })
    return () => { active = false }
  }, [userId])

  const secretName = useMemo(() => webSearchSecretName(provider), [provider])

  const handleSave = async () => {
    if (!userId) return
    setStatus('saving')
    setError(null)
    try {
      const saved = await saveWebSearchSettings(userId, { enabled, provider, maxResults })
      setEnabled(saved.enabled)
      setProvider(saved.provider)
      setMaxResults(saved.maxResults)
      invalidateMcpToolsCache()
      setStatus('saved')
    } catch (cause) {
      setStatus('error')
      setError(cause instanceof Error ? cause.message : '保存 Web Search 设置失败')
    }
  }

  return (
    <div className="web-search-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">Web Search</h2>
        <p>搜索是独立只读工具，不参与 LLM Provider active 选择。密钥只存在 Edge Secrets，关闭后普通聊天不会加载搜索工具。</p>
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
        <p className="field-hint">Edge Secret：<code>{secretName}</code>。Endpoint 固定为官方地址，前端不能填写任意 URL 或 Secret 名。</p>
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
