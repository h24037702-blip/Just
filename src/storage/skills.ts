import { supabase } from '../supabase/client'
import { deriveSkillDescription, normalizeTurnSkillPolicy, type TurnSkillPolicy } from '../lib/autonomousSkills'
import {
  LITERARY_FORGE_SKILL_CONTENT,
  LITERARY_FORGE_SKILL_DESCRIPTION,
  LITERARY_FORGE_SKILL_NAME,
} from '../lib/literaryStyleForge'

export type SkillTemplate = {
  id: string
  name: string
  description: string
  content: string
  version: number
}

export type SkillTemplateVersion = SkillTemplate & {
  active: boolean
}

const normalizeSkillName = (raw: string) => {
  const normalized = raw.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
  const name = normalized.startsWith('skill_') ? normalized : `skill_${normalized}`
  if (!/^skill_[a-z0-9_]+$/.test(name)) throw new Error('Skill 名称只能使用字母、数字和下划线')
  return name
}

export const listSkillTemplates = async (): Promise<SkillTemplate[]> => {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('prompt_templates')
    .select('id,name,description,content,version')
    .eq('category', 'scenario')
    .eq('active', true)
    .like('name', 'skill_%')
    .order('name', { ascending: true })
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description.trim() || deriveSkillDescription(row.name, row.content),
    content: row.content,
    version: row.version,
  }))
}

export const listSkillTemplateVersions = async (name: string): Promise<SkillTemplateVersion[]> => {
  if (!supabase || !/^skill_[a-z0-9_]+$/u.test(name)) return []
  const { data, error } = await supabase
    .from('prompt_templates')
    .select('id,name,description,content,version,active')
    .eq('name', name)
    .eq('category', 'scenario')
    .order('version', { ascending: false })
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description.trim() || deriveSkillDescription(row.name, row.content),
    content: row.content,
    version: row.version,
    active: row.active === true,
  }))
}

export const publishSkillTemplate = async (input: {
  name: string
  description?: string
  content: string
  expectedActiveVersion?: number | null
}): Promise<SkillTemplate> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const name = normalizeSkillName(input.name)
  const content = input.content.trim()
  if (!content) throw new Error('Skill 内容不能为空')
  const description = input.description?.trim() || deriveSkillDescription(name, content)
  const { data, error } = await supabase.rpc('veyr_skill_publish', {
    p_name: name,
    p_description: description,
    p_content: content,
    p_expected_active_version: input.expectedActiveVersion ?? undefined,
  })
  if (error || !data) throw error ?? new Error('Skill 发布失败')
  return {
    id: data.id,
    name: data.name,
    description: data.description.trim() || deriveSkillDescription(data.name, data.content),
    content: data.content,
    version: data.version,
  }
}


export const ensureLiteraryForgeSkill = async (): Promise<SkillTemplate | null> => {
  if (!supabase) return null
  const existing = await readSkillTemplate(LITERARY_FORGE_SKILL_NAME)
  if (existing) return existing
  try {
    return await publishSkillTemplate({
      name: LITERARY_FORGE_SKILL_NAME,
      description: LITERARY_FORGE_SKILL_DESCRIPTION,
      content: LITERARY_FORGE_SKILL_CONTENT,
    })
  } catch (error) {
    // Another tab may have created it between the read and publish.
    const raced = await readSkillTemplate(LITERARY_FORGE_SKILL_NAME)
    if (raced) return raced
    throw error
  }
}

export const retireSkillTemplate = async (
  name: string,
  expectedActiveVersion: number,
): Promise<{ name: string; retiredVersion: number; unboundSessions: number }> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const normalizedName = normalizeSkillName(name)
  const { data, error } = await supabase.rpc('veyr_skill_retire', {
    p_name: normalizedName,
    p_expected_active_version: expectedActiveVersion,
  })
  if (error) throw error
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Skill 删除结果无效')
  }
  const row = data as Record<string, unknown>
  return {
    name: typeof row.name === 'string' ? row.name : normalizedName,
    retiredVersion: typeof row.retired_version === 'number' ? row.retired_version : expectedActiveVersion,
    unboundSessions: typeof row.unbound_sessions === 'number' ? row.unbound_sessions : 0,
  }
}

export const setSessionSkillPolicy = async (
  sessionId: string,
  requiredNames: string[],
  optionalNames: string[],
): Promise<TurnSkillPolicy> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const normalized = normalizeTurnSkillPolicy(requiredNames, optionalNames)
  const { data, error } = await supabase.rpc('veyr_set_session_skill_policy', {
    p_session_id: sessionId,
    p_required_names: normalized.required,
    p_optional_names: normalized.optional,
  })
  if (error) throw error
  if (!data || typeof data !== 'object' || Array.isArray(data)) return normalized
  const row = data as Record<string, unknown>
  return normalizeTurnSkillPolicy(
    Array.isArray(row.required) ? row.required.filter((value): value is string => typeof value === 'string') : [],
    Array.isArray(row.optional) ? row.optional.filter((value): value is string => typeof value === 'string') : [],
  )
}

export const readSkillTemplate = async (name: string): Promise<SkillTemplate | null> => {
  if (!supabase || !/^skill_[a-z0-9_]+$/u.test(name)) return null
  const { data, error } = await supabase
    .from('prompt_templates')
    .select('id,name,description,content,version')
    .eq('name', name)
    .eq('category', 'scenario')
    .eq('active', true)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return {
    id: data.id,
    name: data.name,
    description: data.description.trim() || deriveSkillDescription(data.name, data.content),
    content: data.content,
    version: data.version,
  }
}
