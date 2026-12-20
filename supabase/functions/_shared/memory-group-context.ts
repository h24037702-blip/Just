import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

/* eslint-disable @typescript-eslint/no-explicit-any */
// Edge functions use service clients with runtime schemas; this helper narrows only
// the rows it actually consumes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MemoryContextClient = SupabaseClient<any, 'public', 'public', any, any>
/* eslint-enable @typescript-eslint/no-explicit-any */

type RecentGroupRow = {
  group_id: string
  group_title: string
  group_summary: string
  is_pinned: boolean
  pin_order: number
  group_updated_at: string
  memory_id: string
  content: string
  memory_updated_at: string
}

type RecentGroup = {
  id: string
  title: string
  isPinned: boolean
  pinOrder: number
  updatedAt: string
  contents: string[]
}

export type RecentGroupMemoryContextOptions = {
  groupLimit?: number
  memoryLimitPerGroup?: number
  maxChars?: number
  fallbackMemoryLimit?: number
}

const formatGroups = (rows: RecentGroupRow[], maxChars: number) => {
  const groupMap = new Map<string, RecentGroup>()
  for (const row of rows) {
    const group = groupMap.get(row.group_id) ?? {
      id: row.group_id,
      title: row.group_title,
      isPinned: row.is_pinned,
      pinOrder: row.pin_order,
      updatedAt: row.group_updated_at,
      contents: [],
    }
    group.contents.push(row.content)
    groupMap.set(row.group_id, group)
  }

  const ordered = [...groupMap.values()].sort((left, right) =>
    Number(right.isPinned) - Number(left.isPinned)
    || left.pinOrder - right.pinOrder
    || right.updatedAt.localeCompare(left.updatedAt),
  )

  const pinnedBlocks: string[] = []
  const recentBlocks: string[] = []
  for (const group of ordered) {
    const header = group.isPinned
      ? `【常驻记忆组：${group.title}】`
      : `【最近记忆组：${group.title}】`
    const block = `${header}\n${group.contents.map((content) => `- ${content}`).join('\n')}`
    if (group.isPinned) pinnedBlocks.push(block)
    else recentBlocks.push(block)
  }

  // Pinned groups are resident facts by definition. The normal budget applies only
  // to the recency tail so a newly-active group cannot push resident groups out.
  const selected = [...pinnedBlocks]
  let used = selected.join('\n\n').length
  for (const block of recentBlocks) {
    const cost = (selected.length > 0 ? 2 : 0) + block.length
    if (used + cost > maxChars) {
      if (selected.length === 0) {
        selected.push(`${block.slice(0, Math.max(1, maxChars - 1))}…`)
      }
      break
    }
    selected.push(block)
    used += cost
  }
  return selected.join('\n\n')
}

export const buildRecentGroupMemoryContext = async (
  client: MemoryContextClient,
  userId: string,
  {
    groupLimit = 12,
    memoryLimitPerGroup = 4,
    maxChars = 6000,
    fallbackMemoryLimit = 10,
  }: RecentGroupMemoryContextOptions = {},
) => {
  try {
    const { data, error } = await client.rpc('veyr_memory_recent_group_context', {
      p_status: 'confirmed',
      p_group_limit: groupLimit,
      p_memory_limit_per_group: memoryLimitPerGroup,
      p_user_id: userId,
    })
    if (!error && Array.isArray(data) && data.length > 0) {
      const formatted = formatGroups(data as RecentGroupRow[], maxChars)
      if (formatted) return formatted
    }
  } catch (error) {
    console.warn('[memory-group-context] grouped context unavailable; using confirmed fallback', {
      error: error instanceof Error ? error.message : String(error),
    })
  }

  // Degradation path for pre-migration deployments or a temporary grouping failure.
  const { data: fallback } = await client
    .from('memory_entries')
    .select('content')
    .eq('user_id', userId)
    .eq('status', 'confirmed')
    .eq('is_deleted', false)
    .is('valid_until', null)
    .order('updated_at', { ascending: false })
    .limit(fallbackMemoryLimit)

  return (fallback ?? [])
    .map((row: { content: string }) => `- ${row.content}`)
    .join('\n')
    .slice(0, maxChars)
}
