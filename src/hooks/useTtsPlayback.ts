import { useCallback, useEffect, useRef, useState } from 'react'
import { buildEdgeAuthHeaders } from '../lib/edgeAuth'
import { DEFAULT_TTS_SETTINGS, fetchTtsSettings } from '../storage/ttsSettings'

const TTS_GENERATE_ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/tts-generate`
export const TTS_TEXT_LIMIT = 2000
export const estimateTtsCredits = (text: string) => text.trim().length

export type TtsPlaybackState = 'loading' | 'playing'

type CachedTtsAudio = {
  audio: HTMLAudioElement
  objectUrl: string
}

export const useTtsPlayback = () => {
  const [ttsStates, setTtsStates] = useState<Record<string, TtsPlaybackState>>({})
  const [ttsErrors, setTtsErrors] = useState<Record<string, string>>({})
  const ttsCacheRef = useRef<Map<string, CachedTtsAudio>>(new Map())
  const activeTtsRef = useRef<{ id: string; audio: HTMLAudioElement } | null>(null)
  const pendingTtsRef = useRef<{ id: string; controller: AbortController } | null>(null)

  const setTtsState = useCallback((id: string, state: TtsPlaybackState | null) => {
    setTtsStates((current) => {
      const next = { ...current }
      if (state) {
        next[id] = state
      } else {
        delete next[id]
      }
      return next
    })
  }, [])

  const resetActiveTts = useCallback((exceptId?: string) => {
    const current = activeTtsRef.current
    if (!current || current.id === exceptId) {
      return
    }

    current.audio.pause()
    current.audio.currentTime = 0
    setTtsState(current.id, null)
    activeTtsRef.current = null
  }, [setTtsState])

  const abortPendingTts = useCallback(() => {
    const pendingTts = pendingTtsRef.current
    if (!pendingTts) {
      return
    }

    pendingTts.controller.abort()
    setTtsState(pendingTts.id, null)
    pendingTtsRef.current = null
  }, [setTtsState])

  const handleTtsClick = useCallback(async (id: string, content: string) => {
    const text = content.trim()
    setTtsErrors((current) => {
      if (!current[id]) return current
      const next = { ...current }
      delete next[id]
      return next
    })
    if (!text) return
    if (text.length > TTS_TEXT_LIMIT) {
      setTtsErrors((current) => ({ ...current, [id]: `本条超过 ${TTS_TEXT_LIMIT} 字符，暂不生成语音。` }))
      return
    }
    if (ttsStates[id] === 'loading') return

    const active = activeTtsRef.current
    if (active?.id === id) {
      if (active.audio.paused) {
        try {
          await active.audio.play()
          setTtsState(id, 'playing')
        } catch (playError) {
          console.warn('TTS 播放失败', playError)
          setTtsState(id, null)
        }
      } else {
        active.audio.pause()
        setTtsState(id, null)
      }
      return
    }

    abortPendingTts()
    resetActiveTts()

    let settings
    try {
      settings = await fetchTtsSettings()
    } catch (error) {
      console.warn('读取 TTS 设置失败，使用默认声音', error)
      settings = DEFAULT_TTS_SETTINGS
    }
    const cacheKey = `${id}:${settings?.voiceId ?? 'default'}:${settings?.modelId ?? 'default'}:${text}`
    const cached = ttsCacheRef.current.get(cacheKey)
    if (cached) {
      cached.audio.currentTime = 0
      activeTtsRef.current = { id, audio: cached.audio }
      try {
        await cached.audio.play()
        setTtsState(id, 'playing')
      } catch (playError) {
        console.warn('TTS 播放失败', playError)
        activeTtsRef.current = null
        setTtsState(id, null)
      }
      return
    }

    const controller = new AbortController()
    pendingTtsRef.current = { id, controller }
    setTtsState(id, 'loading')

    try {
      const authHeaders = await buildEdgeAuthHeaders()
      if (!authHeaders) {
        throw new Error('TTS requires an active session')
      }

      const response = await fetch(TTS_GENERATE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          text,
          ...(settings ? { voice_id: settings.voiceId, model_id: settings.modelId } : {}),
        }),
        signal: controller.signal,
      })

      if (!response.ok) {
        let detail = ''
        try {
          const payload = await response.json() as { error?: unknown }
          if (typeof payload?.error === 'string') detail = payload.error
        } catch {
          // Ignore non-JSON error bodies.
        }
        throw new Error(detail || `TTS generation failed (${response.status})`)
      }

      const blob = await response.blob()
      if (controller.signal.aborted) {
        return
      }

      const objectUrl = URL.createObjectURL(blob)
      const audio = new Audio(objectUrl)
      audio.onended = () => {
        if (activeTtsRef.current?.id === id) {
          activeTtsRef.current = null
        }
        setTtsState(id, null)
      }
      audio.onerror = () => {
        if (activeTtsRef.current?.id === id) {
          activeTtsRef.current = null
        }
        setTtsState(id, null)
      }

      ttsCacheRef.current.forEach(({ audio: cachedAudio, objectUrl: cachedUrl }, cachedKey) => {
        if (cachedKey === cacheKey) return
        cachedAudio.pause()
        URL.revokeObjectURL(cachedUrl)
        ttsCacheRef.current.delete(cachedKey)
      })
      ttsCacheRef.current.set(cacheKey, { audio, objectUrl })
      activeTtsRef.current = { id, audio }
      await audio.play()
      setTtsState(id, 'playing')
    } catch (ttsError) {
      if (!controller.signal.aborted) {
        console.warn('TTS 生成失败', ttsError)
        setTtsErrors((current) => ({
          ...current,
          [id]: ttsError instanceof Error ? ttsError.message : 'TTS 生成失败',
        }))
        setTtsState(id, null)
      }
    } finally {
      if (pendingTtsRef.current?.controller === controller) {
        pendingTtsRef.current = null
      }
    }
  }, [abortPendingTts, resetActiveTts, setTtsState, ttsStates])

  useEffect(() => {
    const ttsCache = ttsCacheRef.current

    return () => {
      pendingTtsRef.current?.controller.abort()
      activeTtsRef.current?.audio.pause()
      ttsCache.forEach(({ audio, objectUrl }) => {
        audio.pause()
        URL.revokeObjectURL(objectUrl)
      })
      ttsCache.clear()
      activeTtsRef.current = null
      pendingTtsRef.current = null
    }
  }, [])

  return {
    handleTtsClick,
    ttsStates,
    ttsErrors,
    ttsTextLimit: TTS_TEXT_LIMIT,
  }
}
