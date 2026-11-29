export type ImportedSkillDraft = {
  suggestedName: string
  description: string
  content: string
  sourceLabel: string
}

type JsonObject = Record<string, unknown>

type Candidate = {
  object: JsonObject
  depth: number
  score: number
  content: string
}

const MAX_IMPORT_BYTES = 2 * 1024 * 1024
const MAX_SKILL_CONTENT_CHARS = 200_000

const NAME_KEYS = ['name', 'title', 'display_name', 'displayName'] as const
const CONTENT_KEYS: Array<{ key: string; score: number }> = [
  { key: 'instructions', score: 100 },
  { key: 'system_prompt', score: 96 },
  { key: 'systemPrompt', score: 96 },
  { key: 'prompt', score: 86 },
  { key: 'rules', score: 82 },
  { key: 'content', score: 68 },
  { key: 'description', score: 24 },
]

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const coerceText = (value: unknown, depth = 0): string => {
  if (typeof value === 'string') return value.trim()
  if (depth > 2) return ''
  if (Array.isArray(value)) {
    return value
      .map((item) => coerceText(item, depth + 1))
      .filter(Boolean)
      .join('\n')
      .trim()
  }
  if (isObject(value)) {
    for (const key of ['text', 'value', 'content', 'instructions']) {
      const text = coerceText(value[key], depth + 1)
      if (text) return text
    }
  }
  return ''
}

const inferNameFromObject = (object: JsonObject) => {
  for (const key of NAME_KEYS) {
    const value = object[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

const filenameStem = (filename: string) => {
  const name = filename.trim().split(/[\\/]/).pop() ?? filename
  return name.replace(/\.[^.]+$/u, '').trim() || 'imported_skill'
}

const collectCandidates = (value: unknown) => {
  const candidates: Candidate[] = []
  const visited = new Set<object>()

  const visit = (node: unknown, depth: number) => {
    if (depth > 6) return
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 128)) visit(item, depth + 1)
      return
    }
    if (!isObject(node) || visited.has(node)) return
    visited.add(node)

    for (const { key, score } of CONTENT_KEYS) {
      const content = coerceText(node[key])
      if (content) {
        candidates.push({ object: node, depth, score, content })
        break
      }
    }

    for (const child of Object.values(node)) visit(child, depth + 1)
  }

  visit(value, 0)
  return candidates.sort((left, right) =>
    right.score - left.score || left.depth - right.depth || right.content.length - left.content.length,
  )
}

const inferJsonName = (root: unknown, candidate: Candidate | undefined, fallback: string) => {
  const candidateName = candidate ? inferNameFromObject(candidate.object) : ''
  if (candidateName) return candidateName
  if (isObject(root)) {
    const rootName = inferNameFromObject(root)
    if (rootName) return rootName
    for (const key of ['gpt', 'config', 'manifest', 'agent']) {
      if (isObject(root[key])) {
        const nestedName = inferNameFromObject(root[key])
        if (nestedName) return nestedName
      }
    }
  }
  return fallback
}

const validateContent = (content: string) => {
  const trimmed = content.trim()
  if (!trimmed) throw new Error('导入文件里没有找到可作为 Skill 的指令正文')
  if (trimmed.length > MAX_SKILL_CONTENT_CHARS) {
    throw new Error(`Skill 正文过长（>${MAX_SKILL_CONTENT_CHARS.toLocaleString()} 字符），请先精简再导入`)
  }
  return trimmed
}

export const parseSkillImportText = (input: {
  text: string
  filename: string
  mimeType?: string
}): ImportedSkillDraft => {
  const filename = input.filename || 'imported_skill.txt'
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  const looksJson = ext === 'json' || input.mimeType === 'application/json'

  if (!looksJson) {
    return {
      suggestedName: filenameStem(filename),
      description: '',
      content: validateContent(input.text),
      sourceLabel: filename,
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(input.text) as unknown
  } catch {
    throw new Error('JSON 文件无法解析；如果这是纯文本指令，请改用 .txt 或 .md')
  }

  const candidates = collectCandidates(parsed)
  const selected = candidates[0]
  if (!selected) throw new Error('JSON 中没有找到 instructions / system_prompt / prompt / rules / content 等指令字段')

  return {
    suggestedName: inferJsonName(parsed, selected, filenameStem(filename)),
    description: isObject(parsed) && typeof parsed.description === 'string'
      ? parsed.description.trim().slice(0, 500)
      : '',
    content: validateContent(selected.content),
    sourceLabel: filename,
  }
}

export const parseVeyrSkillBundle = (input: { text: string; filename: string }): ImportedSkillDraft[] | null => {
  let parsed: unknown
  try {
    parsed = JSON.parse(input.text) as unknown
  } catch {
    return null
  }
  if (!isObject(parsed) || parsed.format !== 'veyr-skills-v1' || !Array.isArray(parsed.skills)) return null
  if (parsed.skills.length > 128) throw new Error('Skill 包超过 128 项，请拆分后再导入')
  const drafts = parsed.skills.map((row, index) => {
    if (!isObject(row)) throw new Error(`Skill 包第 ${index + 1} 项格式无效`)
    const rawName = typeof row.name === 'string' ? row.name : typeof row.displayName === 'string' ? row.displayName : ''
    const content = typeof row.content === 'string' ? row.content : ''
    const description = typeof row.description === 'string' ? row.description.trim().slice(0, 500) : ''
    if (!rawName.trim()) throw new Error(`Skill 包第 ${index + 1} 项缺少名称`)
    return {
      suggestedName: rawName.trim(),
      description,
      content: validateContent(content),
      sourceLabel: input.filename,
    }
  })
  if (!drafts.length) throw new Error('Skill 包里没有可导入的 Skill')
  return drafts
}

export const readVeyrSkillBundleFile = async (file: File): Promise<ImportedSkillDraft[] | null> => {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error(`导入文件超过 ${Math.round(MAX_IMPORT_BYTES / 1024 / 1024)} MB，请先精简配置文件`)
  }
  return parseVeyrSkillBundle({ text: await file.text(), filename: file.name })
}

export const readSkillImportFile = async (file: File): Promise<ImportedSkillDraft> => {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error(`导入文件超过 ${Math.round(MAX_IMPORT_BYTES / 1024 / 1024)} MB，请先精简配置文件`)
  }
  const text = await file.text()
  return parseSkillImportText({
    text,
    filename: file.name,
    mimeType: file.type,
  })
}
