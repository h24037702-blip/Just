import { readAllPages } from '../lib/pagedRows'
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
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => client
    .from('veyr_memory_groups')
    .select('id,user_id,title,summary,title_source,summary_source,is_pinned,pin_order,is_deleted,created_at,updated_at', includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .order('is_pinned', { ascending: false })
    .order('pin_order', { ascending: true })
    .order('updated_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to), { key: row => row.id })
  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    title: row.title,
    summary: row.summary,
    titleSource: row.title_source === 'manual' ? 'manual' : 'auto',
    summarySource: row.summary_source === 'manual' ? 'manual' : 'auto',
    isPinned: row.is_pinned,
    pinOrder: row.pin_order,
    isDeleted: row.is_deleted,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

export const listMemoryGroupAssignments = async (): Promise<MemoryGroupAssignment[]> => {
  if (!supabase) return []
  const userId = await requireUserId()
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => client
    .from('veyr_memory_group_assignments')
    .select('memory_id,user_id,group_id,assignment_source,is_landmark,created_at,updated_at', includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .order('memory_id', { ascending: true })
    .range(from, to), { key: row => row.memory_id })
  return (data ?? []).map((row) => ({
    memoryId: row.memory_id,
    userId: row.user_id,
    groupId: row.group_id,
    assignmentSource: row.assignment_source === 'manual' ? 'manual' : 'auto',
    isLandmark: row.is_landmark,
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
      is_landmark: false,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'memory_id' })
  if (error) throw error
}


export const setMemoryGroupLandmark = async (
  memoryId: string,
  isLandmark: boolean,
): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const userId = await requireUserId()
  const { data: assignment, error: assignmentError } = await supabase
    .from('veyr_memory_group_assignments')
    .select('memory_id,group_id')
    .eq('user_id', userId)
    .eq('memory_id', memoryId)
    .maybeSingle()
  if (assignmentError) throw assignmentError
  if (!assignment?.group_id) throw new Error('只有已分组的 Memory 可以设为 Landmark')

  const { error } = await supabase
    .from('veyr_memory_group_assignments')
    .update({
      is_landmark: isLandmark,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('memory_id', memoryId)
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


export type MemoryGroupMaintenanceResult = {
  ok: boolean
  action?: 'reset_auto' | 'maintain'
  scanned?: number
  attached?: number
  created_groups?: number
  repaired_groups?: number
  grouped_memories?: number
  remaining_in_batch?: number
  has_more?: boolean
  left_unassigned?: number
  reset_groups?: number
  preserved_manual_groups?: number
}

const callMemoryGroupMaintenance = async (
  body: Record<string, unknown>,
): Promise<MemoryGroupMaintenanceResult> => {
  if (!supabase) return { ok: false }
  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData.session?.access_token
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
  if (!accessToken || !anonKey || !baseUrl) return { ok: false }

  const response = await fetch(`${baseUrl}/functions/v1/memory-group-maintenance`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null) as (MemoryGroupMaintenanceResult & { error?: unknown }) | null
  if (!response.ok) {
    const message = typeof payload?.error === 'string'
      ? payload.error
      : `自动记忆分组维护失败（HTTP ${response.status}）`
    throw new Error(message)
  }
  return payload ?? { ok: true }
}

export const runMemoryGroupMaintenance = async (limit = 120): Promise<MemoryGroupMaintenanceResult> =>
  callMemoryGroupMaintenance({ limit })

export const rebuildAutomaticMemoryGroups = async ({
  limit = 120,
  maxBatches = 100,
  onProgress,
}: {
  limit?: number
  maxBatches?: number
  onProgress?: (progress: { batches: number; scanned: number; createdGroups: number }) => void
} = {}): Promise<{ batches: number; scanned: number; createdGroups: number; resetGroups: number; incomplete: boolean }> => {
  const reset = await callMemoryGroupMaintenance({ action: 'reset_auto' })
  let batches = 0
  let scanned = 0
  let createdGroups = 0
  let hasMore = false

  while (batches < maxBatches) {
    const result = await runMemoryGroupMaintenance(limit)
    const batchScanned = result.scanned ?? 0
    scanned += batchScanned
    createdGroups += result.created_groups ?? 0
    batches += 1
    onProgress?.({ batches, scanned, createdGroups })
    hasMore = result.has_more === true
    if (batchScanned === 0 || !hasMore) break
  }

  return {
    batches,
    scanned,
    createdGroups,
    resetGroups: reset.reset_groups ?? 0,
    incomplete: hasMore,
  }
}


export const setMemoryGroupPinned = async (
  groupId: string,
  isPinned: boolean,
): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const userId = await requireUserId()
  const { error } = await supabase
    .from('veyr_memory_groups')
    .update({
      is_pinned: isPinned,
      updated_at: new Date().toISOString(),
    })
    .eq('id', groupId)
    .eq('user_id', userId)
    .eq('is_deleted', false)
  if (error) throw error
}

export type RecentMemoryGroupContextOptions = {
  maxChars?: number
  groupLimit?: number
  memoryLimitPerGroup?: number
}

export const buildRecentMemoryGroupContext = async ({
  maxChars = 6000,
  groupLimit = 12,
  memoryLimitPerGroup = 4,
}: RecentMemoryGroupContextOptions = {}): Promise<string> => {
  if (!supabase) return ''
  const userId = await requireUserId()
  const { data, error } = await supabase.rpc('veyr_memory_recent_group_context', {
    p_status: 'confirmed',
    p_group_limit: groupLimit,
    p_memory_limit_per_group: memoryLimitPerGroup,
    p_user_id: userId,
  })
  if (error) throw error
  const rows = data ?? []
  if (rows.length === 0) return ''

  const groups = new Map<string, {
    title: string
    isPinned: boolean
    updatedAt: string
    contents: string[]
  }>()
  for (const row of rows) {
    const current = groups.get(row.group_id) ?? {
      title: row.group_title,
      isPinned: row.is_pinned,
      updatedAt: row.group_updated_at,
      contents: [],
    }
    current.contents.push(row.content)
    groups.set(row.group_id, current)
  }

  const ordered = [...groups.values()].sort((left, right) =>
    Number(right.isPinned) - Number(left.isPinned)
    || right.updatedAt.localeCompare(left.updatedAt),
  )

  const blocks = ordered.map((group) => {
    const header = group.isPinned
      ? `【常驻记忆组：${group.title}】`
      : `【最近记忆组：${group.title}】`
    return `${header}\n${group.contents.map((content) => `- ${content}`).join('\n')}`
  })

  const pinnedBlocks = ordered
    .map((group, index) => ({ group, block: blocks[index] }))
    .filter((item) => item.group.isPinned)
    .map((item) => item.block)
  const recentBlocks = ordered
    .map((group, index) => ({ group, block: blocks[index] }))
    .filter((item) => !item.group.isPinned)
    .map((item) => item.block)

  const selected = [...pinnedBlocks]
  let used = selected.join('\n\n').length
  for (const block of recentBlocks) {
    const nextCost = (selected.length > 0 ? 2 : 0) + block.length
    if (used + nextCost > maxChars) {
      if (selected.length === 0) {
        selected.push(`${block.slice(0, Math.max(1, maxChars - 1))}…`)
      }
      break
    }
    selected.push(block)
    used += nextCost
  }

  return selected.join('\n\n')
}
