import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'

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
}

const ATTACH_THRESHOLD = 0.34
const ATTACH_MARGIN = 0.08
const CLUSTER_THRESHOLD = 0.30
const DEFAULT_BATCH = 120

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

const normalize = (value: string) =>
  value.trim().toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, '')

const bigrams = (value: string) => {
  if (value.length < 2) return value ? [value] : []
  const result: string[] = []
  for (let index = 0; index < value.length - 1; index += 1) {
    result.push(value.slice(index, index + 2))
  }
  return result
}

const tokens = (value: string) => {
  const compact = normalize(value)
  if (!compact) return new Set<string>()
  if (/[\u3400-\u9fff]/u.test(compact)) return new Set(bigrams(compact))
  const words = value.toLowerCase()
    .split(/\s+/u)
    .map((word) => word.replace(/[\p{P}\p{S}]+/gu, ''))
    .filter(Boolean)
  return new Set(words.length > 0 ? words : bigrams(compact))
}

const evidence = (left: string, right: string) => {
  const a = tokens(left)
  const b = tokens(right)
  if (a.size === 0 || b.size === 0) return { score: 0, shared: 0 }
  let shared = 0
  for (const token of a) if (b.has(token)) shared += 1
  const union = a.size + b.size - shared
  const jaccard = union > 0 ? shared / union : 0
  return {
    score: Math.max(jaccard, Math.min(0.42, shared * 0.07)),
    shared,
  }
}

const doorplate = (items: string[]) => {
  const representative = [...items].sort((a, b) => b.length - a.length)[0] ?? '相关记忆'
  const firstSentence = representative
    .split(/[。！？!?\n]/u)
    .map((part) => part.trim())
    .find(Boolean) ?? representative
  return {
    title: firstSentence.length > 42 ? `${firstSentence.slice(0, 41)}…` : firstSentence,
    summary: items.slice(0, 2).join('；').slice(0, 180),
  }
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

  const client = createClient(url, apikey, {
    global: { headers: { apikey, Authorization: authorization } },
  })
  const { data: auth, error: authError } = await client.auth.getUser()
  if (authError || !auth.user) return json(origin, { error: '身份令牌无效' }, 401)

  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const requestedLimit = typeof body.limit === 'number' && Number.isFinite(body.limit)
    ? Math.trunc(body.limit)
    : DEFAULT_BATCH
  const limit = Math.min(240, Math.max(20, requestedLimit))

  const [{ data: rows, error: rowsError }, { data: groups, error: groupsError }] = await Promise.all([
    client.rpc('veyr_memory_list_unassigned', {
      p_limit: limit,
      p_user_id: auth.user.id,
    }),
    client
      .from('veyr_memory_groups')
      .select('id,title,summary')
      .eq('user_id', auth.user.id)
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false })
      .limit(240),
  ])

  if (rowsError || groupsError) {
    return json(origin, {
      ok: false,
      error: rowsError?.message ?? groupsError?.message ?? '分组层尚未可用',
    }, 503)
  }

  const memories = (rows ?? []) as MemoryRow[]
  const availableGroups = ((groups ?? []) as GroupRow[]).map((group) => ({
    ...group,
    doorplate: `${group.title}\n${group.summary}`.trim(),
  }))

  const assigned = new Set<string>()
  const unresolved: MemoryRow[] = []
  let attached = 0
  let created = 0

  for (const memory of memories) {
    const scores = availableGroups
      .map((group) => ({ group, ...evidence(memory.content, group.doorplate) }))
      .sort((a, b) => b.score - a.score)
    const best = scores[0]
    const second = scores[1]
    if (
      best
      && best.score >= ATTACH_THRESHOLD
      && best.score - (second?.score ?? 0) >= ATTACH_MARGIN
    ) {
      const { error } = await client
        .from('veyr_memory_group_assignments')
        .insert({
          user_id: auth.user.id,
          memory_id: memory.memory_id,
          group_id: best.group.id,
          assignment_source: 'auto',
        })
      if (!error) {
        assigned.add(memory.memory_id)
        attached += 1
        continue
      }
    }
    unresolved.push(memory)
  }

  const consumed = new Set<string>()
  for (const seed of unresolved) {
    if (assigned.has(seed.memory_id) || consumed.has(seed.memory_id)) continue
    const cluster = [seed]
    for (const candidate of unresolved) {
      if (
        candidate.memory_id === seed.memory_id
        || assigned.has(candidate.memory_id)
        || consumed.has(candidate.memory_id)
      ) continue
      const match = evidence(seed.content, candidate.content)
      if (
        match.score >= CLUSTER_THRESHOLD
        && (match.shared >= 3 || match.score >= ATTACH_THRESHOLD)
      ) {
        cluster.push(candidate)
      }
    }
    if (cluster.length < 2) continue

    const label = doorplate(cluster.map((item) => item.content))
    const { data: group, error: groupError } = await client
      .from('veyr_memory_groups')
      .insert({
        user_id: auth.user.id,
        title: label.title,
        summary: label.summary,
        title_source: 'auto',
        summary_source: 'auto',
      })
      .select('id,title,summary')
      .single()
    if (groupError || !group) continue

    const { error: assignmentError } = await client
      .from('veyr_memory_group_assignments')
      .insert(cluster.map((item) => ({
        user_id: auth.user.id,
        memory_id: item.memory_id,
        group_id: group.id,
        assignment_source: 'auto',
      })))
    if (assignmentError) {
      await client
        .from('veyr_memory_groups')
        .update({ is_deleted: true })
        .eq('user_id', auth.user.id)
        .eq('id', group.id)
      continue
    }

    cluster.forEach((item) => {
      consumed.add(item.memory_id)
      assigned.add(item.memory_id)
    })
    availableGroups.push({
      id: group.id,
      title: group.title,
      summary: group.summary,
      doorplate: `${group.title}\n${group.summary}`.trim(),
    })
    created += 1
  }

  return json(origin, {
    ok: true,
    scanned: memories.length,
    attached,
    created_groups: created,
    grouped_memories: assigned.size,
    remaining_in_batch: memories.length - assigned.size,
  })
})
