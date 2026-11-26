import { supabase } from '../supabase/client'

export type SkillTemplate = {
  id: string
  name: string
  content: string
  version: number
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
    .select('id,name,content,version')
    .eq('category', 'scenario')
    .eq('active', true)
    .like('name', 'skill_%')
    .order('name', { ascending: true })
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    content: row.content,
    version: row.version,
  }))
}

export const publishSkillTemplate = async (input: {
  name: string
  content: string
  expectedActiveVersion?: number | null
}): Promise<SkillTemplate> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const name = normalizeSkillName(input.name)
  const content = input.content.trim()
  if (!content) throw new Error('Skill 内容不能为空')
  const { data, error } = await supabase.rpc('prompt_template_publish', {
    p_name: name,
    p_category: 'scenario',
    p_content: content,
    p_expected_active_version: input.expectedActiveVersion ?? undefined,
  })
  if (error || !data) throw error ?? new Error('Skill 发布失败')
  return {
    id: data.id,
    name: data.name,
    content: data.content,
    version: data.version,
  }
}

export const setSessionSkillPromptNames = async (
  sessionId: string,
  skillNames: string[],
): Promise<string[]> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  // Additive Veyr RPC may not exist in older generated database.types yet.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_set_session_skills', {
    p_session_id: sessionId,
    p_skill_names: skillNames,
  })
  if (error) throw error
  return Array.isArray(data) ? data.filter((value): value is string => typeof value === 'string') : []
}
