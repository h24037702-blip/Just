import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import {
  callProviderChat,
  chooseProviderModel,
  resolveActiveLlmProvider,
  resolveLlmProviderById,
  type RuntimeLlmProvider,
} from '../_shared/llm-provider.ts'

type MemoryRow = {
  memory_id: string
  content: string
  status: string
  updated_at: string
}

type GroupRow = {
  id: string
  title: string
  summary: string
  title_source: string
  summary_source: string
  is_pinned: boolean
}

type AssignmentRow = {
  memory_id: string
  group_id: string | null
  assignment_source: string
  is_landmark: boolean
}

type PlannedNewGroup = {
  key: string
  title: string
  summary: string
}

type PlannedAssignment = {
  memoryId: string
  target: string
}

const DEFAULT_BATCH = 72
const MODEL_BATCH_LIMIT = 48
const MAX_EXISTING_GROUPS_IN_PROMPT = 80
const REVISIT_AUTO_UNASSIGNED_LIMIT = 8
const REVISIT_AUTO_UNASSIGNED_AFTER_MS = 24 * 60 * 60 * 1000
const AUTO_GROUP_TITLE_MAX_CHARS = 18

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

const json = (origin: string | null, body: unknown, status = 200) => new Response(
  JSON.stringify(body),
  {
    status,
    headers: {
      ...corsHeaders,
      'Access-Control-Allow-Origin': origin && isAllowedBrowserOrigin(origin)
        ? origin
        : PRIMARY_BROWSER_ORIGIN,
      'Content-Type': 'application/json',
    },
  },
)

const buildMemoryGroupClient = (
  url: string,
  apikey: string,
  authorization: string,
) => createClient(url, apikey, {
  global: { headers: { apikey, Authorization: authorization } },
})

type MemoryGroupClient = ReturnType<typeof buildMemoryGroupClient>

const normalizeTitle = (value: string) => {
  let title = value.trim().replace(/\s+/gu, ' ')
  while (title.startsWith('[') || title.startsWith('【')) title = title.slice(1).trimStart()
  while (title.endsWith(']') || title.endsWith('】')) title = title.slice(0, -1).trimEnd()
  return title.slice(0, 24)
}

const normalizeSummary = (value: string) => value.trim().replace(/\s+/gu, ' ').slice(0, 160)

const looksLikeStableGroupTitle = (value: string) => {
  const title = value.trim()
  if (title.length < 2 || title.length > AUTO_GROUP_TITLE_MAX_CHARS) return false
  if (/[\n。！？!?；;：:，,]/u.test(title)) return false
  if (title.includes('[') || title.includes(']') || title.includes('【') || title.includes('】')) return false
  if (/^(?:19|20)\d{2}[-/.年]/u.test(title)) return false
  if (/(?:待确认|这一轮|这句话|Veyr 对|咪咪说|当前 IF|模型时间)/u.test(title)) return false
  return true
}

const isSuspiciousAutoGroup = (group: GroupRow) =>
  group.title_source === 'auto'
  && !looksLikeStableGroupTitle(group.title)

const GROUPING_PROMPT = [
  'You are the memory-organization worker for Veyr. Organize long-term Memory into stable semantic groups.',
  'Return ONLY valid JSON with this shape:',
  '{"new_groups":[{"key":"g1","title":"语言与表达","summary":"语言习惯、措辞边界与长期表达偏好"}],"assignments":[{"memory_id":"uuid","target":"existing:uuid|new:g1|unassigned"}]}',
  '',
  'Core rules:',
  '- Memory entries are canonical facts. Grouping is only a sidecar directory and must never rewrite Memory text.',
  '- A group is a durable category, not a specific event, quote, date, sentence, person mention, or one-off topic.',
  '- Titles must be short noun phrases, normally 2-10 Chinese characters or similarly compact text; never copy a Memory sentence into a title.',
  '- Do not use bracket-tag chains, dates, status labels, or prose sentences as titles.',
  '- Do not group items merely because they repeatedly mention 咪咪, Veyr, Nerion, AI, or another common name. Group by what the memory is ABOUT.',
  '- Strongly respect explicit semantic tags already present inside Memory text, such as [格式], [工程], [考据], [来源], [语言习惯], [亲近], [创作].',
  '- Separate materially different concerns. For example, work habits, source/citation rules, language preferences, creative continuity, relationship/in-presence memories, engineering, and model/product behavior should not collapse into one relationship bucket.',
  '- Reuse an existing stable group when it fits. Existing manual groups are authoritative and may be reused but never renamed here.',
  '- Create a new group only when at least two candidate memories form a coherent durable category. Otherwise use unassigned.',
  '- Prefer a small number of meaningful groups over dozens of tiny event-specific groups, but avoid catch-all groups that swallow unrelated memories.',
  '- Summary is a compact scope description, not copied source prose. Keep it under 100 Chinese characters when possible.',
  '- Every candidate memory may appear at most once in assignments. If uncertain, use unassigned.',
].join('\n')

const parsePlan = (
  output: string,
  candidateIds: Set<string>,
  allowedExistingGroupIds: Set<string>,
): { newGroups: PlannedNewGroup[]; assignments: PlannedAssignment[] } => {
  const start = output.indexOf('{')
  const end = output.lastIndexOf('}')
  if (start < 0 || end < start) return { newGroups: [], assignments: [] }

  try {
    const parsed = JSON.parse(output.slice(start, end + 1)) as Record<string, unknown>
    const newGroupsRaw = Array.isArray(parsed.new_groups) ? parsed.new_groups : []
    const newGroups: PlannedNewGroup[] = []
    const seenKeys = new Set<string>()
    const seenTitles = new Set<string>()
    for (const item of newGroupsRaw) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const row = item as Record<string, unknown>
      const key = typeof row.key === 'string' ? row.key.trim().slice(0, 32) : ''
      const title = typeof row.title === 'string' ? normalizeTitle(row.title) : ''
      const summary = typeof row.summary === 'string' ? normalizeSummary(row.summary) : ''
      if (!key || !looksLikeStableGroupTitle(title) || !summary) continue
      const titleKey = title.toLowerCase()
      if (seenKeys.has(key) || seenTitles.has(titleKey)) continue
      seenKeys.add(key)
      seenTitles.add(titleKey)
      newGroups.push({ key, title, summary })
      if (newGroups.length >= 12) break
    }

    const validNewKeys = new Set(newGroups.map((group) => group.key))
    const assignmentsRaw = Array.isArray(parsed.assignments) ? parsed.assignments : []
    const assignments: PlannedAssignment[] = []
    const seenMemories = new Set<string>()
    for (const item of assignmentsRaw) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const row = item as Record<string, unknown>
      const memoryId = typeof row.memory_id === 'string' ? row.memory_id.trim() : ''
      const target = typeof row.target === 'string' ? row.target.trim() : ''
      if (!candidateIds.has(memoryId) || seenMemories.has(memoryId)) continue
      const validTarget = target === 'unassigned'
        || (target.startsWith('existing:') && allowedExistingGroupIds.has(target.slice('existing:'.length)))
        || (target.startsWith('new:') && validNewKeys.has(target.slice('new:'.length)))
      if (!validTarget) continue
      seenMemories.add(memoryId)
      assignments.push({ memoryId, target })
    }
    return { newGroups, assignments }
  } catch {
    return { newGroups: [], assignments: [] }
  }
}

const resolveMemoryWorker = async (
  client: MemoryGroupClient,
  userId: string,
): Promise<{ provider: RuntimeLlmProvider; modelId: string } | null> => {
  const { data: settings } = await client
    .from('user_settings')
    .select('memory_extract_model,default_model')
    .eq('user_id', userId)
    .maybeSingle()

  let provider = await resolveActiveLlmProvider(client, userId)
  let configuredRoleModel: string | null = null
  const { data: memoryRole } = await client
    .from('veyr_model_role_settings')
    .select('provider_id,model_id')
    .eq('user_id', userId)
    .eq('role', 'memory_extract')
    .maybeSingle()

  const memoryRoleRow = memoryRole as { provider_id?: string | null; model_id?: string | null } | null
  if (
    memoryRoleRow?.provider_id
    && typeof memoryRoleRow.model_id === 'string'
    && memoryRoleRow.model_id.trim()
  ) {
    const roleProvider = await resolveLlmProviderById(client, userId, memoryRoleRow.provider_id)
    if (roleProvider) {
      provider = roleProvider
      configuredRoleModel = memoryRoleRow.model_id.trim()
    }
  }
  if (!provider) return null

  const modelId = chooseProviderModel(
    provider,
    configuredRoleModel,
    typeof settings?.memory_extract_model === 'string' ? settings.memory_extract_model : null,
    provider.defaultModelId,
    typeof settings?.default_model === 'string' ? settings.default_model : null,
  )
  return modelId ? { provider, modelId } : null
}

const callGroupingModel = async ({
  provider,
  modelId,
  groups,
  memories,
}: {
  provider: RuntimeLlmProvider
  modelId: string
  groups: GroupRow[]
  memories: MemoryRow[]
}) => {
  const result = await callProviderChat({
    provider,
    modelId,
    temperature: 0.1,
    maxTokens: 1800,
    messages: [
      { role: 'system', content: GROUPING_PROMPT },
      {
        role: 'user',
        content: JSON.stringify({
          existing_groups: groups.map((group) => ({
            id: group.id,
            title: group.title,
            summary: group.summary,
            title_source: group.title_source,
          })),
          memories: memories.map((memory) => ({
            memory_id: memory.memory_id,
            content: memory.content,
            status: memory.status,
          })),
        }),
      },
    ],
  })
  if (result.error) return { error: result.error, status: result.status, content: '' }
  return { error: null, status: result.status, content: result.content }
}

serve(async (req) => {
  const origin = req.headers.get('origin')
  if (origin && !isAllowedBrowserOrigin(origin)) return json(origin, { error: '来源不允许' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, {
    status: 204,
    headers: { ...corsHeaders, 'Access-Control-Allow-Origin': origin ?? PRIMARY_BROWSER_ORIGIN },
  })
  if (req.method !== 'POST') return json(origin, { error: '只支持 POST' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const apikey = req.headers.get('apikey')
  const authorization = req.headers.get('authorization')
  if (!url || !apikey || !authorization) return json(origin, { error: '缺少身份令牌' }, 401)

  const client = buildMemoryGroupClient(url, apikey, authorization)
  const { data: auth, error: authError } = await client.auth.getUser()
  if (authError || !auth.user) return json(origin, { error: '身份令牌无效' }, 401)

  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const requestedLimit = typeof body.limit === 'number' && Number.isFinite(body.limit)
    ? Math.trunc(body.limit)
    : DEFAULT_BATCH
  const limit = Math.min(160, Math.max(20, requestedLimit))
  const action = body.action === 'reset_auto' ? 'reset_auto' : 'maintain'

  if (action === 'reset_auto') {
    // Rebuild only machine-owned structure. Manual assignments and user-pinned groups
    // are explicit user decisions and survive the reset.
    const { data: manualAssignments, error: manualError } = await client
      .from('veyr_memory_group_assignments')
      .select('group_id')
      .eq('user_id', auth.user.id)
      .eq('assignment_source', 'manual')
    if (manualError) return json(origin, { ok: false, error: manualError.message }, 503)

    const protectedGroupIds = new Set(
      ((manualAssignments ?? []) as Array<{ group_id: string | null }>)
        .map((row) => row.group_id)
        .filter((id): id is string => Boolean(id)),
    )
    const { data: pinnedGroups, error: pinnedError } = await client
      .from('veyr_memory_groups')
      .select('id')
      .eq('user_id', auth.user.id)
      .eq('is_deleted', false)
      .eq('is_pinned', true)
    if (pinnedError) return json(origin, { ok: false, error: pinnedError.message }, 503)
    for (const group of (pinnedGroups ?? []) as Array<{ id: string }>) protectedGroupIds.add(group.id)

    const { error: deleteAssignmentsError } = await client
      .from('veyr_memory_group_assignments')
      .delete()
      .eq('user_id', auth.user.id)
      .eq('assignment_source', 'auto')
    if (deleteAssignmentsError) {
      return json(origin, { ok: false, error: deleteAssignmentsError.message }, 503)
    }

    const { data: autoGroups, error: autoGroupsError } = await client
      .from('veyr_memory_groups')
      .select('id,title_source')
      .eq('user_id', auth.user.id)
      .eq('is_deleted', false)
      .eq('title_source', 'auto')
    if (autoGroupsError) return json(origin, { ok: false, error: autoGroupsError.message }, 503)

    let resetGroups = 0
    for (const group of (autoGroups ?? []) as Array<{ id: string; title_source: string }>) {
      if (protectedGroupIds.has(group.id)) continue
      const { error } = await client
        .from('veyr_memory_groups')
        .update({ is_deleted: true })
        .eq('user_id', auth.user.id)
        .eq('id', group.id)
        .eq('title_source', 'auto')
      if (!error) resetGroups += 1
    }

    return json(origin, {
      ok: true,
      action: 'reset_auto',
      reset_groups: resetGroups,
      preserved_manual_groups: protectedGroupIds.size,
    })
  }

  const [
    { data: unassignedRows, error: rowsError },
    { data: groupsData, error: groupsError },
    { data: assignmentsData, error: assignmentsError },
  ] = await Promise.all([
    client.rpc('veyr_memory_list_unassigned', {
      p_limit: limit,
      p_user_id: auth.user.id,
    }),
    client
      .from('veyr_memory_groups')
      .select('id,title,summary,title_source,summary_source,is_pinned')
      .eq('user_id', auth.user.id)
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false })
      .limit(240),
    client
      .from('veyr_memory_group_assignments')
      .select('memory_id,group_id,assignment_source,is_landmark')
      .eq('user_id', auth.user.id),
  ])

  if (rowsError || groupsError || assignmentsError) {
    return json(origin, {
      ok: false,
      error: rowsError?.message ?? groupsError?.message ?? assignmentsError?.message ?? '分组层尚未可用',
    }, 503)
  }

  const groups = (groupsData ?? []) as GroupRow[]
  const assignments = (assignmentsData ?? []) as AssignmentRow[]
  const suspiciousAutoGroupIds = new Set(
    groups
      .filter((group) => isSuspiciousAutoGroup(group))
      .map((group) => group.id),
  )

  const manualMemoryIds = new Set(
    assignments
      .filter((assignment) => assignment.assignment_source === 'manual')
      .map((assignment) => assignment.memory_id),
  )

  const repairMemoryIds = assignments
    .filter((assignment) =>
      assignment.assignment_source === 'auto'
      && Boolean(assignment.group_id)
      && suspiciousAutoGroupIds.has(assignment.group_id as string)
      && !manualMemoryIds.has(assignment.memory_id)
    )
    .map((assignment) => assignment.memory_id)
    .slice(0, limit)

  let repairRows: MemoryRow[] = []
  if (repairMemoryIds.length > 0) {
    const { data, error } = await client
      .from('memory_entries')
      .select('id,content,status,updated_at')
      .eq('user_id', auth.user.id)
      .eq('is_deleted', false)
      .is('valid_until', null)
      .in('id', repairMemoryIds)
    if (error) return json(origin, { ok: false, error: error.message }, 503)
    repairRows = (data ?? []).map((row) => ({
      memory_id: String(row.id),
      content: String(row.content),
      status: String(row.status),
      updated_at: String(row.updated_at),
    }))
  }

  const candidatesById = new Map<string, MemoryRow>()
  for (const row of [...repairRows, ...((unassignedRows ?? []) as MemoryRow[])]) {
    if (manualMemoryIds.has(row.memory_id)) continue
    candidatesById.set(row.memory_id, row)
  }

  // Model-unassigned is a review state, not a permanent tomb. When genuinely new
  // unassigned Memory exists, revisit a tiny stale sample so later related memories
  // can form a group without making every maintenance call re-read the same rows.
  if ((unassignedRows ?? []).length > 0 && candidatesById.size < MODEL_BATCH_LIMIT) {
    const revisitBefore = new Date(Date.now() - REVISIT_AUTO_UNASSIGNED_AFTER_MS).toISOString()
    const { data: revisitAssignments } = await client
      .from('veyr_memory_group_assignments')
      .select('memory_id,updated_at')
      .eq('user_id', auth.user.id)
      .eq('assignment_source', 'auto')
      .is('group_id', null)
      .lt('updated_at', revisitBefore)
      .order('updated_at', { ascending: true })
      .limit(REVISIT_AUTO_UNASSIGNED_LIMIT)
    const revisitIds = ((revisitAssignments ?? []) as Array<{ memory_id: string }>)
      .map((row) => row.memory_id)
      .filter((id) => !manualMemoryIds.has(id))
    if (revisitIds.length > 0) {
      const { data: revisitRows } = await client
        .from('memory_entries')
        .select('id,content,status,updated_at')
        .eq('user_id', auth.user.id)
        .eq('is_deleted', false)
        .is('valid_until', null)
        .in('id', revisitIds)
      for (const row of revisitRows ?? []) {
        candidatesById.set(String(row.id), {
          memory_id: String(row.id),
          content: String(row.content),
          status: String(row.status),
          updated_at: String(row.updated_at),
        })
      }
    }
  }

  const candidates = [...candidatesById.values()].slice(0, MODEL_BATCH_LIMIT)

  if (candidates.length === 0) {
    return json(origin, {
      ok: true,
      scanned: 0,
      attached: 0,
      created_groups: 0,
      repaired_groups: 0,
      grouped_memories: 0,
      remaining_in_batch: 0,
    })
  }

  const worker = await resolveMemoryWorker(client, auth.user.id)
  if (!worker) {
    return json(origin, {
      ok: false,
      error: '自动记忆组需要可用的记忆处理模型；请先配置 Memory Extract 模型。',
    }, 409)
  }

  const reusableGroups = groups
    .filter((group) => !suspiciousAutoGroupIds.has(group.id))
    .sort((left, right) =>
      Number(right.is_pinned) - Number(left.is_pinned)
      || Number(right.title_source === 'manual') - Number(left.title_source === 'manual'),
    )
    .slice(0, MAX_EXISTING_GROUPS_IN_PROMPT)
  const allowedExistingGroupIds = new Set(reusableGroups.map((group) => group.id))
  const modelResult = await callGroupingModel({
    provider: worker.provider,
    modelId: worker.modelId,
    groups: reusableGroups,
    memories: candidates,
  })
  if (modelResult.error) {
    return json(origin, { ok: false, error: modelResult.error }, modelResult.status || 502)
  }

  const candidateIds = new Set(candidates.map((memory) => memory.memory_id))
  const plan = parsePlan(modelResult.content, candidateIds, allowedExistingGroupIds)
  if (plan.assignments.length === 0) {
    return json(origin, {
      ok: false,
      error: '记忆处理模型没有返回可用的分组计划；本次未改动现有记忆。',
    }, 422)
  }

  const newGroupIdByKey = new Map<string, string>()
  const existingGroupIdByTitle = new Map(
    reusableGroups.map((group) => [group.title.trim().toLowerCase(), group.id] as const),
  )
  let created = 0
  for (const planned of plan.newGroups) {
    const assignmentCount = plan.assignments.filter((assignment) => assignment.target === 'new:' + planned.key).length
    if (assignmentCount < 2) continue
    const existingGroupId = existingGroupIdByTitle.get(planned.title.trim().toLowerCase())
    if (existingGroupId) {
      newGroupIdByKey.set(planned.key, existingGroupId)
      continue
    }
    const { data: group, error } = await client
      .from('veyr_memory_groups')
      .insert({
        user_id: auth.user.id,
        title: planned.title,
        summary: planned.summary,
        title_source: 'auto',
        summary_source: 'auto',
      })
      .select('id')
      .single()
    if (error || !group?.id) continue
    newGroupIdByKey.set(planned.key, String(group.id))
    created += 1
  }

  const assignmentByMemoryId = new Map(assignments.map((assignment) => [assignment.memory_id, assignment] as const))
  let attached = 0
  let leftUnassigned = 0

  for (const planned of plan.assignments) {
    if (manualMemoryIds.has(planned.memoryId)) continue
    const current = assignmentByMemoryId.get(planned.memoryId)
    if (current?.assignment_source === 'manual') continue

    let targetGroupId: string | null = null
    if (planned.target.startsWith('existing:')) {
      const id = planned.target.slice('existing:'.length)
      if (allowedExistingGroupIds.has(id)) targetGroupId = id
    } else if (planned.target.startsWith('new:')) {
      targetGroupId = newGroupIdByKey.get(planned.target.slice('new:'.length)) ?? null
    }

    if (!targetGroupId) {
      leftUnassigned += 1
      await client
        .from('veyr_memory_group_assignments')
        .upsert({
          user_id: auth.user.id,
          memory_id: planned.memoryId,
          group_id: null,
          assignment_source: 'auto',
          is_landmark: false,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'memory_id' })
      continue
    }

    const { error } = await client
      .from('veyr_memory_group_assignments')
      .upsert({
        user_id: auth.user.id,
        memory_id: planned.memoryId,
        group_id: targetGroupId,
        assignment_source: 'auto',
        is_landmark: current?.group_id === targetGroupId ? Boolean(current.is_landmark) : false,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'memory_id' })
    if (!error) attached += 1
  }

  const plannedMemoryIds = new Set(plan.assignments.map((assignment) => assignment.memoryId))
  for (const memory of candidates) {
    if (plannedMemoryIds.has(memory.memory_id) || manualMemoryIds.has(memory.memory_id)) continue
    leftUnassigned += 1
    await client
      .from('veyr_memory_group_assignments')
      .upsert({
        user_id: auth.user.id,
        memory_id: memory.memory_id,
        group_id: null,
        assignment_source: 'auto',
        is_landmark: false,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'memory_id' })
  }

  let repairedGroups = 0
  for (const group of groups) {
    if (group.title_source !== 'auto' || group.is_pinned) continue
    const { count } = await client
      .from('veyr_memory_group_assignments')
      .select('memory_id', { count: 'exact', head: true })
      .eq('user_id', auth.user.id)
      .eq('group_id', group.id)
    if ((count ?? 0) > 0) continue

    const { error } = await client
      .from('veyr_memory_groups')
      .update({ is_deleted: true })
      .eq('user_id', auth.user.id)
      .eq('id', group.id)
      .eq('title_source', 'auto')
      .eq('is_pinned', false)
    if (!error) repairedGroups += 1
  }

  return json(origin, {
    ok: true,
    scanned: candidates.length,
    attached,
    created_groups: created,
    repaired_groups: repairedGroups,
    grouped_memories: attached,
    remaining_in_batch: candidates.length >= MODEL_BATCH_LIMIT ? 1 : 0,
    has_more: candidates.length >= MODEL_BATCH_LIMIT,
    left_unassigned: leftUnassigned,
    processor: 'memory_extract',
  })
})
