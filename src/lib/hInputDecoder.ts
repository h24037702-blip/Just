export type HInputDecoderPattern = {
  raw: string
  meaning: string
  cause?: string
  count: number
}

export type HInputDecoderConfig = {
  confirmedPatterns: HInputDecoderPattern[]
  candidatePatterns: HInputDecoderPattern[]
  disabledPatterns: string[]
}

export const EMPTY_H_INPUT_DECODER_CONFIG: HInputDecoderConfig = {
  confirmedPatterns: [],
  candidatePatterns: [],
  disabledPatterns: [],
}

const HAN_PATTERN = /[\u3400-\u9fff]/u
const ASCII_RUN_PATTERN = /[a-z]{2,}/giu
const SHORT_FRAGMENT_PATTERN = /(?:^|\s)[a-z]{1,3}\s+[a-z]{1,3}(?:\s|$)/iu
const PINYIN_SIGNAL_PATTERN =
  /(?:wo|ni|ta|shi|zhi|chi|bu|mei|yao|zen|zhe|na|de|le|ma|mi|xiang|dong|kan|shuo|wen|gei|hui|keyi|ke|yi|zai|you|hen|hao|xian|dao|shen|me|wei|guo|lai|qu|zuo|zhidao|budong)/iu

export const shouldActivateHInputDecoder = (rawText: string) => {
  const text = rawText.trim()
  if (!text) return false

  const asciiRuns = text.match(ASCII_RUN_PATTERN) ?? []
  if (HAN_PATTERN.test(text) && asciiRuns.length > 0) return true
  if (SHORT_FRAGMENT_PATTERN.test(text)) return true

  const asciiOnly = /^[a-z\s'’-]+$/iu.test(text)
  if (asciiOnly && PINYIN_SIGNAL_PATTERN.test(text)) return true

  const longRun = asciiRuns.some((run) => run.length >= 7)
  return longRun && PINYIN_SIGNAL_PATTERN.test(text)
}

const renderConfirmedPatterns = (config: HInputDecoderConfig) => {
  const disabled = new Set(config.disabledPatterns.map((value) => value.trim()).filter(Boolean))
  const rows = config.confirmedPatterns
    .filter((pattern) => pattern.raw.trim() && pattern.meaning.trim() && !disabled.has(pattern.raw.trim()))
    .slice(0, 12)
  if (rows.length === 0) return ''
  return [
    'CONFIRMED USER-SPECIFIC PATTERNS:',
    ...rows.map((pattern) => `- ${pattern.raw.trim()} => ${pattern.meaning.trim()}`),
  ].join('\n')
}

export const buildHInputDecoderPrompt = (
  rawText: string,
  config: HInputDecoderConfig = EMPTY_H_INPUT_DECODER_CONFIG,
) => {
  if (!shouldActivateHInputDecoder(rawText)) return ''

  const confirmedPatterns = renderConfirmedPatterns(config)
  return [
    '[H INPUT DECODER]',
    'Interpret the raw user message before answering it. Keep the raw text authoritative; do not silently rewrite the user message.',
    'Use nearby conversation context, established names, and confirmed wording patterns. Likely damage can include unconverted Pinyin, sh→s, ing→in, missing initials or endings, adjacent/missing/extra/transposed/duplicated keys, English fragments, keyboard-language switches, meaningful spaces, homophones, and stacked errors.',
    'If one interpretation clearly dominates, answer that meaning naturally without making the decoding itself the topic.',
    'If two or more meanings remain genuinely plausible, give 2–4 short choices labeled A/B/C/D and ask only which meaning was intended; include “都不是”.',
    'A user correction invalidates the mistaken interpretation. Return to the last confirmed understanding and continue without defending the earlier guess.',
    confirmedPatterns,
    '[/H INPUT DECODER]',
  ].filter(Boolean).join('\n')
}
