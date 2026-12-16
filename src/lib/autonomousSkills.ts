import type { McpToolDefinition } from './mcpTools'

export const READ_SKILL_TOOL_NAME = 'read_skill'
export const OPTIONAL_SKILL_READ_LIMIT = 3

export type SkillRuntimeCatalogItem = {
  name: string
  description: string
  version: number
  required: boolean
}

export type TurnSkillPolicy = {
  required: string[]
  optional: string[]
}

const normalizeSkillNames = (names: string[]) => [...new Set(
  names
    .map((name) => name.trim().toLowerCase())
    .filter((name) => /^skill_[a-z0-9_]+$/u.test(name)),
)]

export const normalizeTurnSkillPolicy = (
  requiredNames: string[],
  optionalNames: string[],
): TurnSkillPolicy => {
  const required = normalizeSkillNames(requiredNames)
  const requiredSet = new Set(required)
  return {
    required,
    optional: normalizeSkillNames(optionalNames).filter((name) => !requiredSet.has(name)),
  }
}

export const deriveSkillDescription = (name: string, content: string) => {
  const lines = content
    .split(/\r?\n/u)
    .map((line) => line.replace(/^\s{0,3}#{1,6}\s*/u, '').trim())
    .filter(Boolean)
  const first = lines.find((line) => !/^[-*_]{3,}$/u.test(line)) ?? ''
  const fallback = name.replace(/^skill_/u, '').replaceAll('_', ' ')
  return (first || fallback).slice(0, 240)
}

export const createReadSkillTool = (
  catalog: SkillRuntimeCatalogItem[],
): McpToolDefinition | null => {
  const names = [...new Set(catalog.filter((item) => !item.required).map((item) => item.name))]
  if (names.length === 0) return null
  return {
    type: 'function',
    function: {
      name: READ_SKILL_TOOL_NAME,
      description: `读取当前会话可选 Skill 的完整正文。必用 Skill 正文已直接加载；每个用户回合最多自主读取 ${OPTIONAL_SKILL_READ_LIMIT} 个可选 Skill。`,
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            pattern: '^skill_[a-z0-9_]+
        },
        required: ['name'],
        additionalProperties: false,
      },
    },
  }
}

export const parseReadSkillName = (argumentsText: string) => {
  try {
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as { name?: unknown }
      : {}
    return typeof parsed.name === 'string' ? parsed.name.trim().toLowerCase() : ''
  } catch {
    return ''
  }
}

export const authorizeSkillRead = ({
  name,
  catalog,
  optionalReads,
}: {
  name: string
  catalog: SkillRuntimeCatalogItem[]
  optionalReads: Set<string>
}) => {
  const item = catalog.find((candidate) => candidate.name === name)
  if (!item) {
    return { ok: false as const, error: '这个 Skill 不在当前会话的必用或可选白名单中。' }
  }
  if (item.required) {
    return { ok: false as const, error: '这个必用 Skill 的正文已经直接加载到本轮 Prompt。' }
  }
  if (!optionalReads.has(item.name) && optionalReads.size >= OPTIONAL_SKILL_READ_LIMIT) {
    return {
      ok: false as const,
      error: `本回合最多自主读取 ${OPTIONAL_SKILL_READ_LIMIT} 个可选 Skill；必用 Skill 不计入此上限。`,
    }
  }
  return { ok: true as const, item }
}
,
            maxLength: 128,
            description: '要读取的 Skill 名称，必须来自当前 Skill 目录；实际白名单由运行时校验。',
          },
        },
        required: ['name'],
        additionalProperties: false,
      },
    },
  }
}

export const parseReadSkillName = (argumentsText: string) => {
  try {
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as { name?: unknown }
      : {}
    return typeof parsed.name === 'string' ? parsed.name.trim().toLowerCase() : ''
  } catch {
    return ''
  }
}

export const authorizeSkillRead = ({
  name,
  catalog,
  optionalReads,
}: {
  name: string
  catalog: SkillRuntimeCatalogItem[]
  optionalReads: Set<string>
}) => {
  const item = catalog.find((candidate) => candidate.name === name)
  if (!item) {
    return { ok: false as const, error: '这个 Skill 不在当前会话的必用或可选白名单中。' }
  }
  if (item.required) {
    return { ok: false as const, error: '这个必用 Skill 的正文已经直接加载到本轮 Prompt。' }
  }
  if (!optionalReads.has(item.name) && optionalReads.size >= OPTIONAL_SKILL_READ_LIMIT) {
    return {
      ok: false as const,
      error: `本回合最多自主读取 ${OPTIONAL_SKILL_READ_LIMIT} 个可选 Skill；必用 Skill 不计入此上限。`,
    }
  }
  return { ok: true as const, item }
}
