import { useEffect, useState } from 'react'
import {
  fetchWeReadSettings,
  saveWeReadSettings,
  testWeReadConnection,
} from '../storage/weReadSettings'
import { describeError } from '../utils/errorDetails'

type Props = { userId: string | null }

const WeReadSettingsPanel = ({ userId }: Props) => {
  const [enabled, setEnabled] = useState(false)
  const [keyConfigured, setKeyConfigured] = useState(false)
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [status, setStatus] = useState<'idle' | 'loading' | 'saving' | 'testing' | 'error'>('idle')
  const [message, setMessage] = useState<string | null>(null)

  const reload = async () => {
    if (!userId) return
    setStatus('loading')
    try {
      const settings = await fetchWeReadSettings()
      setEnabled(settings.enabled)
      setKeyConfigured(settings.keyConfigured)
      setStatus('idle')
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '读取微信读书设置失败'))
    }
  }

  useEffect(() => {
    if (!userId) return
    void reload()
    // userId is the settings ownership boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  const save = async () => {
    setStatus('saving')
    setMessage(null)
    try {
      const result = await saveWeReadSettings({
        enabled,
        apiKey,
        clearKey,
      })
      setEnabled(result.enabled)
      setKeyConfigured(result.keyConfigured)
      setApiKey('')
      setClearKey(false)
      setStatus('idle')
      setMessage(result.keyConfigured
        ? `微信读书已保存，${result.enabled ? '聊天工具已启用。' : '当前保持停用。'}`
        : '微信读书凭据已清除。')
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '保存微信读书设置失败'))
    }
  }

  const test = async () => {
    setStatus('testing')
    setMessage('正在测试微信读书官方 Agent Gateway…')
    try {
      const result = await testWeReadConnection()
      setStatus('idle')
      setMessage(result.ok === true ? '微信读书连接成功。' : '微信读书返回了未确认的测试结果。')
    } catch (error) {
      setStatus('error')
      setMessage(await describeError(error, '微信读书连接测试失败'))
    }
  }

  return (
    <div className="weread-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">微信读书</h2>
        <p>只读接入官方 Agent Gateway：搜索、书架、个人笔记/划线/想法、阅读进度与阅读统计。API Key 仅保存在服务端，前端不会回显。</p>
      </div>

      <div className="provider-edit-panel">
        <div className="field-group">
          <label htmlFor="weread-api-key">API Key</label>
          <input
            id="weread-api-key"
            type="password"
            value={apiKey}
            onChange={(event) => {
              setApiKey(event.target.value)
              setClearKey(false)
            }}
            placeholder={keyConfigured ? '已保存 wrk-…；留空保留现有 Key' : 'wrk-…'}
            autoComplete="off"
          />
          <p className="field-hint">领取地址：weread.qq.com/r/weread-skills</p>
          {keyConfigured ? (
            <label className="toggle-control">
              <input
                type="checkbox"
                checked={clearKey}
                onChange={(event) => {
                  setClearKey(event.target.checked)
                  if (event.target.checked) {
                    setApiKey('')
                    setEnabled(false)
                  }
                }}
              />
              <span>清除已保存 API Key</span>
            </label>
          ) : null}
        </div>

        <label className="toggle-control">
          <input
            type="checkbox"
            checked={enabled}
            disabled={clearKey}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          <span>在聊天中启用微信读书工具</span>
        </label>

        <div className="system-prompt-actions">
          <button
            type="button"
            className="primary"
            disabled={!userId || status === 'saving' || (!keyConfigured && !apiKey.trim())}
            onClick={() => void save()}
          >
            {status === 'saving' ? '保存中…' : '保存'}
          </button>
          <button
            type="button"
            className="ghost"
            disabled={!userId || !keyConfigured || status === 'testing'}
            onClick={() => void test()}
          >
            {status === 'testing' ? '测试中…' : '测试连接'}
          </button>
        </div>
      </div>

      {message ? <p className={status === 'error' ? 'field-error' : 'field-hint'}>{message}</p> : null}
    </div>
  )
}

export default WeReadSettingsPanel
