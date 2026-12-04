export type AdultPlayRegexScript = {
  id: string
  name: string
  findRegex: string
  replaceString: string
  trimStrings: string[]
  placement: number[]
  disabled: boolean
  markdownOnly: boolean
  promptOnly: boolean
  runOnEdit: boolean
  substituteRegex: number
  minDepth: number | null
  maxDepth: number | null
}

export type AdultPlayRegexImportResult = {
  scripts: AdultPlayRegexScript[]
  warnings: string[]
}

type RegexTarget = 'user' | 'assistant'
type RegexSurface = 'prompt' | 'display'

export type AdultPlayRegexApplyOptions = {
  depth?: number
  isEdit?: boolean
}

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

const normalizeNumberOrNull = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

const collectCandidateRows = (value: unknown): unknown[] => {
  if (Array.isArray(value)) {
    const patchValues = value
      .map((item) => asObject(item))
      .filter((item): item is Record<string, unknown> => Boolean(item))
      .filter((item) => item.op === 'add' && asObject(item.value)?.findRegex)
      .map((item) => item.value)
    if (patchValues.length > 0) return patchValues
    return value
  }
  const object = asObject(value)
  if (!object) return []
  if (typeof object.findRegex === 'string') return [object]
  for (const key of ['regex_scripts', 'regexScripts', 'scripts']) {
    const nested = object[key]
    if (Array.isArray(nested)) return nested
    const nestedObject = asObject(nested)
    if (nestedObject) return Object.entries(nestedObject).map(([name, row]) => {
      const obj = asObject(row)
      return obj ? { ...obj, scriptName: typeof obj.scriptName === 'string' ? obj.scriptName : name } : row
    })
  }
  return []
}

const normalizeScript = (value: unknown, index: number): AdultPlayRegexScript | null => {
  const row = asObject(value)
  if (!row || typeof row.findRegex !== 'string' || !row.findRegex.trim()) return null
  const replaceFile = typeof row.replace_file === 'string' && row.replace_file.trim()
    ? row.replace_file.trim()
    : ''
  const replaceString = typeof row.replaceString === 'string'
    ? row.replaceString
    : typeof row.replace_string === 'string'
      ? row.replace_string
      : ''
  if (replaceFile && !('replaceString' in row) && !('replace_string' in row)) return null

  const rawPlacement = Array.isArray(row.placement) ? row.placement : []
  const placement = rawPlacement
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item) && item >= 0 && item <= 6)
  const name = [
    row.scriptName,
    row.name,
    row.label,
    row.id,
  ].find((item): item is string => typeof item === 'string' && item.trim().length > 0)?.trim() ?? `Regex ${index + 1}`

  return {
    id: typeof row.id === 'string' && row.id.trim() ? row.id.trim() : `adult-regex-${index + 1}-${name}`,
    name,
    findRegex: row.findRegex.trim(),
    replaceString,
    trimStrings: Array.isArray(row.trimStrings)
      ? row.trimStrings.filter((item): item is string => typeof item === 'string')
      : [],
    placement,
    disabled: row.disabled === true,
    markdownOnly: row.markdownOnly === true,
    promptOnly: row.promptOnly === true,
    runOnEdit: row.runOnEdit === true,
    substituteRegex: typeof row.substituteRegex === 'number' ? row.substituteRegex : 0,
    minDepth: normalizeNumberOrNull(row.minDepth),
    maxDepth: normalizeNumberOrNull(row.maxDepth),
  }
}

export const normalizeAdultPlayRegexScripts = (value: unknown): AdultPlayRegexScript[] =>
  collectCandidateRows(value)
    .map(normalizeScript)
    .filter((item): item is AdultPlayRegexScript => Boolean(item))

export const parseAdultPlayRegexImport = (raw: string): AdultPlayRegexImportResult => {
  const parsed = JSON.parse(raw) as unknown
  const candidates = collectCandidateRows(parsed)
  const scripts: AdultPlayRegexScript[] = []
  const warnings: string[] = []
  candidates.forEach((candidate, index) => {
    const row = asObject(candidate)
    const replaceFile = row && typeof row.replace_file === 'string' ? row.replace_file.trim() : ''
    const normalized = normalizeScript(candidate, index)
    if (!normalized) {
      warnings.push(replaceFile
        ? `第 ${index + 1} 条使用 replace_file，成人游戏不读取酒馆外部 HTML 文件，已跳过。`
        : `第 ${index + 1} 条缺少可用 findRegex，已跳过。`)
      return
    }
    scripts.push(normalized)
  })
  return { scripts, warnings }
}

const splitRegexLiteral = (source: string) => {
  if (!source.startsWith('/')) return { pattern: source, flags: '' }
  for (let index = source.length - 1; index > 0; index -= 1) {
    if (source[index] !== '/') continue
    let slashEscapes = 0
    for (let cursor = index - 1; cursor >= 0 && source[cursor] === '\\'; cursor -= 1) slashEscapes += 1
    if (slashEscapes % 2 === 1) continue
    const flags = source.slice(index + 1)
    if (!/^[dgimsuvy]*$/u.test(flags)) return { pattern: source, flags: '' }
    return { pattern: source.slice(1, index), flags }
  }
  return { pattern: source, flags: '' }
}

const compileRegex = (source: string) => {
  if (source.length > 4000) return null
  const { pattern, flags } = splitRegexLiteral(source)
  try {
    return new RegExp(pattern, flags)
  } catch {
    return null
  }
}

const shouldApply = (
  script: AdultPlayRegexScript,
  target: RegexTarget,
  surface: RegexSurface,
  options: AdultPlayRegexApplyOptions,
) => {
  if (script.disabled) return false
  const placement = target === 'user' ? 1 : 2
  if (!script.placement.includes(placement)) return false

  if (typeof options.depth === 'number' && Number.isFinite(options.depth)) {
    if (script.minDepth !== null && script.minDepth >= -1 && options.depth < script.minDepth) return false
    if (script.maxDepth !== null && script.maxDepth >= 0 && options.depth > script.maxDepth) return false
  }

  if (options.isEdit && !script.runOnEdit) return false
  if (script.promptOnly && !script.markdownOnly) return surface === 'prompt'
  if (script.markdownOnly && !script.promptOnly) return surface === 'display'
  return true
}

const expandReplacement = (
  template: string,
  match: string,
  captures: Array<string | undefined>,
  groups?: Record<string, string>,
) => {
  let next = template.replace(/\{\{match\}\}/giu, match).replace(/\$&/gu, match)
  next = next.replace(/\$(\d{1,2})/gu, (_full, digits: string) => captures[Number(digits) - 1] ?? '')
  next = next.replace(/\$<([^>]+)>/gu, (_full, name: string) => groups?.[name] ?? '')
  return next
}

const applyOne = (text: string, script: AdultPlayRegexScript) => {
  const regex = compileRegex(script.findRegex)
  if (!regex) return text
  return text.replace(regex, (...args: unknown[]) => {
    const match = String(args[0] ?? '')
    const maybeGroups = args[args.length - 1]
    const hasGroups = Boolean(maybeGroups && typeof maybeGroups === 'object')
    const captureEnd = hasGroups ? args.length - 3 : args.length - 2
    const captures = args.slice(1, Math.max(1, captureEnd)).map((item) => typeof item === 'string' ? item : undefined)
    const trimmedMatch = script.trimStrings.reduce(
      (current, trim) => trim ? current.split(trim).join('') : current,
      match,
    )
    return expandReplacement(
      script.replaceString,
      trimmedMatch,
      captures,
      hasGroups ? maybeGroups as Record<string, string> : undefined,
    )
  })
}

export const applyAdultPlayRegexScripts = (
  text: string,
  scripts: AdultPlayRegexScript[],
  target: RegexTarget,
  surface: RegexSurface,
  options: AdultPlayRegexApplyOptions = {},
) => scripts.reduce(
  (current, script) => shouldApply(script, target, surface, options) ? applyOne(current, script) : current,
  text,
)

export const mergeAdultPlayRegexScripts = (
  current: AdultPlayRegexScript[],
  incoming: AdultPlayRegexScript[],
) => {
  const merged = new Map(current.map((script) => [script.id, script]))
  for (const script of incoming) merged.set(script.id, script)
  return [...merged.values()]
}
