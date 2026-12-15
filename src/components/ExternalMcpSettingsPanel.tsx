import { useEffect, useState } from 'react'
import {
  deleteExternalMcpServer,
  listExternalMcpServers,
  probeExternalMcpServer,
  saveExternalMcpServer,
  type ExternalMcpServer,
} from '../storage/externalMcpServers'
import { invalidateMcpToolsCache } from '../lib/mcpTools'
import {
  armXhsAutoRead,
  disarmXhsAutoRead,
  getXhsAutoReadStatus,
} from '../lib/xhsRiskGuard'
import { describeError } from '../utils/errorDetails'

type Props = { userId: string | null }

const externalMcpPresets = [
  {
    name: 'Bright Data MCP',
    slug: 'brightdata',
    endpointUrl: 'https://mcp.brightdata.com/mcp?tools=search_engine,search_engine_batch,web_fetch,scrape_batch,scraping_browser_navigate,scraping_browser_snapshot,scraping_browser_get_text,scraping_browser_get_html,scraping_browser_scroll,scraping_browser_screenshot',
    hint: '官方 hosted MCP。这里只保存不含 token 的公开 endpoint；API Token 请填下面的私密凭据框。默认只开放搜索、抓取和只读浏览器动作，避免一次载入全部 31 个工具。',
  },
  { name: 'Veyr Source Gateway', slug: 'veyr_gateway', endpointUrl: '', hint: 'Railway / Serv00 / Render / VPS 上的 Veyr Source Gateway；填写当前公开 HTTPS 域名后的 /mcp。' },
  { name: 'GitHub MCP', slug: 'github', endpointUrl: 'https://api.githubcopilot.com/mcp/', hint: 'GitHub 官方 Remote MCP。凭据 Header 用 Authorization，值填 Bearer + 空格 + GitHub fine-grained PAT。建议只授权 Veyr/Just 这个仓库，并开启 Contents 读写；需要建 PR 时再加 Pull requests 读写。凭据只保存在服务端私密区，不回显给前端或模型。' },
  { name: 'Scrapling MCP', slug: 'scrapling', endpointUrl: '', hint: 'VPS 或独立服务侧运行 Scrapling；这里只登记 HTTPS endpoint。' },
  { name: 'Bilibili MCP', slug: 'bilibili', endpointUrl: '', hint: 'VPS 脚本完成后填 https://<现有VPS域名>/bili/mcp；凭据 Header 选 Authorization，值填 Bearer + 空格 + VPS 本机 token。token 不放 URL。只读评论、字幕、弹幕和视频信息。' },
  { name: 'Fantasy Grounds MCP', slug: 'fantasygrounds', endpointUrl: 'https://just.h24037702.workers.dev/api/fgu-relay/mcp', hint: 'Windows 本机可用官方 Fantasy Grounds MCP Bridge，或免 Forge 登录的开源 Kraken Agent Bridge；本机 MCP 通过现有 Cloudflare Worker 的固定 Relay 主动出站，不再依赖 reverse SSH、VPS 公网 SSH 或额外域名。凭据继续使用本机 fantasygrounds-local-token.txt 的 X-API-Key。' },
  { name: 'Xiaohongshu 本机浏览器（优先）', slug: 'xiaohongshu_local', endpointUrl: '', hint: '电脑桥与 reverse SSH 在线后，VPS 脚本准备 /xhs-local/*；Endpoint 填 https://<现有VPS域名>/xhs-local/mcp，凭据 Header 用 Authorization，值填 Bearer + 空格 + 电脑 ~/.veyr/xhs-local-token.txt 的 token。在线时优先于 VPS 版。' },
  { name: 'Xiaohongshu VPS（备用）', slug: 'xiaohongshu', endpointUrl: '', hint: '备用路线。只有本机浏览器离线时才暴露；仍经过 30 分钟临时授权、限频和风控熔断。' },
] as const

type ExternalMcpCredentialHeader = 'Authorization' | 'X-API-Key' | 'X-Auth-Token'

const defaultCredentialHeaderForSlug = (slug: string): ExternalMcpCredentialHeader => {
  if (slug === 'brightdata') return 'X-Auth-Token'
  if (slug === 'fantasygrounds') return 'X-API-Key'
  return 'Authorization'
}

const emptyDraft = {
  id: null as string | null,
  name: '',
  slug: '',
  endpointUrl: '',
  enabled: false,
  credentialHeader: 'Authorization' as ExternalMcpCredentialHeader,
  credentialValue: '',
  clearCredential: false,
}

const ExternalMcpSettingsPanel = ({ userId }: Props) => {
  const [servers, setServers] = useState<ExternalMcpServer[]>([])
  const [draft, setDraft] = useState(emptyDraft)
  const [status, setStatus] = useState<'idle' | 'loading' | 'saving' | 'error'>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [xhsStatus, setXhsStatus] = useState(() => getXhsAutoReadStatus())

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

  useEffect(() => {
    let timer: number | null = null

    const clearTimer = () => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
    }

    const refresh = () => setXhsStatus(getXhsAutoReadStatus())

    const scheduleTransition = () => {
      clearTimer()
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      const nextTransition = [xhsStatus.armedUntil, xhsStatus.blockedUntil]
        .filter((value) => value > now)
        .sort((left, right) => left - right)[0]
      if (nextTransition) {
        timer = window.setTimeout(refresh, Math.max(250, nextTransition - now + 100))
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh()
      else clearTimer()
    }

    scheduleTransition()
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      clearTimer()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [xhsStatus.armedUntil, xhsStatus.blockedUntil])

  const unlockXhsTemporarily = () => {
    const result = armXhsAutoRead()
    invalidateMcpToolsCache()
    setXhsStatus(getXhsAutoReadStatus())
    setMessage(result.message ?? null)
  }

  const lockXhsNow = () => {
    disarmXhsAutoRead()
    invalidateMcpToolsCache()
    setXhsStatus(getXhsAutoReadStatus())
    setMessage('小红书自动读取已重新锁定；聊天不会看到小红书工具。')
  }

  const edit = (server: ExternalMcpServer) => {
    setDraft({
      id: server.id,
      name: server.name,
      slug: server.slug,
      endpointUrl: server.endpointUrl,
      enabled: server.enabled,
      credentialHeader: defaultCredentialHeaderForSlug(server.slug),
      credentialValue: '',
      clearCredential: false,
    })
    setMessage('凭据不会从服务端回显；留空会保留现有凭据。')
  }

  const applyPreset = (preset: (typeof externalMcpPresets)[number]) => {
    setDraft({
      ...emptyDraft,
      name: preset.name,
      slug: preset.slug,
      endpointUrl: preset.endpointUrl,
      credentialHeader: defaultCredentialHeaderForSlug(preset.slug),
    })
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
        ? `${server.name} 连接成功，发现 ${result.tools.length} 个工具；该 server 的失败计数已清零。`
        : result.status === 'offline_degraded'
          ? `${server.name} 手动重试仍失败，已进入 3 分钟静默熔断：${result.error ?? '未知错误'}`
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

      <div className="provider-card">
        <div className="catalog-meta">
          <strong>小红书账号保护</strong>
          <span>{xhsStatus.armed ? '临时开放中' : '默认锁定'}</span>
          <span>
            {xhsStatus.blockedUntil > Date.now()
              ? '检测到风险信号，当前处于强制冻结期。'
              : xhsStatus.armed
                ? '只开放 30 分钟，之后自动重新锁定；期间仍受低频、每小时上限和风控熔断保护。'
                : '即使以后误启用了 Xiaohongshu MCP，聊天也看不到其工具，直到你手动临时授权。'}
          </span>
        </div>
        <div className="catalog-actions">
          {xhsStatus.armed ? (
            <button type="button" className="ghost small" onClick={lockXhsNow}>现在锁定</button>
          ) : (
            <button
              type="button"
              className="ghost small"
              disabled={xhsStatus.blockedUntil > Date.now()}
              onClick={unlockXhsTemporarily}
            >
              临时允许 30 分钟
            </button>
          )}
        </div>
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
            <button type="button" className="ghost small" onClick={() => void probe(server)}>测试连接 / 手动重试</button>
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
          <p className="field-hint">这些只是连接预设。小红书优先走咪咪电脑上的可见 Chrome/Edge；VPS 版只作备用。两条路线都只向 Veyr 暴露允许的读取工具，媒体写操作不会暴露。</p>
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
          <label htmlFor="external-mcp-header">{draft.slug === 'brightdata' ? 'Bright Data API Token' : '凭据 Header'}</label>
          {draft.slug === 'brightdata' ? (
            <input type="hidden" id="external-mcp-header" value="X-Auth-Token" />
          ) : (
            <select id="external-mcp-header" value={draft.credentialHeader} onChange={(event) => setDraft((value) => ({ ...value, credentialHeader: event.target.value as typeof value.credentialHeader }))}>
              <option value="Authorization">Authorization</option>
              <option value="X-API-Key">X-API-Key</option>
              <option value="X-Auth-Token">X-Auth-Token</option>
            </select>
          )}
          <input
            type="password"
            value={draft.credentialValue}
            onChange={(event) => setDraft((value) => ({ ...value, credentialValue: event.target.value, clearCredential: false }))}
            placeholder={draft.id ? '留空保留现有凭据' : draft.slug === 'brightdata' ? 'Bright Data API Token' : draft.slug === 'bilibili' ? 'Bearer <Bilibili token>' : '可选凭据值'}
            autoComplete="off"
          />
          {draft.id ? (
            <label className="toggle-control">
              <input type="checkbox" checked={draft.clearCredential} onChange={(event) => setDraft((value) => ({ ...value, clearCredential: event.target.checked, credentialValue: '' }))} />
              <span>清除已保存凭据</span>
            </label>
          ) : null}
          <p className="field-hint">{draft.slug === 'brightdata'
            ? 'Bright Data 官方 hosted MCP 要求 token 查询参数。Veyr 会把 Token 只存进 private schema，并由 Edge 代理临时注入；不要把 ?token=... 写进 Endpoint。'
            : draft.slug === 'bilibili'
              ? 'Bilibili 使用固定 /bili/mcp Endpoint；Authorization 填 Bearer + 空格 + VPS token。凭据只进 private schema，不写进 URL。'
              : '凭据只写入 private schema，经代理转发；浏览器不会读取或回显已有值。'}</p>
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
