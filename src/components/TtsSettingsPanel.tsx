import { useEffect, useState } from 'react'
import {
  DEFAULT_TTS_SETTINGS,
  fetchTtsSettings,
  saveTtsSettings,
  type TtsModelId,
  type TtsVoicePreset,
} from '../storage/ttsSettings'
import { describeError } from '../utils/errorDetails'

const TtsSettingsPanel = ({ userId }: { userId: string | null }) => {
  const [voiceId, setVoiceId] = useState(DEFAULT_TTS_SETTINGS.voiceId)
  const [voiceName, setVoiceName] = useState(DEFAULT_TTS_SETTINGS.voiceName)
  const [savedVoices, setSavedVoices] = useState<TtsVoicePreset[]>(DEFAULT_TTS_SETTINGS.savedVoices)
  const [modelId, setModelId] = useState<TtsModelId>(DEFAULT_TTS_SETTINGS.modelId)
  const [status, setStatus] = useState<'idle' | 'loading' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    let active = true
    const loadingTimer = window.setTimeout(() => {
      if (active) setStatus('loading')
    }, 0)
    void fetchTtsSettings(userId).then((settings) => {
      if (!active) return
      setVoiceId(settings.voiceId)
      setVoiceName(settings.voiceName)
      setSavedVoices(settings.savedVoices)
      setModelId(settings.modelId)
      setStatus('idle')
    }).catch(async (cause) => {
      if (!active) return
      setStatus('error')
      setError(await describeError(cause, '读取 TTS 设置失败'))
    })
    return () => {
      active = false
      window.clearTimeout(loadingTimer)
    }
  }, [userId])

  const selectSavedVoice = (id: string) => {
    const selected = savedVoices.find((voice) => voice.id === id)
    if (!selected) return
    setVoiceId(selected.id)
    setVoiceName(selected.name)
    setStatus('idle')
  }

  const keepCurrentVoice = () => {
    const id = voiceId.trim()
    const name = voiceName.trim()
    if (!/^[A-Za-z0-9_-]{10,80}$/.test(id) || !name) return
    setSavedVoices((current) => {
      const next = current.filter((voice) => voice.id !== id)
      return [...next, { id, name }].slice(-32)
    })
    setStatus('idle')
  }

  const removeCurrentVoice = () => {
    if (voiceId === DEFAULT_TTS_SETTINGS.voiceId) return
    const next = savedVoices.filter((voice) => voice.id !== voiceId)
    const fallback = next[0] ?? DEFAULT_TTS_SETTINGS.savedVoices[0]
    setSavedVoices(next.length > 0 ? next : DEFAULT_TTS_SETTINGS.savedVoices)
    setVoiceId(fallback.id)
    setVoiceName(fallback.name)
    setStatus('idle')
  }

  const save = async () => {
    if (!userId) return
    setStatus('saving')
    setError(null)
    try {
      const saved = await saveTtsSettings(userId, { voiceId, voiceName, modelId, savedVoices })
      setVoiceId(saved.voiceId)
      setVoiceName(saved.voiceName)
      setSavedVoices(saved.savedVoices)
      setStatus('saved')
    } catch (cause) {
      setStatus('error')
      setError(await describeError(cause, '保存 TTS 设置失败'))
    }
  }

  return (
    <div className="tts-settings-panel">
      <div className="section-title nested-prompt-title">
        <h2 className="ui-title">Veyr TTS</h2>
        <p>默认保持手动朗读。API key 只配置在服务端；这里保存声音 ID、显示名与模型选择。</p>
      </div>
      <div className="field-group">
        <label htmlFor="tts-saved-voice">已保存声音</label>
        <select id="tts-saved-voice" value={savedVoices.some((voice) => voice.id === voiceId) ? voiceId : ''} onChange={(event) => selectSavedVoice(event.target.value)}>
          {!savedVoices.some((voice) => voice.id === voiceId) ? <option value="">当前输入尚未保存</option> : null}
          {savedVoices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name} · {voice.id}</option>)}
        </select>
      </div>
      <div className="field-group">
        <label htmlFor="tts-voice-name">声音显示名</label>
        <input id="tts-voice-name" value={voiceName} onChange={(event) => { setVoiceName(event.target.value); setStatus('idle') }} />
      </div>
      <div className="field-group">
        <label htmlFor="tts-voice-id">ElevenLabs Voice ID</label>
        <input id="tts-voice-id" value={voiceId} onChange={(event) => { setVoiceId(event.target.value); setStatus('idle') }} autoComplete="off" />
        <p className="field-hint">默认预设：Vellum Hush · mxxVX9LuDFex3uRhDTkw</p>
      </div>
      <div className="system-prompt-actions">
        <button type="button" className="ghost" disabled={!voiceId.trim() || !voiceName.trim()} onClick={keepCurrentVoice}>保存到声音列表</button>
        <button type="button" className="ghost" disabled={voiceId === DEFAULT_TTS_SETTINGS.voiceId || !savedVoices.some((voice) => voice.id === voiceId)} onClick={removeCurrentVoice}>从列表移除</button>
      </div>
      <div className="field-group">
        <label htmlFor="tts-model-id">TTS 模型</label>
        <select id="tts-model-id" value={modelId} onChange={(event) => { setModelId(event.target.value as TtsModelId); setStatus('idle') }}>
          <option value="eleven_flash_v2_5">Flash v2.5（低延迟 / 省额度试跑）</option>
          <option value="eleven_turbo_v2_5">Turbo v2.5（平衡）</option>
          <option value="eleven_multilingual_v2">Multilingual v2（高质量）</option>
        </select>
      </div>
      <div className="system-prompt-actions">
        <button type="button" className="primary" disabled={!userId || status === 'loading' || status === 'saving' || !voiceId.trim() || !voiceName.trim()} onClick={() => void save()}>{status === 'saving' ? '保存中…' : '保存 TTS 设置'}</button>
        {status === 'saved' ? <span className="system-prompt-status">已更新</span> : null}
        {status === 'error' && error ? <span className="field-error">{error}</span> : null}
      </div>
    </div>
  )
}

export default TtsSettingsPanel
