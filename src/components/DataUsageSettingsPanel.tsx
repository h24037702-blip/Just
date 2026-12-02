import { useEffect, useState } from 'react'
import {
  DATA_SAVER_CHANGE_EVENT,
  getDataSaverEnabled,
  requestAppUpdateCheck,
  setDataSaverEnabled,
} from '../lib/dataSaver'

const DataUsageSettingsPanel = () => {
  const [enabled, setEnabled] = useState(() => getDataSaverEnabled())
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    const handleChange = (event: Event) => {
      const detail = (event as CustomEvent<{ enabled?: unknown }>).detail
      if (typeof detail?.enabled === 'boolean') setEnabled(detail.enabled)
    }
    window.addEventListener(DATA_SAVER_CHANGE_EVENT, handleChange)
    return () => window.removeEventListener(DATA_SAVER_CHANGE_EVENT, handleChange)
  }, [])

  return (
    <div className="data-usage-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">低流量模式</h2>
        <p>减少移动数据重复下载；聊天、MCP、搜索和其他实时接口仍按需联网。</p>
      </div>
      <label className="toggle-control">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            const next = event.target.checked
            setEnabled(next)
            setDataSaverEnabled(next)
          }}
        />
        <span>{enabled ? '已开启：静态资源优先使用本地缓存' : '已关闭：脚本与样式优先检查新版本'}</span>
      </label>
      <p className="field-hint">
        开启后，已下载的 JS / CSS / 字体 / 同源图片优先使用本地缓存；App 页面入口最多每天联网校验一次新版本。
        图片库继续优先显示 512px WebP 缩略图，点开时才读取原图。
      </p>
      <div className="catalog-actions">
        <button
          type="button"
          className="ghost small"
          disabled={checking}
          onClick={() => {
            setChecking(true)
            void requestAppUpdateCheck().finally(() => setChecking(false))
          }}
        >
          {checking ? '正在检查…' : '立即检查 Veyr 更新'}
        </button>
      </div>
      <p className="field-hint">手动检查只在你主动点按钮时触发，不会改动聊天、MCP、搜索等实时请求。</p>
    </div>
  )
}

export default DataUsageSettingsPanel
