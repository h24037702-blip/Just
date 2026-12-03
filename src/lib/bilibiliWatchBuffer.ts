export type BilibiliSubtitleCue = {
  second: number
  timestamp: string
  text: string
}

export type BilibiliWatchBatch = {
  fromSecond: number
  toSecond: number
  nextSecond: number
  text: string
  cueCount: number
  charCount: number
  done: boolean
}

export const BILI_WATCH_MIN_WINDOW_SECONDS = 15
export const BILI_WATCH_MAX_WINDOW_SECONDS = 45
export const BILI_WATCH_TARGET_CHARS = 1200
export const BILI_WATCH_MAX_CHARS = 1800

const timestampToSeconds = (raw: string) => {
  const parts = raw.split(':').map((part) => Number(part))
  if (parts.some((value) => !Number.isFinite(value))) return null
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return null
}

export const formatWatchSecond = (second: number) => {
  const safe = Math.max(0, Math.floor(second))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const seconds = safe % 60
  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export const parseWatchSecond = (raw: string) => {
  const text = raw.trim()
  if (!text) return null
  if (/^\d+(?:\.\d+)?$/u.test(text)) return Math.max(0, Number(text))
  const normalized = text.replace(/[：]/gu, ':')
  if (!/^\d{1,3}:\d{1,2}(?::\d{1,2})?$/u.test(normalized)) return null
  return timestampToSeconds(normalized)
}

export const parseBilibiliSubtitleTranscript = (raw: string): BilibiliSubtitleCue[] => {
  const cues: BilibiliSubtitleCue[] = []
  for (const line of raw.split(/\r?\n/u)) {
    const match = line.match(/^\s*\[((?:\d{1,3}:)?\d{1,2}:\d{1,2}(?:\.\d+)?)\]\s*(.+?)\s*$/u)
    if (!match) continue
    const second = timestampToSeconds(match[1])
    const text = match[2].trim()
    if (second === null || !text) continue
    cues.push({ second, timestamp: match[1], text })
  }
  return cues.sort((left, right) => left.second - right.second)
}

export const parseBilibiliDanmakuTranscript = (raw: string): BilibiliSubtitleCue[] => {
  try {
    const parsed = JSON.parse(raw) as { lines?: unknown }
    if (Array.isArray(parsed.lines)) {
      return parseBilibiliSubtitleTranscript(
        parsed.lines.filter((line): line is string => typeof line === 'string').join('\n'),
      )
    }
  } catch {
    // Some compatible MCPs may return plain timestamped lines instead of JSON.
  }
  return parseBilibiliSubtitleTranscript(raw)
}

export const buildBilibiliWatchBatch = (
  cues: BilibiliSubtitleCue[],
  cursorSecond: number,
): BilibiliWatchBatch => {
  const fromSecond = Math.max(0, cursorSecond)
  const minEnd = fromSecond + BILI_WATCH_MIN_WINDOW_SECONDS
  const maxEnd = fromSecond + BILI_WATCH_MAX_WINDOW_SECONDS
  const selected: BilibiliSubtitleCue[] = []
  let charCount = 0

  for (const cue of cues) {
    if (cue.second < fromSecond) continue
    if (cue.second > maxEnd) break
    const lineChars = cue.text.length + cue.timestamp.length + 3
    const reachedMinWindow = cue.second >= minEnd
    if (selected.length > 0 && reachedMinWindow && charCount >= BILI_WATCH_TARGET_CHARS) break
    if (selected.length > 0 && reachedMinWindow && charCount + lineChars > BILI_WATCH_MAX_CHARS) break
    selected.push(cue)
    charCount += lineChars
  }

  const lastCue = selected.at(-1)
  const nextCue = cues.find((cue) => cue.second > (lastCue?.second ?? maxEnd))
  const naturalEnd = lastCue ? Math.max(minEnd, lastCue.second + 1) : maxEnd
  const toSecond = Math.min(maxEnd, naturalEnd)
  const nextSecond = Math.max(fromSecond + 1, toSecond)
  const done = !nextCue && !cues.some((cue) => cue.second >= nextSecond)

  return {
    fromSecond,
    toSecond,
    nextSecond,
    text: selected.map((cue) => `[${cue.timestamp}] ${cue.text}`).join('\n'),
    cueCount: selected.length,
    charCount,
    done,
  }
}
