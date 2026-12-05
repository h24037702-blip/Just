import type { SkillTemplate } from '../storage/skills'

export const STYLE_FORGE_WEREAD_TOOL_NAMES = new Set([
  'weread_shelf',
  'weread_book_notes',
  'weread_multi_book_notes',
])

export const STYLE_FORGE_LIBRARY_TOOL_NAMES = new Set([
  'library_list',
  'library_search',
  'library_read',
  'library_neighbors',
])

export const STYLE_FORGE_TOOL_NAMES = new Set([
  ...STYLE_FORGE_WEREAD_TOOL_NAMES,
  ...STYLE_FORGE_LIBRARY_TOOL_NAMES,
])

export type StyleForgeSourceKind = 'weread' | 'library' | 'auto'

export type StyleForgeSourceLine = {
  kind: StyleForgeSourceKind
  raw: string
  request: string
}

const WEREAD_PREFIX = /^(?:微信读书|微信閱讀|weread)\s*(?:[｜|:：]\s*)?/iu
const LIBRARY_PREFIX = /^(?:library|资料库|資料庫|库读|庫讀)\s*(?:[｜|:：]\s*)?/iu

export const parseStyleForgeSources = (input: string): StyleForgeSourceLine[] =>
  input
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((raw) => {
      if (WEREAD_PREFIX.test(raw)) {
        return {
          kind: 'weread' as const,
          raw,
          request: raw.replace(WEREAD_PREFIX, '').trim(),
        }
      }
      if (LIBRARY_PREFIX.test(raw)) {
        return {
          kind: 'library' as const,
          raw,
          request: raw.replace(LIBRARY_PREFIX, '').trim(),
        }
      }
      return { kind: 'auto' as const, raw, request: raw }
    })

export const getStyleForgeAllowedToolNames = (input: string) => {
  const lines = parseStyleForgeSources(input)
  if (!lines.length) return new Set<string>()

  const hasAuto = lines.some((line) => line.kind === 'auto')
  if (hasAuto) return new Set(STYLE_FORGE_TOOL_NAMES)

  const result = new Set<string>()
  if (lines.some((line) => line.kind === 'weread')) {
    for (const name of STYLE_FORGE_WEREAD_TOOL_NAMES) result.add(name)
  }
  if (lines.some((line) => line.kind === 'library')) {
    for (const name of STYLE_FORGE_LIBRARY_TOOL_NAMES) result.add(name)
  }
  return result
}

export const buildStyleForgeSourcePlan = (input: string) => {
  const lines = parseStyleForgeSources(input)
  if (!lines.length) return '无额外来源。'

  return lines.map((line, index) => {
    if (line.kind === 'weread') {
      return [
        `${index + 1}. [微信读书]`,
        '只使用 WeRead 工具处理这一行。这里主要读取该书的划线、想法和笔记，把它们当成作者偏好/注意力证据；不要把微信读书当作整本正文全文搜索。',
        `请求：${line.request || line.raw}`,
      ].join(' ')
    }
    if (line.kind === 'library') {
      return [
        `${index + 1}. [Library]`,
        '只使用 Library 工具处理这一行。可以搜索正文、读取命中 chunk 与邻近段落；优先围绕用户写明的章节、主题、人物、场景或语言现象取样。',
        `请求：${line.request || line.raw}`,
      ].join(' ')
    }
    return [
      `${index + 1}. [未指定来源]`,
      '可根据请求在微信读书与 Library 中选择最合适的一处；先选一个来源验证，已有足够证据时停止，不要为了凑材料跨源重复搜索。',
      `请求：${line.request}`,
    ].join(' ')
  }).join('\n')
}

export const isStyleSkillTemplate = (skill: Pick<SkillTemplate, 'name' | 'description' | 'content'>) => {
  const name = skill.name.toLowerCase()
  const description = skill.description.toLowerCase()
  const content = skill.content.toLowerCase()
  return name === 'skill_veyr_default_style'
    || name.startsWith('skill_style_')
    || name.startsWith('skill_literary_')
    || description.includes('文风')
    || description.includes('style skill')
    || content.includes('【style skill】')
    || content.includes('[style skill]')
    || content.includes('【文风 skill】')
}

export const styleSkillDisplayName = (name: string) =>
  name
    .replace(/^skill_style_/u, '')
    .replace(/^skill_literary_/u, '')
    .replace(/^skill_/u, '')
    .replaceAll('_', ' ')
