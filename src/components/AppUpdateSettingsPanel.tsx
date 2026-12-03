import { useState } from 'react'
import { requestAppUpdateCheck } from '../lib/dataSaver'

const AppUpdateSettingsPanel = () => {
  const [checking, setChecking] = useState(false)

  return (
    <div className="accordion-content app-update-settings-panel">
      <div className="section-title">
        <span className="section-icon" aria-hidden="true">↻</span>
        <h2 className="ui-title">应用更新</h2>
        <p>检查并切换到最新部署的 Veyr 前端版本。</p>
      </div>
      <div className="catalog-actions">
        <button
          type="button"
          className="ghost"
          disabled={checking}
          onClick={() => {
            setChecking(true)
            void requestAppUpdateCheck().finally(() => setChecking(false))
          }}
        >
          {checking ? '正在检查…' : '立即检查 Veyr 更新'}
        </button>
      </div>
      <p className="field-hint">检查完成后页面会自动刷新；聊天、资料库与账号设置不会因检查更新而被删除。</p>
    </div>
  )
}

export default AppUpdateSettingsPanel
