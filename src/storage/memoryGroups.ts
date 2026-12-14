import { supabase } from '../supabase/client'
import type { MemoryGroup, MemoryGroupAssignment } from '../types'

const requireUserId = async () => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) throw error ?? new Error('登录状态异常')
  return data.user.id
}

export const listMemoryGroups = async (): Promise<MemoryGroup[]> => {
  if (!supabase) return []
  const userId = await requireUserId()
  const { data, error } = await supabase
    .from('veyr_memory_groups')
    .select('id,user_id,title,summary,title_source,summary_source,is_deleted,created_at,updated_at')
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    title: row.title,
    summary: row.summary,
    titleSource: row.title_source === 'manual' ? 'manual' : 'auto',
    summarySource: row.summary_source === 'manual' ? 'manual' : 'auto',
    isDeleted: row.is_deleted,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

export const listMemoryGroupAssignments = async (): Promise<MemoryGroupAssignment[]> => {
  if (!supabase) return []
  const userId = await requireUserId()
  const { data, error } = await supabase
    .from('veyr_memory_group_assignments')
    .select('memory_id,user_id,group_id,assignment_source,created_at,updated_at')
    .eq('user_id', userId)
  if (error) throw error
  return (data ?? []).map((row) => ({
    memoryId: row.memory_id,
    userId: row.user_id,
    groupId: row.group_id,
    assignmentSource: row.assignment_source === 'manual' ? 'manual' : 'auto',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

export const setMemoryGroupAssignment = async (
  memoryId: string,
  groupId: string | null,
): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const userId = await requireUserId()

  if (groupId) {
    const { data: group, error: groupError } = await supabase
      .from('veyr_memory_groups')
      .select('id')
      .eq('id', groupId)
      .eq('user_id', userId)
      .eq('is_deleted', false)
      .maybeSingle()
    if (groupError) throw groupError
    if (!group) throw new Error('目标记忆组不存在')
  }

  const { error } = await supabase
    .from('veyr_memory_group_assignments')
    .upsert({
      user_id: userId,
      memory_id: memoryId,
      group_id: groupId,
      assignment_source: 'manual',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'memory_id' })
  if (error) throw error
}

export const renameMemoryGroup = async (
  groupId: string,
  title: string,
): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const userId = await requireUserId()
  const trimmed = title.trim()
  if (!trimmed) throw new Error('组名不能为空')
  const { error } = await supabase
    .from('veyr_memory_groups')
    .update({
      title: trimmed,
      title_source: 'manual',
      updated_at: new Date().toISOString(),
    })
    .eq('id', groupId)
    .eq('user_id', userId)
    .eq('is_deleted', false)
  if (error) throw error
}


export const runMemoryGroupMaintenance = async (limit = 120): Promise<void> => {
  if (!supabase) return
  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData.session?.access_token
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
  if (!accessToken || !anonKey || !baseUrl) return

  const response = await fetch(`${baseUrl}/functions/v1/memory-group-maintenance`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ limit }),
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: unknown } | null
    const message = typeof payload?.error === 'string'
      ? payload.error
      : `自动记忆分组维护失败（HTTP ${response.status}）`
    throw new Error(message)
  }
}
