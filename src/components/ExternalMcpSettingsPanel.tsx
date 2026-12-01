import { useEffect, useState } from 'react'
import {
  deleteExternalMcpServer,
  listExternalMcpServers,
  probeExternalMcpServer,
  saveExternalMcpServer,
  type ExternalMcpServer,
} from '../storage/externalMcpServers'
import { describeError } from '../utils/errorDetails'

type Props = { userId: string | null }

const externalMcpPresets = [
  { name: 'GitHub MCP', slug: 'github', endpointUrl: '', hint: '填写 GitHub MCP 的 HTTPS Streamable HTTP endpoint。' },
  { name: 'Scrapling MCP', slug: 'scrapling', endpointUrl: '', hint: 'VPS 或独立服务侧运行 Scrapling；这里只登记 HTTPS endpoint。' },
  { name: 'Bilibili MCP', slug: 'bilibili', endpointUrl: '', hint: '推荐 Gsxcheng/Bilibili-Agent-mcp 的远程 HTTP 模式；只读评论、字幕、弹幕和视频信息。' },
  { name: 'Xiaohongshu MCP', slug: 'xiaohongshu', endpointUrl: '', hint: '推荐 xpzouying/xiaohongshu-mcp；VPS 反代其 /mcp 为 HTTPS，Veyr 只暴露读取工具。' },
] as const

const emptyDraft = {
  id: null as string | null,
  name: '',
  slug: '',
  endpointUrl: '',
  enabled: false,
  credentialHeader: 'Authorization' as const,
  credentialValue: '',
  clearCredential: false,
}

const ExternalMcpSettingsPanel = ({ userId }: Props) => {
  const [servers, setServers] = useState<ExternalMcpServer[]>([])
  const [draft, setDraft] = useState(emptyDraft)
  const [status, setStatus] = useState<'idle' | 'loading' | 'saving' | 'error'>('idle')
  const [message, setMessage] = useState<string | null>(null)

  const reload = async () => {
    if (!userId) return
    setStatus('loading')
    try {
      setServers(await listExternalMcpServers())
      setStatus('idle')
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '读取 External MCP Registry 失败'))
    }
  }

  useEffect(() => {
    if (!userId) return
    void reload()
    // userId is the registry ownership boundary; reload is intentionally scoped to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  const edit = (server: ExternalMcpServer) => {
    setDraft({
      id: server.id,
      name: server.name,
      slug: server.slug,
      endpointUrl: server.endpointUrl,
      enabled: server.enabled,
      credentialHeader: 'Authorization',
      credentialValue: '',
      clearCredential: false,
    })
    setMessage('凭据不会从服务端回显；留空会保留现有凭据。')
  }

  const applyPreset = (preset: (typeof externalMcpPresets)[number]) => {
    setDraft({ ...emptyDraft, name: preset.name, slug: preset.slug, endpointUrl: preset.endpointUrl })
    setMessage(`${preset.name}：${preset.hint}`)
  }

  const save = async () => {
    setStatus('saving')
    setMessage(null)
    try {
      await saveExternalMcpServer(draft)
      setDraft(emptyDraft)
      await reload()
      setMessage('External MCP server 已保存。')
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '保存 External MCP server 失败'))
    }
  }

  const toggle = async (server: ExternalMcpServer) => {
    try {
      await saveExternalMcpServer({
        id: server.id,
        name: server.name,
        slug: server.slug,
        endpointUrl: server.endpointUrl,
        enabled: !server.enabled,
      })
      await reload()
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '更新 External MCP 状态失败'))
    }
  }

  const probe = async (server: ExternalMcpServer) => {
    setMessage(`正在测试 ${server.name}…`)
    try {
      const result = await probeExternalMcpServer(server.id)
      setMessage(result.status === 'ok'
        ? `${server.name} 连接成功，发现 ${result.tools.length} 个工具。`
        : `${server.name} 连接失败：${result.error ?? '未知错误'}`)
    } catch (error) {
      setMessage(await describeError(error, `${server.name} 连接测试失败`))
    }
  }

  const remove = async (server: ExternalMcpServer) => {
    if (!window.confirm(`删除 External MCP「${server.name}」及其凭据？`)) return
    try {
      await deleteExternalMcpServer(server.id)
      if (draft.id === server.id) setDraft(emptyDraft)
      await reload()
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '删除 External MCP server 失败'))
    }
  }

  return (
    <div className="external-mcp-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">External MCP Registry</h2>
        <p>登记公开 HTTPS Streamable HTTP MCP。服务默认关闭；启用后，聊天只先看到轻量路由，选中对应 server 后才开放真实工具。</p>
      </div>

      {servers.map((server) => (
        <div className="provider-card" key={server.id}>
          <div className="catalog-meta">
            <strong>{server.name}</strong>
            <span>{server.slug} · {server.enabled ? '已启用' : '已停用'}</span>
            <span>{server.endpointUrl}</span>
          </div>
          <div className="catalog-actions">
            <button type="button" className="ghost small" onClick={() => edit(server)}>编辑</button>
            <button type="button" className="ghost small" onClick={() => void toggle(server)}>{server.enabled ? '停用' : '启用'}</button>
            <button type="button" className="ghost small" onClick={() => void probe(server)}>测试连接</button>
            <button type="button" className="danger small" onClick={() => void remove(server)}>删除</button>
          </div>
        </div>
      ))}

      <div className="provider-edit-panel">
        <div className="field-group">
          <label>首批预设</label>
          <div className="catalog-actions">
            {externalMcpPresets.map((preset) => (
              <button type="button" className="ghost small" key={preset.slug} onClick={() => applyPreset(preset)}>{preset.name}</button>
            ))}
          </div>
          <p className="field-hint">这些都是连接预设，不会把爬虫源码塞进前端。B站/小红书建议运行在咪咪现有 VPS，再通过 HTTPS endpoint 接入；媒体写操作不会暴露给 Veyr。</p>
        </div>
        <div className="field-group">
          <label htmlFor="external-mcp-name">名称</label>
          <input id="external-mcp-name" value={draft.name} onChange={(event) => setDraft((value) => ({ ...value, name: event.target.value }))} placeholder="例如 Notes MCP" />
        </div>
        <div className="field-group">
          <label htmlFor="external-mcp-slug">Slug</label>
          <input id="external-mcp-slug" value={draft.slug} onChange={(event) => setDraft((value) => ({ ...value, slug: event.target.value.toLowerCase().replace(/[^a-z0-9_]/gu, '') }))} placeholder="notes" />
          <p className="field-hint">小写字母开头，最多 24 位；用于生成不冲突的模型工具名。</p>
        </div>
        <div className="field-group">
          <label htmlFor="external-mcp-endpoint">HTTPS Endpoint</label>
          <input id="external-mcp-endpoint" value={draft.endpointUrl} onChange={(event) => setDraft((value) => ({ ...value, endpointUrl: event.target.value }))} placeholder="https://example.com/mcp" inputMode="url" />
        </div>
        <div className="field-group">
          <label htmlFor="external-mcp-header">凭据 Header</label>
          <select id="external-mcp-header" value={draft.credentialHeader} onChange={(event) => setDraft((value) => ({ ...value, credentialHeader: event.target.value as typeof value.credentialHeader }))}>
            <option value="Authorization">Authorization</option>
            <option value="X-API-Key">X-API-Key</option>
            <option value="X-Auth-Token">X-Auth-Token</option>
          </select>
          <input type="password" value={draft.credentialValue} onChange={(event) => setDraft((value) => ({ ...value, credentialValue: event.target.value, clearCredential: false }))} placeholder={draft.id ? '留空保留现有凭据' : '可选凭据值'} autoComplete="off" />
          {draft.id ? (
            <label className="toggle-control">
              <input type="checkbox" checked={draft.clearCredential} onChange={(event) => setDraft((value) => ({ ...value, clearCredential: event.target.checked, credentialValue: '' }))} />
              <span>清除已保存凭据</span>
            </label>
          ) : null}
          <p className="field-hint">凭据只写入 private schema，经代理转发；浏览器不会读取或回显已有值。</p>
        </div>
        <label className="toggle-control">
          <input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft((value) => ({ ...value, enabled: event.target.checked }))} />
          <span>保存后启用</span>
        </label>
        <div className="system-prompt-actions">
          <button type="button" className="primary" disabled={!userId || status === 'saving' || !draft.name.trim() || !draft.slug.trim() || !draft.endpointUrl.trim()} onClick={() => void save()}>{status === 'saving' ? '保存中…' : draft.id ? '保存修改' : '添加 External MCP'}</button>
          {draft.id ? <button type="button" className="ghost" onClick={() => setDraft(emptyDraft)}>取消编辑</button> : null}
        </div>
      </div>
      {message ? <p className={status === 'error' ? 'field-error' : 'field-hint'}>{message}</p> : null}
    </div>
  )
}

export default ExternalMcpSettingsPanel
