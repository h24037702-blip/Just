import { useState } from 'react'
import { createLlmProvider, isValidProviderBaseUrl, type LlmProvider } from '../storage/llmProviders'
import { describeError } from '../utils/errorDetails'

type Props = {
  userId: string | null
  roleLabel: string
  onCreated: (provider: LlmProvider) => void
}

const RoleProviderQuickAdd = ({ userId, roleLabel, onCreated }: Props) => {
  const [open, setOpen] = useState(false)
  const [displayName, setDisplayName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [status, setStatus] = useState<'idle'|'saving'|'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    if (!userId) return
    if (!displayName.trim() || !baseUrl.trim() || !apiKey.trim()) {
      setStatus('error'); setError('请填写服务名称、API 地址和 API Key。'); return
    }
    if (!isValidProviderBaseUrl(baseUrl)) {
      setStatus('error'); setError('API 地址必须是公开可访问的 HTTPS 地址。'); return
    }
    setStatus('saving'); setError(null)
    try {
      const derived = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'provider'
      const provider = await createLlmProvider(userId, {
        name: `${derived}_${Date.now().toString(36)}`,
        displayName: displayName.trim(),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
      })
      onCreated(provider)
      setDisplayName(''); setBaseUrl(''); setApiKey(''); setOpen(false); setStatus('idle')
    } catch (cause) {
      setStatus('error')
      setError(await describeError(cause, `保存 ${roleLabel} Provider 失败`))
    }
  }

  return (
    <div className="role-provider-quick-add">
      <button type="button" className="ghost small" onClick={() => setOpen((v) => !v)}>
        {open ? '收起独立 Provider' : `+ 为${roleLabel}新建独立 Provider`}
      </button>
      {open ? (
        <div className="field-group provider-simple-form">
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={`${roleLabel}服务名称，例如 Vision 中转`} />
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="API 地址，例如 https://example.com/v1" />
          <label>API Key</label>
          <div className="provider-key-row">
            <input type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="粘贴 API Key" autoComplete="off" />
            <button type="button" className="ghost small" onClick={() => setShowKey((v) => !v)}>{showKey ? '隐藏' : '显示'}</button>
          </div>
          <p className="field-hint">这里只保存 Provider。模型列表能读就读；读不到也可以手填模型 ID。未知中转默认原样透传模型 ID；API 根地址自动兼容 Chat Completions / Responses，完整端点可强制协议。</p>
          <button type="button" className="primary" disabled={status === 'saving'} onClick={() => void save()}>
            {status === 'saving' ? '保存中…' : `保存${roleLabel} Provider`}
          </button>
          {status === 'error' && error ? <span className="field-error">{error}</span> : null}
        </div>
      ) : null}
    </div>
  )
}

export default RoleProviderQuickAdd
