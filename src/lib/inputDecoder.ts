export type InputDecoderPattern = {
  raw: string
  meaning: string
  cause?: string
  count: number
}

export type InputDecoderMarker = {
  marker: string
  meaning: string
}

export type InputDecoderConfig = {
  confirmed_patterns: InputDecoderPattern[]
  candidate_patterns: InputDecoderPattern[]
  disabled_patterns: string[]
  markers: InputDecoderMarker[]
}

export const DEFAULT_INPUT_DECODER_CONFIG: InputDecoderConfig = {
  confirmed_patterns: [],
  candidate_patterns: [],
  disabled_patterns: [],
  markers: [],
}


const HAN_PATTERN = /[\u3400-\u9fff]/u
const ASCII_RUN_PATTERN = /[a-z]{2,}/giu
const SHORT_FRAGMENT_PATTERN = /(?:^|\s)[a-z]{1,3}\s+[a-z]{1,3}(?:\s|$)/iu
const PINYIN_SIGNAL_PATTERN =
  /(?:mimi|zhidao|budong|buzhi|zenme|shenme|keyi|xiang|dong|shuo|zhao|xian|fandai|fan|dai|wan|gai|zhi|shi|chi|bu|yao|kan|gei|hui|zai|you|guo|lai|qu|zuo|wen|wo|ni|ta|le|ma)/giu

const countPinyinSignals = (text: string) => text.match(PINYIN_SIGNAL_PATTERN)?.length ?? 0

const containsLearnedPattern = (text: string, config?: InputDecoderConfig) => {
  if (!config) return false
  const haystack = text.toLocaleLowerCase()
  const disabled = new Set(config.disabled_patterns.map((item) => item.toLocaleLowerCase()))
  return [...config.confirmed_patterns, ...config.candidate_patterns].some((item) => {
    const raw = item.raw.trim().toLocaleLowerCase()
    return raw.length > 0 && !disabled.has(raw) && haystack.includes(raw)
  })
}

const containsDefinedMarker = (text: string, config?: InputDecoderConfig) =>
  Boolean(config?.markers.some((item) => item.marker && text.includes(item.marker)))

export const shouldActivateInputDecoder = (
  rawText: string,
  config?: InputDecoderConfig,
) => {
  const text = rawText.trim()
  if (!text) return false
  if (containsLearnedPattern(text, config) || containsDefinedMarker(text, config)) return true

  const asciiRuns = text.match(ASCII_RUN_PATTERN) ?? []
  const signalCount = countPinyinSignals(text)
  if (SHORT_FRAGMENT_PATTERN.test(text) && signalCount > 0) return true
  const asciiOnly = /^[a-z\s'’-]+$/iu.test(text)
  if (asciiOnly && signalCount > 0) return true

  if (HAN_PATTERN.test(text)) {
    // Normal project terms such as GitHub / API / MCP / Veyr must not inject the
    // decoder by themselves. Mixed text needs repeated pinyin evidence, or one
    // strong signal inside a long lower-case run that looks like unconverted input.
    if (signalCount >= 2) return true
    return asciiRuns.some((run) =>
      run.length >= 7
      && run === run.toLocaleLowerCase()
      && countPinyinSignals(run) > 0
    )
  }

  return false
}

const cleanText = (value: unknown, maxLength: number) =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : ''

const normalizeMarker = (value: unknown): InputDecoderMarker | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const marker = cleanText(row.marker, 24)
  const meaning = cleanText(row.meaning, 240)
  if (!marker || !meaning) return null
  return { marker, meaning }
}

const normalizePattern = (value: unknown): InputDecoderPattern | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const raw = cleanText(row.raw, 120)
  const meaning = cleanText(row.meaning, 240)
  if (!raw || !meaning) return null
  const cause = cleanText(row.cause, 160)
  const count = typeof row.count === 'number' && Number.isFinite(row.count)
    ? Math.max(1, Math.min(999, Math.floor(row.count)))
    : 1
  return { raw, meaning, ...(cause ? { cause } : {}), count }
}

export const normalizeInputDecoderConfig = (value: unknown): InputDecoderConfig => {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  const confirmed = Array.isArray(row.confirmed_patterns)
    ? row.confirmed_patterns.map(normalizePattern).filter((item): item is InputDecoderPattern => Boolean(item)).slice(0, 64)
    : []
  const candidate = Array.isArray(row.candidate_patterns)
    ? row.candidate_patterns.map(normalizePattern).filter((item): item is InputDecoderPattern => Boolean(item)).slice(0, 64)
    : []
  const disabled = Array.isArray(row.disabled_patterns)
    ? [...new Set(row.disabled_patterns.map((item) => cleanText(item, 120)).filter(Boolean))].slice(0, 64)
    : []
  const markers = Array.isArray(row.markers)
    ? row.markers.map(normalizeMarker).filter((item): item is InputDecoderMarker => Boolean(item)).slice(0, 32)
    : []
  return {
    confirmed_patterns: confirmed,
    candidate_patterns: candidate,
    disabled_patterns: disabled,
    markers,
  }
}

export const buildInputDecoderPrompt = (
  config: InputDecoderConfig,
  rawText?: string,
): string => {
  if (typeof rawText === 'string' && !shouldActivateInputDecoder(rawText, config)) return ''
  const confirmed = config.confirmed_patterns.slice(0, 12)
  const candidates = config.candidate_patterns.slice(0, 8)
  const disabled = new Set(config.disabled_patterns)
  const markers = config.markers.slice(0, 16)

  const learned: string[] = []
  for (const item of confirmed) {
    if (disabled.has(item.raw)) continue
    learned.push(`- confirmed: "${item.raw}" → "${item.meaning}"${item.cause ? ` (${item.cause})` : ''}`)
  }
  for (const item of candidates) {
    if (disabled.has(item.raw)) continue
    learned.push(`- candidate: "${item.raw}" → "${item.meaning}"${item.cause ? ` (${item.cause})` : ''}`)
  }

  return [
    '[H INPUT DECODER]',
    'Use affirmative-first reasoning prose: state the interpretation that currently fits, then add uncertainty or alternatives when they materially matter.',
    'Preserve the raw user wording. Decode meaning before repairing characters. H may send unfinished Chinese, unconverted pinyin, wrong IME selections, missing/neighbor/transposed/duplicate keys, sh→s or ing→in reductions, missing initials/finals, truncated syllables, pinyin stuck to English labels, partial English words, homophone or near-homophone substitutions, spaces that mark missing text, word-recall fragments, skipped rare characters, or several of these at once.',
    'Inference order is fixed: (1) current topic/task, (2) sentence syntax and local semantics, (3) recent confirmed context including names, subjects, relationships, terminology and the last confirmed interpretation, (4) H-specific confirmed input patterns, (5) mechanical keyboard / IME / pinyin reconstruction, (6) general language patterns, (7) raw word frequency. Higher-priority confirmed context governs whenever evidence conflicts.',
    'Trust learned patterns by evidence level: confirmed > probable > candidate > one-off. Repeated confirmed mappings may guide decoding strongly. A new one-off pattern stays a hypothesis until repetition or H confirmation. Contradicting examples and H corrections lower the old mapping confidence and open a fresh candidate branch.',
    'When an interpretation fails, revisit the decoding assumption first. A correction, hesitation, “不对”, or rejection establishes the current boundary while preserving everything H already confirmed; return to the last confirmed understanding, try a different mechanism, and widen candidate differences if needed.',
    'Confidence handling: high confidence → respond naturally from the reconstructed meaning; medium confidence → give 2–4 materially different concise candidates labeled A/B/C/D plus 都不是; low confidence → compare Chinese/pinyin/English or multiple stacked-error reconstructions and state the uncertainty briefly. Keep the original wording available as evidence throughout.',
    'A familiar summons, nickname, affectionate cue, or a short address such as “维尔” counts as direct relational speech when the surrounding relationship and topic are clear. Respond directly in the established tone and continue the live topic.',
    ...(markers.length
      ? [
          'User-defined inline markers:',
          ...markers.map((item) => `- ${item.marker} → ${item.meaning}`),
          'Defined markers use the user-provided meanings. Other emoji retain their ordinary textual meaning. Each occurrence of a defined marker is a separate location, even when the same marker appears multiple times. Preserve the marker while responding so the user can locate the relevant place.',
        ]
      : []),
    ...(learned.length ? ['Learned mappings for this user:', ...learned] : []),
    '[/H INPUT DECODER]',
  ].join('\n')
}

export const addInputDecoderCandidate = (
  config: InputDecoderConfig,
  input: { raw: string; meaning: string; cause?: string },
): InputDecoderConfig => {
  const raw = cleanText(input.raw, 120)
  const meaning = cleanText(input.meaning, 240)
  if (!raw || !meaning) return config
  const cause = cleanText(input.cause, 160)
  const existing = config.candidate_patterns.find((item) => item.raw === raw && item.meaning === meaning)
  const next = existing
    ? config.candidate_patterns.map((item) =>
        item === existing ? { ...item, count: Math.min(999, item.count + 1), ...(cause ? { cause } : {}) } : item)
    : [{ raw, meaning, ...(cause ? { cause } : {}), count: 1 }, ...config.candidate_patterns]
  return { ...config, candidate_patterns: next.slice(0, 64) }
}

export const confirmInputDecoderCandidate = (
  config: InputDecoderConfig,
  raw: string,
  meaning: string,
): InputDecoderConfig => {
  const normalizedRaw = cleanText(raw, 120)
  const normalizedMeaning = cleanText(meaning, 240)
  const match = config.candidate_patterns.find((item) => item.raw === normalizedRaw && item.meaning === normalizedMeaning)
  if (!match) return config
  const previous = config.confirmed_patterns.find((item) => item.raw === normalizedRaw && item.meaning === normalizedMeaning)
  const confirmed = previous
    ? config.confirmed_patterns.map((item) => item === previous
        ? { ...item, count: Math.min(999, item.count + match.count), cause: match.cause ?? item.cause }
        : item)
    : [{ ...match }, ...config.confirmed_patterns]
  return {
    ...config,
    confirmed_patterns: confirmed.slice(0, 64),
    candidate_patterns: config.candidate_patterns.filter((item) => item !== match),
    disabled_patterns: config.disabled_patterns.filter((item) => item !== normalizedRaw),
  }
}

export const disableInputDecoderPattern = (
  config: InputDecoderConfig,
  raw: string,
): InputDecoderConfig => {
  const normalizedRaw = cleanText(raw, 120)
  if (!normalizedRaw) return config
  return {
    ...config,
    disabled_patterns: [...new Set([normalizedRaw, ...config.disabled_patterns])].slice(0, 64),
  }
}
