import { useEffect, useMemo, useRef, useState } from 'react'
import {
  deletePluginPackage,
  installPluginPackage,
  listPluginPackages,
  reparsePluginPackage,
  setPluginEnabled,
  setPluginSafeMode,
  updatePluginActivation,
  type PluginPackageRecord,
} from '../storage/pluginPackages'
import type { PluginCompatibilityStatus } from '../lib/pluginHost'
import { describeError } from '../utils/errorDetails'
import {
  listPluginSecurityEvents,
  loadPluginSafeMode,
  type PluginSecurityEvent,
} from '../storage/pluginSecurityEvents'
import './PluginHostSettingsPanel.css'

type Props = {
  userId: string | null
}

const statusLabel: Record<PluginCompatibilityStatus, string> = {
  supported: '可直接运行',
  adapted: '已适配',
  'executor-required': '需要 VPS executor',
  unsupported: '当前无等价能力',
}

const statusSymbol: Record<PluginCompatibilityStatus, string> = {
  supported: '✓',
  adapted: '△',
  'executor-required': '△',
  unsupported: '×',
}

const PluginHostSettingsPanel = ({ userId }: Props) => {
  const [plugins, setPlugins] = useState<PluginPackageRecord[]>([])
  const [status, setStatus] = useState<'idle' | 'loading' | 'installing' | 'saving' | 'error'>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [safeMode, setSafeMode] = useState(false)
  const [securityEvents, setSecurityEvents] = useState<PluginSecurityEvent[]>([])
  const fileRef = useRef<HTMLInputElement | null>(null)

  const reload = async () => {
    if (!userId) return
    setStatus('loading')
    try {
      const [nextPlugins, nextSafeMode, nextSecurityEvents] = await Promise.all([
        listPluginPackages(),
        loadPluginSafeMode(userId),
        listPluginSecurityEvents(userId, 100),
      ])
      setPlugins(nextPlugins)
      setSafeMode(nextSafeMode)
      setSecurityEvents(nextSecurityEvents)
      setStatus('idle')
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '读取插件列表失败'))
    }
  }

  useEffect(() => {
    if (!userId) return
    void reload()
    // userId is the package ownership boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  const totals = useMemo(() => {
    const total = plugins.length
    const enabled = plugins.filter((plugin) => plugin.enabled).length
    const executor = plugins.filter((plugin) => plugin.runtimeConfig.executorRequired).length
    return { total, enabled, executor }
  }, [plugins])

  const install = async (file: File | null) => {
    if (!file || !userId) return
    setStatus('installing')
    setMessage(null)
    try {
      const plugin = await installPluginPackage(userId, file)
      await reload()
      setMessage(`已导入/重新解析「${plugin.displayName}」。默认保持停用，先看兼容报告再启用。`)
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '插件安装失败'))
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const toggleSafeMode = async () => {
    if (!userId) return
    setStatus('saving')
    setMessage(null)
    try {
      const next = !safeMode
      await setPluginSafeMode(userId, plugins, next)
      setSafeMode(next)
      await reload()
      setMessage(next
        ? '已进入紧急暂停：第三方 Prompt / Skill / Hook / 插件自动挂载 MCP 暂时跳过；插件包和原启用状态保持不动。'
        : '已退出紧急暂停：按各插件原来的启用状态恢复运行。')
    } catch (error) {
      const detail = await describeError(error, '切换插件安全模式失败')
      await reload().catch((reloadError) => {
        console.warn('[plugin-host] failed to refresh after safe-mode error', reloadError)
      })
      setStatus('error')
      setMessage(detail)
    }
  }

  const toggle = async (plugin: PluginPackageRecord) => {
    setStatus('saving')
    setMessage(null)
    try {
      await setPluginEnabled(plugin, !plugin.enabled)
      await reload()
      setMessage(`${plugin.displayName} 已${plugin.enabled ? '停用' : '启用'}。`)
    } catch (error) {
      const detail = await describeError(error, '插件状态更新失败')
      await reload().catch((reloadError) => {
        console.warn('[plugin-host] failed to refresh after toggle error', reloadError)
      })
      setStatus('error')
      setMessage(detail)
    }
  }

  const reparse = async (plugin: PluginPackageRecord) => {
    setStatus('saving')
    setMessage(null)
    try {
      const refreshed = await reparsePluginPackage(plugin)
      await reload()
      setMessage(`已重新解析「${refreshed.displayName}」；兼容报告和运行组件已刷新。`)
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '重新解析插件失败'))
    }
  }

  const saveActivation = async (
    plugin: PluginPackageRecord,
    mode: 'always' | 'keywords',
    keywordsText: string,
  ) => {
    setStatus('saving')
    setMessage(null)
    try {
      await updatePluginActivation(plugin, {
        mode,
        keywords: keywordsText.split(/[，,\n]/u).map((value) => value.trim()).filter(Boolean),
      })
      await reload()
      setMessage(`${plugin.displayName} 的触发方式已保存。`)
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '保存插件触发方式失败'))
    }
  }

  const remove = async (plugin: PluginPackageRecord) => {
    if (!window.confirm(`删除插件「${plugin.displayName}」？原始包、运行配置和该插件自动登记的 MCP 项会一起删除。`)) return
    setStatus('saving')
    setMessage(null)
    try {
      await deletePluginPackage(plugin)
      await reload()
      setMessage(`${plugin.displayName} 已删除。`)
    } catch (error) {
      const detail = await describeError(error, '删除插件失败')
      await reload().catch((reloadError) => {
        console.warn('[plugin-host] failed to refresh after delete error', reloadError)
      })
      setStatus('error')
      setMessage(detail)
    }
  }

  return (
    <div className="plugin-host-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">Agent Plugin Host</h2>
        <p>导入 Codex / Claude 插件包、普通提示词和 SillyTavern preset。Veyr 保存原包，再把可兼容部分拆成 Middleware、Hooks、MCP、Skills 等运行组件。</p>
      </div>

      <div className="plugin-host-summary">
        <span>已安装 {totals.total}</span>
        <span>已启用 {totals.enabled}</span>
        <span>依赖 executor {totals.executor}</span>
        <span>全局暂停 {safeMode ? '是' : '否'}</span>
      </div>

      <section className="plugin-host-safe-mode is-active">
        <div>
          <strong>组件级安全防护 · 始终开启</strong>
          <p>
            导入时会扫描包内文件，但只隔离真正命中规则并被运行配置引用的 Hook / 脚本 / MCP。
            普通 Prompt、Skill 和未命中的组件继续可用；安全日志里的“文件标记”不等于整个插件被停用。
          </p>
        </div>
      </section>

      <section className={`plugin-host-safe-mode${safeMode ? ' is-active' : ''}`}>
        <div>
          <strong>紧急暂停全部第三方插件</strong>
          <p>
            {safeMode
              ? '当前只是在全局暂停运行：所有第三方 Prompt / Skill / Hook 和插件自动挂载 MCP 暂停；插件包、启用状态和配置都还在，恢复后按原配置继续。'
              : '这是故障排查用的总暂停开关，不是日常安全防护。开启后会临时暂停所有第三方运行组件和插件自动挂载 MCP。'}
          </p>
        </div>
        <button
          type="button"
          className={safeMode ? 'primary' : 'ghost'}
          disabled={!userId || status === 'saving'}
          onClick={() => void toggleSafeMode()}
        >
          {safeMode ? '恢复原配置运行' : '紧急暂停全部第三方插件'}
        </button>
      </section>

      <div className="plugin-host-import">
        <input
          ref={fileRef}
          className="plugin-host-file-input"
          type="file"
          accept=".zip,.md,.txt,.json,.yaml,.yml,application/zip,text/markdown,text/plain,application/json"
          onChange={(event) => void install(event.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          className="primary"
          disabled={!userId || status === 'installing'}
          onClick={() => fileRef.current?.click()}
        >
          {status === 'installing' ? '正在解析并保存…' : '导入插件包'}
        </button>
        <p className="field-hint">ZIP 可直接从手机导入，不要求先解压。同一个 ZIP 再导入会重新解析并刷新兼容结果，不重复保存原包；解析阶段不调用模型。</p>
      </div>

      {plugins.length === 0 && status !== 'loading' ? (
        <p className="field-hint">还没有插件包。Legacy 的 .md/.txt 工作流继续保留，Plugin Host 不会替换它。</p>
      ) : null}

      <div className="plugin-host-list">
        {plugins.map((plugin) => (
          <PluginCard
            key={`${plugin.id}:${plugin.updatedAt}`}
            plugin={plugin}
            busy={status === 'saving'}
            onToggle={() => void toggle(plugin)}
            onReparse={() => void reparse(plugin)}
            onSaveActivation={(mode, keywords) => void saveActivation(plugin, mode, keywords)}
            onRemove={() => void remove(plugin)}
          />
        ))}
      </div>

      <details className="plugin-host-security-log">
        <summary>安全日志 · 最近 {securityEvents.length} 条</summary>
        <p className="field-hint">
          这里记录导入扫描、组件隔离、出站域名、紧急暂停和运行时拦截。普通 Base64 编解码不会单独记风险；包内测试/CI 文件的标记不等于整包停用。
        </p>
        {securityEvents.length === 0 ? (
          <p className="field-hint">目前没有插件安全事件。</p>
        ) : (
          <div className="plugin-host-security-log__rows">
            {securityEvents.map((event) => (
              <article className={`plugin-host-security-log__row severity-${event.severity}`} key={event.id}>
                <div>
                  <strong>{event.pluginName || 'Plugin Host'} · {event.ruleId}</strong>
                  <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString('zh-CN', { hour12: false })}</time>
                </div>
                <p>{event.detail}</p>
                {event.domain ? <code>域名：{event.domain}</code> : null}
                {event.sourcePath ? <code>{event.sourcePath}</code> : null}
              </article>
            ))}
          </div>
        )}
      </details>

      {message ? <p className={status === 'error' ? 'field-error' : 'field-hint'}>{message}</p> : null}
    </div>
  )
}

const PluginCard = ({
  plugin,
  busy,
  onToggle,
  onReparse,
  onSaveActivation,
  onRemove,
}: {
  plugin: PluginPackageRecord
  busy: boolean
  onToggle: () => void
  onReparse: () => void
  onSaveActivation: (mode: 'always' | 'keywords', keywords: string) => void
  onRemove: () => void
}) => {
  const [mode, setMode] = useState<'always' | 'keywords'>(plugin.runtimeConfig.activation?.mode ?? 'always')
  const [keywords, setKeywords] = useState((plugin.runtimeConfig.activation?.keywords ?? []).join('，'))
  const unavailableRuntimeCount =
    (plugin.runtimeConfig.hooks?.filter((item) => item.status === 'unsupported').length ?? 0)
    + (plugin.runtimeConfig.mcpServers?.filter((item) => item.status === 'unsupported').length ?? 0)

  return (
    <details className="plugin-host-card" open={plugin.enabled}>
      <summary>
        <span className="plugin-host-card__title">
          <strong>{plugin.displayName}</strong>
          <small>
            {plugin.sourceFormat}
            {plugin.version ? ` · v${plugin.version}` : ''}
            {' · '}{plugin.enabled ? '已启用' : '已停用'}
          </small>
        </span>
        <span className="plugin-host-card__hash">{plugin.packageHash.slice(0, 10)}</span>
      </summary>

      <div className="plugin-host-card__body">
        <div className="plugin-host-actions">
          <button type="button" className={plugin.enabled ? 'ghost' : 'primary'} disabled={busy} onClick={onToggle}>
            {plugin.enabled ? '停用' : '启用'}
          </button>
          <button type="button" className="ghost" disabled={busy} onClick={onReparse}>重新解析</button>
          <button type="button" className="ghost danger" disabled={busy} onClick={onRemove}>删除</button>
        </div>
        <p className="field-hint">
          插件本体：{plugin.enabled ? '已启用' : '已停用'}；当前不可运行的 Hook / MCP：{unavailableRuntimeCount}。
          安全扫描只隔离具体运行组件。解析规则更新后可点“重新解析”；插件文件修好后重新导入修正版会重新扫描并恢复可运行组件。
        </p>

        <div className="plugin-host-activation">
          <label>
            触发方式
            <select value={mode} onChange={(event) => setMode(event.target.value as 'always' | 'keywords')}>
              <option value="always">启用时每轮生效</option>
              <option value="keywords">命中关键词时生效</option>
            </select>
          </label>
          {mode === 'keywords' ? (
            <label>
              关键词
              <input value={keywords} onChange={(event) => setKeywords(event.target.value)} placeholder="逗号分隔；未命中时 0 插件远程调用" />
            </label>
          ) : null}
          <button type="button" className="ghost small" disabled={busy || (mode === 'keywords' && !keywords.trim())} onClick={() => onSaveActivation(mode, keywords)}>
            保存触发方式
          </button>
        </div>

        <div className="plugin-host-component-summary">
          <span>Skill × {plugin.runtimeConfig.skills?.length ?? 0}</span>
          <span>MCP × {plugin.runtimeConfig.mcpServers?.length ?? 0}</span>
          <span>Hook × {plugin.runtimeConfig.hooks?.length ?? 0}</span>
          <span>
            Prompt × {
              (plugin.runtimeConfig.middleware?.orderedMessages?.length ?? 0)
              + (plugin.runtimeConfig.middleware?.systemMessages?.length ?? 0)
              + (plugin.runtimeConfig.middleware?.developerMessages?.length ?? 0)
            }
          </span>
          <span>{plugin.runtimeConfig.executorRequired ? '含脚本组件' : '纯前端/运行时组件'}</span>
          <span>常驻提示≈ {plugin.runtimeConfig.estimates?.estimatedMiddlewareTokens ?? 0} tok</span>
          <span>Lazy Skill≈ {plugin.runtimeConfig.estimates?.estimatedLazySkillTokens ?? 0} tok</span>
          <span>包内文本≈ {plugin.runtimeConfig.estimates?.estimatedTextTokens ?? 0} tok</span>
          <span>
            安全扫描：文件标记 {plugin.runtimeConfig.security?.findings?.filter((item) => item.severity === 'blocked').length ?? 0}
            {' · '}提醒 {plugin.runtimeConfig.security?.findings?.filter((item) => item.severity === 'warning').length ?? 0}
          </span>
        </div>

        <div className="plugin-host-compatibility">
          {(plugin.compatibility.items ?? []).map((item) => (
            <div className={`plugin-host-compatibility__item status-${item.status}`} key={item.id}>
              <strong>{statusSymbol[item.status]} {item.label}</strong>
              <span>{statusLabel[item.status]}</span>
              <p>{item.detail}</p>
              {item.sourcePath ? <code>{item.sourcePath}</code> : null}
            </div>
          ))}
        </div>
      </div>
    </details>
  )
}

export default PluginHostSettingsPanel
