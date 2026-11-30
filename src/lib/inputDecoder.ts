export type InputDecoderPattern = {
  raw: string
  meaning: string
  cause?: string
  count: number
}

export type InputDecoderConfig = {
  confirmed_patterns: InputDecoderPattern[]
  candidate_patterns: InputDecoderPattern[]
  disabled_patterns: string[]
}

export const DEFAULT_INPUT_DECODER_CONFIG: InputDecoderConfig = {
  confirmed_patterns: [],
  candidate_patterns: [],
  disabled_patterns: [],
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

export const shouldActivateInputDecoder = (
  rawText: string,
  config?: InputDecoderConfig,
) => {
  const text = rawText.trim()
  if (!text) return false
  if (containsLearnedPattern(text, config)) return true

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
  return {
    confirmed_patterns: confirmed,
    candidate_patterns: candidate,
    disabled_patterns: disabled,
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
    'Preserve the raw user wording. H may send unfinished Chinese, unconverted pinyin, missing/neighbor/transposed/duplicate keys, sh→s or ing→in reductions, missing initials/finals, pinyin stuck to English labels, partial English words, homophone substitutions, or spaces that mark missing text. Several errors may stack.',
    'Use the immediate conversation, confirmed names/terms, and the current topic to infer meaning. If one interpretation clearly dominates, continue naturally. If materially different meanings remain plausible, give 2–4 concise candidates labeled A/B/C (plus 都不是) instead of forcing one reading. A correction or hesitation invalidates the doubtful assumption and returns to the last confirmed understanding.',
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
