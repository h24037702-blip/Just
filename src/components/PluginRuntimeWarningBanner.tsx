import { useEffect, useRef, useState } from 'react'
import { VEYR_PLUGIN_RUNTIME_WARNING_EVENT } from '../lib/pluginRuntimeWarnings'
import './PluginRuntimeWarningBanner.css'

type WarningEventDetail = { warnings?: unknown }

const PluginRuntimeWarningBanner = () => {
  const [warnings, setWarnings] = useState<string[]>([])
  const recentRef = useRef(new Map<string, number>())

  useEffect(() => {
    const onWarning = (event: Event) => {
      const detail = (event as CustomEvent<WarningEventDetail>).detail
      const now = Date.now()
      const incoming = Array.isArray(detail?.warnings)
        ? detail.warnings.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : []
      const fresh = incoming.filter((item) => {
        const key = item.trim()
        const previous = recentRef.current.get(key) ?? 0
        recentRef.current.set(key, now)
        return now - previous > 10_000
      })
      if (fresh.length === 0) return
      setWarnings((current) => [...current, ...fresh].slice(-4))
    }
    window.addEventListener(VEYR_PLUGIN_RUNTIME_WARNING_EVENT, onWarning)
    return () => window.removeEventListener(VEYR_PLUGIN_RUNTIME_WARNING_EVENT, onWarning)
  }, [])

  if (warnings.length === 0) return null

  return (
    <aside className="plugin-runtime-warning" role="status" aria-live="polite">
      <div>
        <strong>插件需要处理</strong>
        {warnings.map((warning, index) => <p key={warning + ':' + index}>{warning}</p>)}
      </div>
      <button type="button" onClick={() => setWarnings([])} aria-label="关闭插件提示">×</button>
    </aside>
  )
}

export default PluginRuntimeWarningBanner
