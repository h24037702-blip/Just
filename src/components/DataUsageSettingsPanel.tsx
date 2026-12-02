import { useEffect, useState } from 'react'
import {
  DATA_SAVER_CHANGE_EVENT,
  getDataSaverEnabled,
  setDataSaverEnabled,
} from '../lib/dataSaver'

const DataUsageSettingsPanel = () => {
  const [enabled, setEnabled] = useState(() => getDataSaverEnabled())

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
        开启后，已下载的 JS / CSS / 字体 / 同源图片不会在每次打开 Veyr 时重复联网校验；页面入口仍检查新版本。
        图片库继续优先显示 512px WebP 缩略图，点开时才读取原图。
      </p>
    </div>
  )
}

export default DataUsageSettingsPanel
