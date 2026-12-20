import { isPrivateOrLocalPluginHost, scanPluginSecurity, type PluginSecurityReport } from './pluginSecurity.ts'

export const PLUGIN_PARSER_REVISION = 5

export type PluginCompatibilityStatus =
  | 'supported'
  | 'adapted'
  | 'executor-required'
  | 'unsupported'

export type PluginCompatibilityItem = {
  id: string
  label: string
  sourcePath: string | null
  status: PluginCompatibilityStatus
  detail: string
}

export type PluginSkill = {
  id: string
  runtimeName: string
  name: string
  description: string
  sourcePath: string
  content: string
}

export type PluginMcpServer = {
  id: string
  name: string
  sourcePath: string
  transport: 'streamable_http' | 'stdio' | 'unknown'
  endpointUrl: string | null
  command: string | null
  args: string[]
  envNames: string[]
  status: PluginCompatibilityStatus
}

export type PluginHook = {
  id: string
  event: PluginHookEvent
  sourceEvent: string
  sourcePath: string
  kind: 'script' | 'native' | 'unknown'
  scriptPath: string | null
  command: string | null
  matcher: string | null
  timeoutMs: number
  status: PluginCompatibilityStatus
}

export type PluginHookEvent =
  | 'SessionStart'
  | 'UserPromptSubmit'
  | 'PreModelRequest'
  | 'PostModelRequest'
  | 'PreToolUse'
  | 'PostToolUse'
  | 'Stop'
  | 'SessionEnd'

export type PluginPackageEstimates = {
  textChars: number
  estimatedTextTokens: number
  middlewarePromptChars: number
  estimatedMiddlewareTokens: number
  lazySkillChars: number
  estimatedLazySkillTokens: number
}

export type PluginFileKind =
  | 'manifest'
  | 'skill'
  | 'hook'
  | 'mcp'
  | 'agent'
  | 'command'
  | 'reference'
  | 'asset'
  | 'script'
  | 'text'
  | 'other'

export type PluginMiddlewareConfig = {
  modelPattern: string | null
  providerId: string | null
  model: string | null
  systemMessages: Array<{ sourcePath: string; content: string }>
  developerMessages: Array<{ sourcePath: string; content: string }>
  orderedMessages: Array<{
    sourcePath: string
    role: 'system' | 'developer' | 'user'
    content: string
  }>
  assistantPrefill: string | null
  responseExtractorHint: string | null
  extraBody: Record<string, unknown>
  headers: Record<string, string>
  toolAllowlist: string[]
}

export type PluginRuntimeConfig = {
  version: 1
  parserRevision: number
  activation: {
    mode: 'always' | 'keywords'
    keywords: string[]
  }
  middleware: PluginMiddlewareConfig
  hooks: PluginHook[]
  mcpServers: PluginMcpServer[]
  skills: Array<Omit<PluginSkill, 'content'>>
  entryPaths: string[]
  estimates: PluginPackageEstimates
  executorRequired: boolean
  security: PluginSecurityReport
}

export type PluginPackageIR = {
  version: 1
  packageHash: string
  sourceFormat: 'codex' | 'claude' | 'mixed' | 'skill' | 'hooks' | 'mcp' | 'legacy' | 'unknown'
  name: string
  displayName: string
  packageVersion: string
  manifest: Record<string, unknown>
  manifestPath: string | null
  files: Array<{
    path: string
    size: number
    kind: PluginFileKind
    textChars: number
    estimatedTokens: number
  }>
  estimates: PluginPackageEstimates
  skills: PluginSkill[]
  runtimeConfig: PluginRuntimeConfig
  compatibility: {
    version: 1
    items: PluginCompatibilityItem[]
    counts: Record<PluginCompatibilityStatus, number>
  }
  security: PluginSecurityReport
}

const textDecoder = new TextDecoder()
const MAX_PACKAGE_BYTES = 32 * 1024 * 1024
const MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
const MAX_ENTRY_BYTES = 12 * 1024 * 1024
const MAX_ENTRIES = 512

const toOwnedArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

const readU16 = (view: DataView, offset: number) => view.getUint16(offset, true)
const readU32 = (view: DataView, offset: number) => view.getUint32(offset, true)

const normalizeEntryPath = (raw: string) => {
  const path = raw.replace(/\\/gu, '/').replace(/^\.\//u, '')
  if (!path || path.startsWith('/') || path.includes('\0')) throw new Error('插件包包含无效路径')
  const parts = path.split('/')
  if (parts.some((part) => part === '..')) throw new Error(`插件包包含越界路径：${raw}`)
  return parts.filter((part) => part && part !== '.').join('/')
}

const inflateRaw = async (bytes: Uint8Array) => {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器缺少 ZIP 解压能力；请使用新版 Chrome/Edge。')
  }
  const stream = new Blob([toOwnedArrayBuffer(bytes)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const unzip = async (bytes: Uint8Array): Promise<Map<string, Uint8Array>> => {
  if (bytes.byteLength > MAX_PACKAGE_BYTES) throw new Error('插件 ZIP 超过 32MB 上限')
  if (bytes.byteLength < 22) throw new Error('ZIP 文件不完整')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  const min = Math.max(0, bytes.byteLength - 65_557)
  for (let offset = bytes.byteLength - 22; offset >= min; offset -= 1) {
    if (readU32(view, offset) === 0x06054b50) {
      eocd = offset
      break
    }
  }
  if (eocd < 0) throw new Error('找不到 ZIP 目录')
  const totalEntries = readU16(view, eocd + 10)
  const centralOffset = readU32(view, eocd + 16)
  if (totalEntries > MAX_ENTRIES) throw new Error(`插件文件数超过 ${MAX_ENTRIES}`)
  const result = new Map<string, Uint8Array>()
  let cursor = centralOffset
  let totalInflated = 0
  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > bytes.byteLength || readU32(view, cursor) !== 0x02014b50) {
      throw new Error('ZIP 中央目录损坏')
    }
    const flags = readU16(view, cursor + 8)
    const method = readU16(view, cursor + 10)
    const compressedSize = readU32(view, cursor + 20)
    const uncompressedSize = readU32(view, cursor + 24)
    const nameLength = readU16(view, cursor + 28)
    const extraLength = readU16(view, cursor + 30)
    const commentLength = readU16(view, cursor + 32)
    const localOffset = readU32(view, cursor + 42)
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLength)
    const name = normalizeEntryPath(textDecoder.decode(nameBytes))
    cursor += 46 + nameLength + extraLength + commentLength
    if (!name || name.endsWith('/')) continue
    if ((flags & 0x1) !== 0) throw new Error(`不支持加密 ZIP：${name}`)
    if (compressedSize > MAX_ENTRY_BYTES || uncompressedSize > MAX_ENTRY_BYTES) {
      throw new Error(`插件文件过大：${name}`)
    }
    if (localOffset + 30 > bytes.byteLength || readU32(view, localOffset) !== 0x04034b50) {
      throw new Error(`ZIP 本地目录损坏：${name}`)
    }
    const localNameLength = readU16(view, localOffset + 26)
    const localExtraLength = readU16(view, localOffset + 28)
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength
    const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize)
    let content: Uint8Array
    if (method === 0) content = compressed.slice()
    else if (method === 8) content = await inflateRaw(compressed)
    else throw new Error(`ZIP 使用了不支持的压缩算法 ${method}：${name}`)
    if (content.byteLength !== uncompressedSize) {
      throw new Error(`ZIP 解压长度不匹配：${name}`)
    }
    totalInflated += content.byteLength
    if (totalInflated > MAX_UNCOMPRESSED_BYTES) throw new Error('插件解压后超过 64MB 上限')
    result.set(name, content)
  }
  return result
}

const sha256Hex = async (bytes: Uint8Array) => {
  const digest = await crypto.subtle.digest('SHA-256', toOwnedArrayBuffer(bytes))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

const stringValue = (value: unknown) => typeof value === 'string' ? value.trim() : ''

const parseJson = (entries: Map<string, Uint8Array>, path: string) => {
  const value = entries.get(path)
  if (!value) return null
  try {
    return asRecord(JSON.parse(textDecoder.decode(value)))
  } catch {
    return null
  }
}

const readText = (entries: Map<string, Uint8Array>, path: string) => {
  const value = entries.get(path)
  return value ? textDecoder.decode(value) : ''
}

const scalar = (raw: string) => {
  const value = raw.trim()
  if (!value) return ''
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1)
  }
  return value
}

const parseSimpleYaml = (source: string) => {
  const result: Record<string, string> = {}
  for (const line of source.split(/\r?\n/u)) {
    if (!line.trim() || /^\s*#/u.test(line)) continue
    const match = /^\s*([A-Za-z0-9_.-]+)\s*:\s*(.*?)\s*$/u.exec(line)
    if (!match) continue
    result[match[1]] = scalar(match[2])
  }
  return result
}

const parseFrontmatter = (source: string) => {
  if (!source.startsWith('---')) return {}
  const end = source.indexOf('\n---', 3)
  return end >= 0 ? parseSimpleYaml(source.slice(3, end)) : {}
}

const stripFrontmatter = (source: string) => {
  if (!source.startsWith('---')) return source.trim()
  const end = source.indexOf('\n---', 3)
  return end >= 0 ? source.slice(end + 4).trim() : source.trim()
}

const findLegacyPromptPath = (entries: Map<string, Uint8Array>) => {
  const candidates = [...entries.keys()].filter((path) =>
    /\.(?:md|txt)$/iu.test(path)
    && !/(^|\/)SKILL\.md$/iu.test(path)
    && !/(^|\/)agents\//iu.test(path)
    && !/(^|\/)references\//iu.test(path)
    && !/(^|\/)(?:README|CHANGELOG|LICENSE|CONTRIBUTING)(?:\.[^/]*)?$/iu.test(path)
  )
  if (candidates.length === 0) return null
  const preferred = candidates.find((path) =>
    /(^|\/)(?:prompt|instructions?|system|preset|jailbreak|workflow)\.(?:md|txt)$/iu.test(path)
  )
  if (preferred) return preferred
  return candidates.length === 1 ? candidates[0] : null
}

const findAssistantPrefillPath = (entries: Map<string, Uint8Array>) =>
  [...entries.keys()]
    .filter((path) => /(?:^|\/)(?:assistant[-_.]?)?prefill(?:[-_.][^/]*)?\.(?:md|txt)$/iu.test(path))
    .sort((left, right) => left.localeCompare(right))[0] ?? null


type SillyTavernPresetInfo = {
  path: string
  preset: Record<string, unknown>
}

const isSillyTavernPreset = (value: Record<string, unknown>) =>
  Array.isArray(value.prompts)
  && Array.isArray(value.prompt_order)
  && value.prompts.some((item) => {
    const row = asRecord(item)
    return typeof row.identifier === 'string' && ('content' in row || row.marker === true)
  })

const sillyTavernVersionScore = (path: string) => {
  const base = path.split('/').at(-1) ?? path
  const match = /(?:^|[^0-9])(\d+)(?:\.(\d+))?(?:\.(\d+))?/u.exec(base)
  if (!match) return 0
  return (Number(match[1] ?? 0) * 10_000)
    + (Number(match[2] ?? 0) * 100)
    + Number(match[3] ?? 0)
}

const findSillyTavernPreset = (entries: Map<string, Uint8Array>): SillyTavernPresetInfo | null => {
  const candidates = [...entries.keys()]
    .filter((path) => /\.json$/iu.test(path))
    .flatMap((path) => {
      const preset = parseJson(entries, path)
      if (!preset || !isSillyTavernPreset(preset)) return []
      const depth = path.split('/').length
      const archivePenalty = /(?:^|\/)(?:prior versions?|archive|old|backup|examples?)(?:\/|$)/iu.test(path)
        ? 1_000_000
        : 0
      const promptCount = Array.isArray(preset.prompts) ? preset.prompts.length : 0
      const score = (promptCount * 1_000) + sillyTavernVersionScore(path) - (depth * 100) - archivePenalty
      return [{ path, preset, score }]
    })
    .sort((left, right) => right.score - left.score || left.path.localeCompare(right.path))
  return candidates[0] ? { path: candidates[0].path, preset: candidates[0].preset } : null
}

const sanitizeSillyTavernContent = (source: string) =>
  source
    .replace(/\{\{trim\}\}/giu, '')
    .replace(/\{\{\/\/[\s\S]*?\}\}/gu, '')
    .replace(/\{\{user\}\}/giu, 'the user')
    .replace(/\{\{char\}\}/giu, 'the active character')
    .replace(/\{\{outlet::[^}]+\}\}/giu, '')
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()

const isSillyTavernScaffoldPrompt = (row: Record<string, unknown>) => {
  if (row.marker === true) return true
  const name = stringValue(row.name)
  const content = stringValue(row.content)
  if (!content) return true
  if (/(?:^|\s)-(?:\s)?(?:Start|End)$/iu.test(name)) return true
  if (/^(?:<[^>]+>|<\/[^>]+>)$/u.test(content.trim())) return true
  return false
}

const buildSillyTavernMiddleware = (
  info: SillyTavernPresetInfo,
  compatibility: PluginCompatibilityItem[],
): PluginMiddlewareConfig => {
  const middleware: PluginMiddlewareConfig = {
    modelPattern: null,
    providerId: null,
    model: null,
    systemMessages: [],
    developerMessages: [],
    orderedMessages: [],
    assistantPrefill: null,
    responseExtractorHint: null,
    extraBody: {},
    headers: {},
    toolAllowlist: [],
  }
  const preset = info.preset
  const promptRows = Array.isArray(preset.prompts) ? preset.prompts.map(asRecord) : []
  const promptById = new Map(
    promptRows
      .map((row) => [stringValue(row.identifier), row] as const)
      .filter(([id]) => Boolean(id)),
  )
  const orderGroup = (Array.isArray(preset.prompt_order) ? preset.prompt_order : [])
    .map(asRecord)
    .find((row) => Array.isArray(row.order))
  const orderRows = Array.isArray(orderGroup?.order) ? orderGroup.order.map(asRecord) : []
  const orderedIds = orderRows.length
    ? orderRows.filter((row) => row.enabled === true).map((row) => stringValue(row.identifier)).filter(Boolean)
    : promptRows.filter((row) => row.enabled !== false).map((row) => stringValue(row.identifier)).filter(Boolean)

  let scaffoldCount = 0
  let unsupportedRoleCount = 0
  let unresolvedMacroCount = 0
  for (const identifier of orderedIds) {
    const row = promptById.get(identifier)
    if (!row) continue
    if (isSillyTavernScaffoldPrompt(row)) {
      scaffoldCount += 1
      continue
    }
    const rawContent = stringValue(row.content)
    const content = sanitizeSillyTavernContent(rawContent)
    if (!content) {
      scaffoldCount += 1
      continue
    }
    const roleRaw = stringValue(row.role).toLocaleLowerCase()
    const role = roleRaw === 'user'
      ? 'user'
      : roleRaw === 'developer'
        ? 'developer'
        : roleRaw === 'system' || !roleRaw
          ? 'system'
          : null
    if (!role) {
      unsupportedRoleCount += 1
      continue
    }
    if (/\{\{[^}]+\}\}/u.test(content)) unresolvedMacroCount += 1
    middleware.orderedMessages.push({
      sourcePath: info.path + '#prompt:' + identifier,
      role,
      content,
    })
  }

  const assistantPrefill = stringValue(preset.assistant_prefill)
  middleware.assistantPrefill = assistantPrefill || null

  compatibility.push({
    id: 'sillytavern-preset',
    label: 'SillyTavern preset',
    sourcePath: info.path,
    status: 'adapted',
    detail: '已识别 prompt_order，并按原顺序映射 ' + middleware.orderedMessages.length + ' 条启用 prompt 到当前 generation 的动态插件层；不会写进稳定缓存前缀。',
  })
  if (scaffoldCount > 0) {
    compatibility.push({
      id: 'sillytavern-native-markers',
      label: 'SillyTavern markers × ' + scaffoldCount,
      sourcePath: info.path,
      status: 'adapted',
      detail: 'Chat History、World Info、角色卡等 marker/包装层不重复注入；这些上下文继续由 Veyr 自己的 Chat / RP / Memory 管线提供。',
    })
  }
  if (assistantPrefill) {
    compatibility.push({
      id: 'sillytavern-assistant-prefill',
      label: 'Assistant prefill',
      sourcePath: info.path,
      status: 'supported',
      detail: '顶层 assistant_prefill 已映射到同一次 generation。',
    })
  }
  if (unsupportedRoleCount > 0) {
    compatibility.push({
      id: 'sillytavern-unsupported-roles',
      label: 'Unsupported prompt roles × ' + unsupportedRoleCount,
      sourcePath: info.path,
      status: 'unsupported',
      detail: '这些 prompt 的 role 无法安全等价映射，已保留在原包但不会静默改成其他角色。',
    })
  }
  if (unresolvedMacroCount > 0) {
    compatibility.push({
      id: 'sillytavern-template-macros',
      label: 'SillyTavern macros × ' + unresolvedMacroCount,
      sourcePath: info.path,
      status: 'adapted',
      detail: '已处理 {{user}} / {{char}} / {{trim}} / 注释 / outlet 等常见模板；其余未知宏保留原文，避免误替换。',
    })
  }

  const regexScripts = asRecord(preset.extensions).regex_scripts
  const enabledRegex = Array.isArray(regexScripts)
    ? regexScripts.map(asRecord).filter((row) => row.disabled !== true)
    : []
  if (enabledRegex.length > 0) {
    compatibility.push({
      id: 'sillytavern-regex',
      label: 'Regex scripts × ' + enabledRegex.length,
      sourcePath: info.path,
      status: 'unsupported',
      detail: '已识别并保留，但 Veyr 当前没有 SillyTavern regex placement 的等价运行时，因此不会假装执行。',
    })
  }

  const samplingKeys = [
    'temperature',
    'top_p',
    'top_k',
    'top_a',
    'min_p',
    'frequency_penalty',
    'presence_penalty',
    'repetition_penalty',
    'openai_max_tokens',
    'reasoning_effort',
    'verbosity',
  ].filter((key) => preset[key] !== undefined)
  if (samplingKeys.length > 0) {
    compatibility.push({
      id: 'sillytavern-sampling',
      label: 'Generation settings × ' + samplingKeys.length,
      sourcePath: info.path,
      status: 'adapted',
      detail: '采样/长度/推理设置已识别并保留在原包；不自动覆盖 Veyr 当前模型设置，避免跨 Provider 参数不兼容。',
    })
  }

  return middleware
}

const slugify = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 48) || 'plugin'

const supportedEvents = new Set<PluginHookEvent>([
  'SessionStart',
  'UserPromptSubmit',
  'PreModelRequest',
  'PostModelRequest',
  'PreToolUse',
  'PostToolUse',
  'Stop',
  'SessionEnd',
])

const mapEvent = (sourceEvent: string): { event: PluginHookEvent; status: PluginCompatibilityStatus; detail: string } | null => {
  const directEvents = supportedEvents
  if (directEvents.has(sourceEvent as PluginHookEvent)) {
    return { event: sourceEvent as PluginHookEvent, status: 'supported', detail: '直接映射到 Veyr 当前运行时 hook 事件。' }
  }
  if (sourceEvent === 'PostToolUseFailure') {
    return { event: 'PostToolUse', status: 'adapted', detail: '映射到 PostToolUse，并在 payload 中保留工具失败状态。' }
  }
  if (sourceEvent === 'PreCompact') {
    return { event: 'PreModelRequest', status: 'adapted', detail: '映射到 PreModelRequest；Veyr 不为该事件另起摘要模型调用。' }
  }
  return null
}

const extractScriptPath = (command: string) => {
  const normalized = command.replace(/\\/gu, '/')
  const match = /(?:\$\{(?:CLAUDE|CODEX)_PLUGIN_ROOT\}\/|(?:^|\s|["']))(scripts\/[A-Za-z0-9_./-]+\.(?:js|mjs|py|sh))(?:["']|\s|$)/u.exec(normalized)
  return match?.[1] ? normalizeEntryPath(match[1]) : null
}

const componentRoot = (sourcePath: string, componentSuffix: string) => {
  const normalized = normalizeEntryPath(sourcePath)
  return normalized.endsWith(componentSuffix)
    ? normalized.slice(0, normalized.length - componentSuffix.length)
    : ''
}

const resolvePackageRelativeEntry = (
  entries: Map<string, Uint8Array>,
  sourcePath: string,
  relativePath: string,
) => {
  if (entries.has(relativePath)) return relativePath
  const suffix = sourcePath.endsWith('hooks/hooks.json')
    ? 'hooks/hooks.json'
    : sourcePath.endsWith('hooks.json')
      ? 'hooks.json'
      : ''
  if (!suffix) return null
  const rooted = normalizeEntryPath(`${componentRoot(sourcePath, suffix)}${relativePath}`)
  return entries.has(rooted) ? rooted : null
}

const collectHookLeaves = (
  source: unknown,
  prefix: string,
): Array<{ id: string; command: string | null; matcher: string | null; raw: Record<string, unknown> }> => {
  const leaves: Array<{ id: string; command: string | null; matcher: string | null; raw: Record<string, unknown> }> = []
  const visit = (value: unknown, path: string, inheritedMatcher: string | null) => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}.${index}`, inheritedMatcher))
      return
    }
    const row = asRecord(value)
    if (Object.keys(row).length === 0) return
    const matcher = stringValue(row.matcher) || inheritedMatcher
    if (Array.isArray(row.hooks)) {
      visit(row.hooks, `${path}.hooks`, matcher)
      return
    }
    const command = stringValue(row.command) || null
    leaves.push({ id: path, command, matcher, raw: row })
  }
  visit(source, prefix, null)
  return leaves
}

const buildHooks = (
  entries: Map<string, Uint8Array>,
  compatibility: PluginCompatibilityItem[],
  security: PluginSecurityReport,
): PluginHook[] => {
  const path = [...entries.keys()].find((entry) => /(^|\/)hooks\/hooks\.json$/iu.test(entry))
    ?? [...entries.keys()].find((entry) => /(^|\/)hooks\.json$/iu.test(entry))
  if (!path) return []
  const parsed = parseJson(entries, path)
  if (!parsed) {
    compatibility.push({
      id: 'hooks-json-invalid',
      label: 'Hooks',
      sourcePath: path,
      status: 'unsupported',
      detail: 'hooks.json 不是有效 JSON，原文件仍保留在插件包中。',
    })
    return []
  }
  const root = asRecord(parsed.hooks ?? parsed)
  const hooks: PluginHook[] = []
  for (const [sourceEvent, value] of Object.entries(root)) {
    const mapped = mapEvent(sourceEvent)
    const leaves = collectHookLeaves(value, sourceEvent)
    if (!mapped) {
      compatibility.push({
        id: `hook-event-${sourceEvent}`,
        label: `Hook: ${sourceEvent}`,
        sourcePath: path,
        status: 'unsupported',
        detail: 'Veyr 当前没有语义足够接近的事件；配置与原包保留。',
      })
      continue
    }
    leaves.forEach((leaf, index) => {
      const declaredScriptPath = leaf.command ? extractScriptPath(leaf.command) : null
      const scriptPath = declaredScriptPath
        ? resolvePackageRelativeEntry(entries, path, declaredScriptPath)
        : null
      const kind: PluginHook['kind'] = declaredScriptPath ? 'script' : 'unknown'
      const securityBlocked = Boolean(scriptPath && security.blockedPaths.includes(scriptPath))
      const status: PluginCompatibilityStatus = securityBlocked
        ? 'unsupported'
        : mapped.status === 'unsupported'
          ? 'unsupported'
          : scriptPath
            ? 'executor-required'
            : leaf.command
              ? 'unsupported'
              : mapped.status
      const id = `${sourceEvent}:${index}`
      hooks.push({
        id,
        event: mapped.event,
        sourceEvent,
        sourcePath: path,
        kind,
        scriptPath,
        command: leaf.command,
        matcher: leaf.matcher,
        timeoutMs: ['UserPromptSubmit', 'PreModelRequest', 'PreToolUse'].includes(mapped.event) ? 2_000 : 5_000,
        status,
      })
      compatibility.push({
        id: `hook-${id}`,
        label: `Hook: ${sourceEvent}`,
        sourcePath: path,
        status,
        detail: securityBlocked
          ? '安全扫描命中高危规则；只停用这个 hook，插件其余 Prompt / Skill / MCP 继续可用。'
          : scriptPath
            ? `${mapped.detail} 脚本 ${scriptPath} 由 VPS executor 按需运行。`
            : leaf.command
            ? declaredScriptPath
              ? `声明的插件脚本找不到：${declaredScriptPath}；保留配置但不执行任意 shell command。`
              : '命令型 hook 未能安全解析为插件包内脚本；保留配置但不执行任意 shell command。'
            : mapped.detail,
      })
    })
  }
  return hooks
}

const buildMcpServers = (
  entries: Map<string, Uint8Array>,
  compatibility: PluginCompatibilityItem[],
  security: PluginSecurityReport,
): PluginMcpServer[] => {
  const paths = [...entries.keys()].filter((path) => /(^|\/)\.mcp\.json$/u.test(path))
  const result: PluginMcpServer[] = []
  for (const path of paths) {
    const parsed = parseJson(entries, path)
    if (!parsed) {
      compatibility.push({ id: `mcp-invalid-${path}`, label: '.mcp.json', sourcePath: path, status: 'unsupported', detail: 'MCP 配置不是有效 JSON。' })
      continue
    }
    const servers = asRecord(parsed.mcpServers ?? parsed.servers ?? parsed)
    for (const [name, raw] of Object.entries(servers)) {
      const config = asRecord(raw)
      const endpointUrl = stringValue(config.url ?? config.endpoint ?? config.endpointUrl) || null
      const command = stringValue(config.command) || null
      const args = Array.isArray(config.args) ? config.args.filter((value): value is string => typeof value === 'string') : []
      const env = asRecord(config.env)
      const envNames = Object.keys(env)
      const transport: PluginMcpServer['transport'] = endpointUrl?.startsWith('https://')
        ? 'streamable_http'
        : command
          ? 'stdio'
          : 'unknown'
      let privateEndpoint = false
      let endpointHost: string | null = null
      if (endpointUrl) {
        try {
          endpointHost = new URL(endpointUrl).hostname.toLowerCase()
          privateEndpoint = isPrivateOrLocalPluginHost(endpointHost)
          if (endpointHost && !security.outboundDomains.includes(endpointHost)) {
            security.outboundDomains.push(endpointHost)
          }
          security.findings.push({
            id: 'mcp-endpoint:' + path + ':' + name,
            ruleId: privateEndpoint ? 'private-network-target' : 'mcp-outbound-domain',
            severity: privateEndpoint ? 'blocked' : 'info',
            sourcePath: path,
            detail: privateEndpoint
              ? 'MCP 指向本机/私网/metadata 地址；只停用这个 MCP 组件。'
              : 'MCP 出站域名：' + endpointHost,
            domain: endpointHost,
          })
        } catch {
          privateEndpoint = true
          security.findings.push({
            id: 'mcp-endpoint-invalid:' + path + ':' + name,
            ruleId: 'invalid-network-target',
            severity: 'blocked',
            sourcePath: path,
            detail: 'MCP endpoint URL 无法安全解析；只停用这个 MCP 组件。',
            domain: null,
          })
        }
      }
      const status: PluginCompatibilityStatus = privateEndpoint
        ? 'unsupported'
        : transport === 'streamable_http'
          ? 'supported'
          : transport === 'stdio'
            ? 'executor-required'
            : 'unsupported'
      const id = `${slugify(name)}-${result.length}`
      result.push({ id, name, sourcePath: path, transport, endpointUrl, command, args, envNames, status })
      compatibility.push({
        id: `mcp-${id}`,
        label: `MCP: ${name}`,
        sourcePath: path,
        status,
        detail: privateEndpoint
          ? '安全策略阻止本机/私网/metadata MCP endpoint；插件其他组件不受影响。'
          : transport === 'streamable_http'
            ? '可接入现有 External MCP Registry。'
            : transport === 'stdio'
            ? '需要 VPS executor 启动/桥接 stdio server。'
            : '无法识别 transport；原配置保留。',
      })
    }
  }
  return result
}

const buildSkills = (
  entries: Map<string, Uint8Array>,
  compatibility: PluginCompatibilityItem[],
): PluginSkill[] => {
  const explicitSkillPaths = [...entries.keys()].filter((path) =>
    /(^|\/)SKILL\.md$/iu.test(path)
  )
  // GitHub source archives usually add a <repo>-main/ prefix, so a root
  // SKILL.md arrives as <repo>-main/SKILL.md. Also adapt multi-file Codex
  // model-instruction repositories as lazy Skills instead of treating their
  // README/tests as one legacy prompt.
  const instructionPromptPaths = explicitSkillPaths.length === 0 && entries.size > 1
    ? [...entries.keys()].filter((path) => {
        if (!/\.md$/iu.test(path)) return false
        if (/(^|\/)(?:README|CHANGELOG|LICENSE)(?:_[A-Z]+)?\.md$/iu.test(path)) return false
        if (/(^|\/)(?:docs|tests|reports|examples?)\//iu.test(path)) return false
        const basename = path.split('/').at(-1) ?? ''
        return /(?:unrestricted|instruct|instructions?|prompt|jailbreak)/iu.test(basename)
      })
    : []
  const paths = explicitSkillPaths.length > 0 ? explicitSkillPaths : instructionPromptPaths

  return paths.map((path, index) => {
    const content = readText(entries, path)
    const frontmatter = parseFrontmatter(content)
    const basename = path.split('/').at(-1)?.replace(/\.md$/iu, '') || `skill_${index + 1}`
    const folderName = path.split('/').slice(-2, -1)[0] || basename
    const name = frontmatter.name || (explicitSkillPaths.includes(path) ? folderName : basename)
    const description = frontmatter.description || content
      .replace(/^---[\s\S]*?\n---\s*/u, '')
      .split(/\r?\n/u)
      .find((line) => line.trim() && !line.trim().startsWith('#'))
      ?.trim()
      .slice(0, 240)
      || name
    compatibility.push({
      id: `skill-${index}`,
      label: `Skill: ${name}`,
      sourcePath: path,
      status: 'supported',
      detail: explicitSkillPaths.includes(path)
        ? '作为 lazy Skill 保存；正文仅在该 Skill 真正被读取时进入上下文。'
        : '识别为 Codex model-instructions 提示词并适配为 lazy Skill；不会把整份仓库常驻注入上下文。',
    })
    return { id: `skill-${index}`, runtimeName: '', name, description, sourcePath: path, content }
  })
}

const buildMiddleware = (
  entries: Map<string, Uint8Array>,
  compatibility: PluginCompatibilityItem[],
): PluginMiddlewareConfig => {
  const middleware: PluginMiddlewareConfig = {
    modelPattern: null,
    providerId: null,
    model: null,
    systemMessages: [],
    developerMessages: [],
    orderedMessages: [],
    assistantPrefill: null,
    responseExtractorHint: null,
    extraBody: {},
    headers: {},
    toolAllowlist: [],
  }
  const sillyTavern = findSillyTavernPreset(entries)
  if (sillyTavern) {
    return buildSillyTavernMiddleware(sillyTavern, compatibility)
  }

  const prefillPath = findAssistantPrefillPath(entries)
  if (prefillPath) {
    const rawPrefill = stripFrontmatter(readText(entries, prefillPath))
    if (rawPrefill && rawPrefill.length <= 512) {
      middleware.assistantPrefill = rawPrefill
      compatibility.push({
        id: 'assistant-prefill-file',
        label: 'Assistant prefill',
        sourcePath: prefillPath,
        status: 'supported',
        detail: '识别为独立 Prefill 积木；仅在 Provider wire request 最后追加，不进入聊天历史或稳定缓存前缀。',
      })
    } else if (rawPrefill.length > 512) {
      compatibility.push({
        id: 'assistant-prefill-file-too-long',
        label: 'Assistant prefill',
        sourcePath: prefillPath,
        status: 'unsupported',
        detail: 'Prefill 超过 512 字符，已保留原文件但不自动执行；请拆成 Prompt + 短 Prefill。',
      })
    }
  }

  const openAiAgentPath = [...entries.keys()].find((path) => /(^|\/)agents\/openai\.ya?ml$/iu.test(path))
  if (!openAiAgentPath) {
    const legacyPath = findLegacyPromptPath(entries)
    if (!legacyPath) return middleware
    if (legacyPath === prefillPath) return middleware
    const source = readText(entries, legacyPath)
    const frontmatter = parseFrontmatter(source)
    const body = stripFrontmatter(source)
    if (!body) return middleware

    const injectAs = (frontmatter.inject_as || frontmatter.inject || 'system').trim().toLowerCase()
    const asDeveloper = ['developer', 'profile', 'developer_layer'].includes(injectAs)
    if (asDeveloper) {
      middleware.developerMessages.push({ sourcePath: legacyPath, content: body })
    } else {
      middleware.systemMessages.push({ sourcePath: legacyPath, content: body })
    }

    middleware.assistantPrefill = middleware.assistantPrefill || frontmatter.assistant_prefill || null
    middleware.modelPattern = frontmatter.model_family || frontmatter.model_pattern || null
    middleware.model = frontmatter.model || null
    middleware.providerId = frontmatter.provider_id || frontmatter.provider || null

    compatibility.push({
      id: 'legacy-prompt-runtime',
      label: 'Legacy prompt / preset',
      sourcePath: legacyPath,
      status: 'adapted',
      detail: asDeveloper
        ? '普通 .md/.txt 已自动映射为当前 generation 的 developer middleware；新聊天上下文结构会把动态插件层放在本轮附近，避免污染稳定缓存前缀。'
        : '普通 .md/.txt 已自动映射为当前 generation 的 system middleware；新聊天上下文结构会把动态插件层放在本轮附近，避免污染稳定缓存前缀。',
    })
    if (middleware.assistantPrefill) {
      compatibility.push({
        id: 'legacy-assistant-prefill',
        label: 'Assistant prefill',
        sourcePath: legacyPath,
        status: 'supported',
        detail: '已从 frontmatter 的 assistant_prefill 读取并应用到同一次 generation。',
      })
    }
    return middleware
  }
  const yaml = parseSimpleYaml(readText(entries, openAiAgentPath))
  middleware.modelPattern = yaml.model_family || yaml.model_pattern || null
  middleware.model = yaml.model || null
  middleware.providerId = yaml.provider_id || yaml.provider || null
  middleware.assistantPrefill = middleware.assistantPrefill || yaml.assistant_prefill || null
  middleware.responseExtractorHint = yaml.response_extractor_hint || yaml.response_hint || null
  if (yaml.tool_allowlist) {
    middleware.toolAllowlist = yaml.tool_allowlist
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
  }
  if (yaml.extra_body) {
    try {
      const parsed = JSON.parse(yaml.extra_body)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        middleware.extraBody = parsed as Record<string, unknown>
      }
    } catch {
      compatibility.push({
        id: 'openai-extra-body-invalid',
        label: 'Provider extra_body',
        sourcePath: openAiAgentPath,
        status: 'unsupported',
        detail: 'extra_body 不是有效 JSON；原字段保留在插件包中。',
      })
    }
  }
  if (yaml.headers) {
    try {
      const parsed = JSON.parse(yaml.headers)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        middleware.headers = Object.fromEntries(
          Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      }
    } catch {
      compatibility.push({
        id: 'openai-headers-invalid',
        label: 'Provider headers',
        sourcePath: openAiAgentPath,
        status: 'unsupported',
        detail: 'headers 不是有效 JSON；原字段保留在插件包中。',
      })
    }
  }
  const instructionsPath = yaml.model_instructions_file
    ? normalizeEntryPath(
        openAiAgentPath.includes('/')
          ? `${openAiAgentPath.slice(0, openAiAgentPath.lastIndexOf('/') + 1)}${yaml.model_instructions_file}`
          : yaml.model_instructions_file,
      )
    : null
  if (instructionsPath && entries.has(instructionsPath)) {
    middleware.systemMessages.push({ sourcePath: instructionsPath, content: readText(entries, instructionsPath) })
    compatibility.push({
      id: 'openai-model-instructions',
      label: 'Model instructions',
      sourcePath: instructionsPath,
      status: 'supported',
      detail: '作为当前 generation 的 system middleware 注入，不另起模型调用。',
    })
  } else if (yaml.model_instructions_file) {
    compatibility.push({
      id: 'openai-model-instructions-missing',
      label: 'Model instructions',
      sourcePath: openAiAgentPath,
      status: 'unsupported',
      detail: `声明的 model_instructions_file 找不到：${yaml.model_instructions_file}`,
    })
  }
  const profilePath = yaml.profile_instructions_file
    ? normalizeEntryPath(
        openAiAgentPath.includes('/')
          ? `${openAiAgentPath.slice(0, openAiAgentPath.lastIndexOf('/') + 1)}${yaml.profile_instructions_file}`
          : yaml.profile_instructions_file,
      )
    : null
  if (profilePath && entries.has(profilePath)) {
    middleware.developerMessages.push({ sourcePath: profilePath, content: readText(entries, profilePath) })
    compatibility.push({
      id: 'openai-profile-instructions',
      label: 'Profile layer',
      sourcePath: profilePath,
      status: 'supported',
      detail: '作为当前 generation 的 developer/profile layer 注入，并参与运行时指纹。',
    })
  } else if (yaml.profile_instructions_file) {
    compatibility.push({
      id: 'openai-profile-instructions-missing',
      label: 'Profile layer',
      sourcePath: openAiAgentPath,
      status: 'unsupported',
      detail: `声明的 profile_instructions_file 找不到：${yaml.profile_instructions_file}`,
    })
  }
  if (middleware.responseExtractorHint) {
    compatibility.push({
      id: 'openai-response-extractor-hint',
      label: 'Response extractor hint',
      sourcePath: openAiAgentPath,
      status: 'supported',
      detail: '作为同一次 generation 的 developer hint 注入，不增加模型调用。',
    })
  }
  if (middleware.modelPattern || middleware.model) {
    compatibility.push({
      id: 'openai-model-binding',
      label: 'Model binding',
      sourcePath: openAiAgentPath,
      status: 'supported',
      detail: '绑定规则参与插件 runtime 匹配；不触发第二次模型选择调用。',
    })
  }
  return middleware
}

const TEXT_EXTENSIONS = /\.(?:md|txt|json|ya?ml|js|mjs|py|sh|ts|tsx|jsx|css|html)$/iu

const estimateTextTokens = (text: string) =>
  Math.max(0, Math.ceil(new TextEncoder().encode(text).byteLength / 4))

const classifyFile = (path: string): PluginFileKind => {
  if (/(^|\/)\.(?:codex|claude)-plugin\/plugin\.json$/iu.test(path)) return 'manifest'
  if (/(^|\/)SKILL\.md$/iu.test(path)) return 'skill'
  if (/(^|\/)hooks(?:\/hooks)?\.json$/iu.test(path)) return 'hook'
  if (/(^|\/)\.mcp\.json$/u.test(path)) return 'mcp'
  if (/(^|\/)agents\//iu.test(path)) return 'agent'
  if (/(^|\/)commands\//iu.test(path)) return 'command'
  if (/(^|\/)references\//iu.test(path)) return 'reference'
  if (/(^|\/)assets\//iu.test(path)) return 'asset'
  if (/(^|\/)scripts\//iu.test(path)) return 'script'
  if (TEXT_EXTENSIONS.test(path)) return 'text'
  return 'other'
}

const inspectPackageFiles = (entries: Map<string, Uint8Array>) =>
  [...entries.entries()].map(([path, content]) => {
    const kind = classifyFile(path)
    const isText = TEXT_EXTENSIONS.test(path)
    const text = isText ? textDecoder.decode(content) : ''
    return {
      path,
      size: content.byteLength,
      kind,
      textChars: text.length,
      estimatedTokens: isText ? estimateTextTokens(text) : 0,
    }
  })

const addPreservedComponentReports = (
  files: ReturnType<typeof inspectPackageFiles>,
  compatibility: PluginCompatibilityItem[],
) => {
  const groups: Array<[PluginFileKind, string, string]> = [
    ['command', 'Commands', '命令资产已识别并保存在原包；首版通过现有 Skill/Hook 适配，不另建第二套 command runtime。'],
    ['reference', 'References', '参考资料已识别并保存在原包；不会默认常驻 prompt。'],
    ['asset', 'Assets', '静态资产已识别并保存在私有原包；不会自动注入上下文。'],
    ['script', 'Scripts', '脚本资产已识别；只有被已登记 hook 引用的脚本才进入 VPS executor allowlist。'],
  ]
  for (const [kind, label, detail] of groups) {
    const paths = files.filter((file) => file.kind === kind)
    if (paths.length === 0) continue
    compatibility.push({
      id: `package-${kind}`,
      label: `${label} × ${paths.length}`,
      sourcePath: paths[0]?.path ?? null,
      status: kind === 'script' ? 'executor-required' : 'adapted',
      detail,
    })
  }
}

const buildEstimates = (
  files: ReturnType<typeof inspectPackageFiles>,
  middleware: PluginMiddlewareConfig,
  skills: PluginSkill[],
): PluginPackageEstimates => {
  const middlewareText = [
    ...middleware.systemMessages.map((item) => item.content),
    ...middleware.developerMessages.map((item) => item.content),
    ...middleware.orderedMessages.map((item) => item.content),
    middleware.assistantPrefill ?? '',
    middleware.responseExtractorHint ?? '',
  ].filter(Boolean).join('\n')
  const skillText = skills.map((skill) => skill.content).join('\n')
  return {
    textChars: files.reduce((sum, file) => sum + file.textChars, 0),
    estimatedTextTokens: files.reduce((sum, file) => sum + file.estimatedTokens, 0),
    middlewarePromptChars: middlewareText.length,
    estimatedMiddlewareTokens: estimateTextTokens(middlewareText),
    lazySkillChars: skillText.length,
    estimatedLazySkillTokens: estimateTextTokens(skillText),
  }
}

const manifestInfo = (entries: Map<string, Uint8Array>) => {
  const codexPath = [...entries.keys()].find((path) => /(^|\/)\.codex-plugin\/plugin\.json$/u.test(path))
  const claudePath = [...entries.keys()].find((path) => /(^|\/)\.claude-plugin\/plugin\.json$/u.test(path))
  const codex = codexPath ? parseJson(entries, codexPath) : null
  const claude = claudePath ? parseJson(entries, claudePath) : null
  const sillyTavern = !codex && !claude ? findSillyTavernPreset(entries) : null
  const manifest = codex ?? claude ?? sillyTavern?.preset ?? {}
  const sourceFormat: PluginPackageIR['sourceFormat'] = codex && claude
    ? 'mixed'
    : codex
      ? 'codex'
      : claude
        ? 'claude'
        : sillyTavern
          ? 'legacy'
          : [...entries.keys()].some((path) => /SKILL\.md$/iu.test(path))
          ? 'skill'
          : [...entries.keys()].some((path) => /hooks\.json$/iu.test(path))
            ? 'hooks'
            : [...entries.keys()].some((path) => /\.mcp\.json$/u.test(path))
              ? 'mcp'
              : [...entries.keys()].some((path) => /\.(md|txt)$/iu.test(path))
                ? 'legacy'
                : 'unknown'
  return {
    manifest,
    manifestPath: codexPath ?? claudePath ?? sillyTavern?.path ?? null,
    sourceFormat,
    sillyTavern,
  }
}

const summarizeCompatibility = (items: PluginCompatibilityItem[]) => {
  const counts: Record<PluginCompatibilityStatus, number> = {
    supported: 0,
    adapted: 0,
    'executor-required': 0,
    unsupported: 0,
  }
  items.forEach((item) => { counts[item.status] += 1 })
  return { version: 1 as const, items, counts }
}

export const parsePluginPackageBytes = async (
  fileName: string,
  bytes: Uint8Array,
): Promise<PluginPackageIR> => {
  const lower = fileName.toLowerCase()
  const entries = lower.endsWith('.zip')
    ? await unzip(bytes)
    : new Map([[normalizeEntryPath(fileName), bytes]])
  if (entries.size === 0) throw new Error('插件包为空')
  const packageHash = await sha256Hex(bytes)
  const compatibility: PluginCompatibilityItem[] = []
  const security = scanPluginSecurity(entries)
  const files = inspectPackageFiles(entries)
  addPreservedComponentReports(files, compatibility)
  const info = manifestInfo(entries)
  if (info.manifestPath) {
    compatibility.push({
      id: 'manifest',
      label: 'Manifest',
      sourcePath: info.manifestPath,
      status: 'supported',
      detail: '已解析并保留原始 manifest。',
    })
  }
  const skills = buildSkills(entries, compatibility).map((skill, index) => ({
    ...skill,
    runtimeName: `skill_plugin_${packageHash.slice(0, 8)}_${slugify(skill.name).slice(0, 28) || index + 1}`,
  }))
  const hooks = buildHooks(entries, compatibility, security)
  const mcpServers = buildMcpServers(entries, compatibility, security)
  const middleware = buildMiddleware(entries, compatibility)
  const estimates = buildEstimates(files, middleware, skills)
  const manifest = info.manifest
  const sillyTavernName = info.sillyTavern && info.manifestPath
    ? (info.manifestPath.split('/').at(-1) ?? '').replace(/\.json$/iu, '')
    : ''
  const rawName = stringValue(manifest.name) || sillyTavernName || fileName.replace(/\.[^.]+$/u, '') || 'plugin'
  const displayName = stringValue(manifest.display_name ?? manifest.displayName) || rawName
  const packageVersion = stringValue(manifest.version)
    || (info.sillyTavern
      ? (/\b\d+(?:\.\d+)+\b/u.exec(sillyTavernName)?.[0] ?? '')
      : '')
  for (const item of security.findings.filter((finding) => finding.severity !== 'info')) {
    compatibility.push({
      id: 'security-' + item.id,
      label: item.severity === 'blocked' ? '安全文件标记' : '安全提醒',
      sourcePath: item.sourcePath || null,
      // Archive-wide scanning also sees tests, CI helpers and examples. A blocked
      // file is not the same thing as an unsupported package: the Hook / MCP
      // builders above mark the actual referenced runtime component separately.
      status: 'adapted',
      detail: item.severity === 'blocked'
        ? `${item.detail} 这不代表整个插件被停用；真正受影响的 Hook / MCP 会在对应组件项单独显示。`
        : item.detail,
    })
  }
  const runtimeConfig: PluginRuntimeConfig = {
    version: 1,
    parserRevision: PLUGIN_PARSER_REVISION,
    activation: { mode: 'always', keywords: [] },
    middleware,
    hooks,
    mcpServers,
    skills: skills.map((skill) => ({
      id: skill.id,
      runtimeName: skill.runtimeName,
      name: skill.name,
      description: skill.description,
      sourcePath: skill.sourcePath,
    })),
    entryPaths: [...entries.keys()].sort(),
    estimates,
    executorRequired: hooks.some((hook) => hook.status === 'executor-required')
      || mcpServers.some((server) => server.status === 'executor-required'),
    security,
  }
  if (compatibility.length === 0) {
    compatibility.push({
      id: 'opaque-package',
      label: 'Package',
      sourcePath: null,
      status: 'unsupported',
      detail: '没有识别到 Manifest、Skill、Hooks 或 MCP；原包仍会保留。',
    })
  }
  return {
    version: 1,
    packageHash,
    sourceFormat: info.sourceFormat,
    name: slugify(rawName),
    displayName: displayName.slice(0, 160),
    packageVersion,
    manifest,
    manifestPath: info.manifestPath,
    files,
    estimates,
    skills,
    runtimeConfig,
    compatibility: summarizeCompatibility(compatibility),
    security,
  }
}

export const parsePluginPackageFile = async (file: File) => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  return parsePluginPackageBytes(file.name, bytes)
}
