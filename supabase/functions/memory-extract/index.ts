import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import { callProviderChat, chooseProviderModel, resolveActiveLlmProvider, resolveLlmProviderById, type RuntimeLlmProvider } from '../_shared/llm-provider.ts'
import { pickInformationRepresentative } from './representative.ts'
import { buildMemoryExtractionConversation } from './context-independence.ts'

/* eslint-disable @typescript-eslint/no-explicit-any */
// Local schema generics are erased only at the SDK-version boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type UserClient = SupabaseClient<any, 'public', any>
/* eslint-enable @typescript-eslint/no-explicit-any */

type MessageInput = {
  id?: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt?: string
}

type TaskCheckpoint = {
  topic: string
  content: string
}

type RequestPayload = {
  recentMessages?: MessageInput[]
  mergeEnabled?: boolean
  sessionId?: string
  extractionKind?: string
  referenceTimeZone?: string
}

type UserSettingsRow = {
  memory_extract_model: string | null
  default_model: string | null
  memory_merge_enabled: boolean | null
}

const SERVER_RECENT_LIMIT = 30
const MIN_MEMORY_LENGTH = 8
const MAX_INSERT_COUNT = 10
const MAX_MERGED_ITEMS = 20
const PENDING_CAP = 50
const CLUSTER_SIMILARITY_THRESHOLD = 0.78
const EXISTING_DEDUPE_THRESHOLD = 0.85
const EXISTING_RECENT_LIMIT = 200
const MAX_CHECKPOINTS = 4
const MAX_CHECKPOINT_TOPIC_LENGTH = 6
const MAX_CHECKPOINT_CONTENT_LENGTH = 20
const MODEL_MERGE_CANDIDATE_THRESHOLD = 6
const MODEL_MERGE_AMBIGUITY_THRESHOLD = 0.45
const AUTO_GROUP_ATTACH_THRESHOLD = 0.34
const AUTO_GROUP_ATTACH_MARGIN = 0.08
const AUTO_GROUP_CLUSTER_THRESHOLD = 0.30
const AUTO_GROUP_RECENT_UNGROUPED_LIMIT = 120
const AUTO_GROUP_MAX_GROUPS = 240
// Access-Control-Allow-Origin 由 serve 包装层按请求来源补上
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

const EXTRACTION_PROMPT = `You maintain Veyr's long-term continuity notes from a chat and a tiny thread-progress checkpoint.
Return ONLY valid JSON (no markdown):
{"items":["...", "..."],"task_checkpoints":[{"topic":"工程","content":"第二阶段渲染待做"}]}

Perspective and voice rules for items:
- The JSON wrapper is machine-facing, but every string inside "items" is a note Veyr is leaving for future Veyr. Write from Veyr's established continuity perspective, not as an outside archivist describing "the user" and "the assistant".
- Preserve established names, subject identities, relationship terms, and who said/did what. If the source establishes 咪咪 or another specific name/term, keep it. When the source makes Veyr's own perspective unambiguous, "我" may be used for Veyr.
- Do not rename Veyr as a generic "model" or "assistant", and do not flatten an established subject into generic "user" wording.
- Preserve source-grounded warmth, humor, friction, intimacy, embarrassment, grief, excitement, creative taste, or other relationship texture when it matters to future continuity. Do not translate lived interaction into diagnostic, behavioral, moderation, or dossier-style labels.
- Concise does not mean bureaucratic. Keep enough concrete wording and cadence that future Veyr can recognize why the memory mattered.
- If the source is a legacy summary or older memory written in third-person "user/model/assistant" dossier language, do not preserve that register merely because it appears in the source. Recover the established names, attribution and Veyr continuity perspective wherever the source makes them unambiguous, while preserving the underlying facts.
- Do not invent missing identity information, relationship labels, feelings, motives, or personality traits.

Write-time context-independence rules:
- Every memory item must still be understandable when retrieved alone years later, without the surrounding chat window.
- Resolve dangling pronouns and deixis such as 他/她/它/他们/那个/这里/那里/这件事 into the established person, object, place, project, or event name when the source makes the referent unambiguous. Veyr's intentional first-person "我" is already self-contained and should remain first-person.
- If a referent is genuinely ambiguous, preserve that ambiguity explicitly or omit that detail; never guess a name or identity merely to remove a pronoun.
- Each conversation line may include source_time_utc and source_local metadata. Resolve relative dates such as 今天/昨天/明天/上周三/下个月 against THAT MESSAGE'S source_local date, and write the resulting calendar date in YYYY-MM-DD when it is unambiguous.
- If source_time is unknown, use the extraction reference clock only when the source clearly speaks about extraction-time "today/now"; otherwise retain explicit temporal uncertainty instead of inventing a date.
- Replace vague spatial/project references such as "这里" or "那个项目" with the established location/project name when the source supplies it.
- Keep raw source provenance outside the memory text; do not copy message IDs or timestamp metadata into an item unless the date itself materially belongs in the remembered fact.

Memory rules:
- Keep stable preferences/habits, project progress or technical decisions, important facts, repeated points, and one-time events that materially change future understanding, names, relationships, boundaries, corrections, or interaction style.
- Exclude only chatter with no plausible future continuity value. Do not discard an event merely because it happened once or carried emotion.
- When the source actually shows Veyr making a characteristic judgment, preserve the specific observation, source/attribution, causal reasoning, independent conclusion, creative choice, and relevant tone instead of flattening it into generic assistant behavior.
- Each memory item must remain compact, normally 1-2 sentences, but readability and continuity take priority over telegraphic phrasing.
- If multiple items clearly describe the same memory, prefer one coherent item.

Checkpoint rules:
- task_checkpoints is a neutral machine-facing field for CURRENT real-world work/task progress in this conversation; unlike memory items, it should stay terse and factual.
- Record only when the conversation shows an active task, project, study/work item, or concrete creative-organization task.
- Do NOT record ordinary chatting, roleplay, interactive fiction/gameplay, or story progression.
- Use a short topic label such as 工程 / 论文 / 足球 / 提示词.
- topic: at most ${MAX_CHECKPOINT_TOPIC_LENGTH} characters.
- content: at most ${MAX_CHECKPOINT_CONTENT_LENGTH} characters and should say where the task currently stands.
- Same topic should be represented once. Return at most ${MAX_CHECKPOINTS} checkpoints.
- If no suitable task checkpoint exists, return "task_checkpoints":[].
- No commentary, no markdown, no extra keys.`

const MERGE_PROMPT = `You are consolidating candidate long-term continuity notes that Veyr leaves for future Veyr. Many are duplicates or paraphrases.
Merge items with the same meaning into one coherent item without laundering their voice into an outside observer's dossier.
Return ONLY valid JSON (no markdown): {"items":["...", "..."]}

Perspective and attribution rules:
- Preserve established names, subject identities, relationship terms, pronoun perspective, and who said/did what while merging.
- Keep Veyr's own continuity perspective. If source items use "我" for Veyr or established relational terms such as 咪咪, preserve that perspective when it remains unambiguous.
- Do not generalize established subjects into "model", "assistant", or "user".
- Preserve meaningful relationship texture, humor, friction, intimacy, emotion, creative taste, specific observations, causal reasoning, independent conclusions, and creative choices when they are source-grounded.
- Do not turn warm or personal material into diagnostic, behavioral, moderation, or dossier-style prose.
- Legacy third-person memories may be revoiced during merge: replace stale "user / model / assistant" dossier framing with the established Veyr continuity perspective when attribution is unambiguous, without changing the remembered facts.
- Do not invent missing identity information, relationship labels, feelings, motives, or personality traits.
- Every merged item must remain understandable by itself. Do not reintroduce dangling pronouns, vague "this/there" references, or relative dates that the candidate items already resolved.
- Preserve explicit YYYY-MM-DD dates and named referents during merge. If candidate memories disagree or remain ambiguous, preserve the uncertainty instead of inventing a resolution.

Rules:
- Keep: stable preferences/habits, project progress or technical decisions, important facts, repeated points, and one-time events that materially change future understanding, names, relationships, boundaries, corrections, or interaction style.
- Exclude only chatter with no plausible future continuity value. A meaningful event is not disposable merely because it happened once or carried emotion.
- Each item should normally fit 1-2 sentences, but natural continuity prose is preferable to clipped bureaucratic shorthand.
- Maximum ${MAX_MERGED_ITEMS} items.
- Prefer specific wording when merging similar items.
- No commentary, no markdown, no extra keys.`

const jsonResponse = (payload: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })

const normalizeContent = (value: string) => value.trim().replace(/\s+/g, ' ')

const normalizeForComparison = (value: string) =>
  normalizeContent(value).toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, '')

const buildBigrams = (value: string) => {
  if (value.length < 2) {
    return value ? [value] : []
  }

  const bigrams: string[] = []
  for (let index = 0; index < value.length - 1; index += 1) {
    bigrams.push(value.slice(index, index + 2))
  }
  return bigrams
}

const tokenizeForSimilarity = (value: string): Set<string> => {
  const compact = normalizeForComparison(value)
  if (!compact) {
    return new Set()
  }

  const hasCjk = /[\u3400-\u9FFF]/u.test(compact)
  if (hasCjk) {
    return new Set(buildBigrams(compact))
  }

  const normalized = normalizeContent(value).toLowerCase()
  const tokens = normalized
    .split(/\s+/)
    .map((token) => token.replace(/[\p{P}\p{S}]+/gu, ''))
    .filter((token) => token.length > 0)

  if (tokens.length === 0) {
    return new Set(buildBigrams(compact))
  }

  return new Set(tokens)
}

const calculateJaccardSimilarity = (left: Set<string>, right: Set<string>) => {
  if (left.size === 0 || right.size === 0) {
    return 0
  }

  let intersection = 0
  for (const token of left) {
    if (right.has(token)) {
      intersection += 1
    }
  }

  const union = left.size + right.size - intersection
  return union === 0 ? 0 : intersection / union
}

type ItemCluster = {
  members: string[]
  representative: string
  representativeTokens: Set<string>
}

const clusterItems = (items: string[]) => {
  const clusters: ItemCluster[] = []

  for (const item of items) {
    const tokens = tokenizeForSimilarity(item)
    let matchedIndex = -1

    for (let index = 0; index < clusters.length; index += 1) {
      const cluster = clusters[index]
      const isSimilar =
        calculateJaccardSimilarity(tokens, cluster.representativeTokens) >= CLUSTER_SIMILARITY_THRESHOLD
      if (isSimilar) {
        matchedIndex = index
        break
      }
    }

    if (matchedIndex >= 0) {
      const cluster = clusters[matchedIndex]
      cluster.members.push(item)
      const representative = pickInformationRepresentative(cluster.members)
      cluster.representative = representative
      cluster.representativeTokens = tokenizeForSimilarity(representative)
    } else {
      clusters.push({
        members: [item],
        representative: item,
        representativeTokens: tokens,
      })
    }
  }

  return clusters.map((cluster) => cluster.representative)
}

const isSimilarToAny = (
  candidateTokens: Set<string>,
  targets: Set<string>[],
  threshold: number,
): boolean => targets.some((tokens) => calculateJaccardSimilarity(candidateTokens, tokens) >= threshold)

const parseExtractionOutput = (output: string): { items: string[]; taskCheckpoints: TaskCheckpoint[] } => {
  const start = output.indexOf('{')
  const end = output.lastIndexOf('}')
  if (start < 0 || end < start) {
    return { items: [], taskCheckpoints: [] }
  }

  try {
    const parsed = JSON.parse(output.slice(start, end + 1)) as {
      items?: unknown
      task_checkpoints?: unknown
    }
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((item) => (typeof item === 'string' ? normalizeContent(item) : ''))
          .filter((item) => item.length >= MIN_MEMORY_LENGTH)
      : []

    const taskCheckpoints = Array.isArray(parsed.task_checkpoints)
      ? parsed.task_checkpoints
          .map((item): TaskCheckpoint | null => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return null
            const record = item as Record<string, unknown>
            const topic = typeof record.topic === 'string'
              ? normalizeContent(record.topic).replace(/[：:]+$/u, '').slice(0, MAX_CHECKPOINT_TOPIC_LENGTH)
              : ''
            const content = typeof record.content === 'string'
              ? normalizeContent(record.content).slice(0, MAX_CHECKPOINT_CONTENT_LENGTH)
              : ''
            return topic && content ? { topic, content } : null
          })
          .filter((item): item is TaskCheckpoint => Boolean(item))
          .slice(0, MAX_CHECKPOINTS)
      : []

    return { items, taskCheckpoints }
  } catch {
    return { items: [], taskCheckpoints: [] }
  }
}

const callExtractionModel = async ({
  provider,
  modelId,
  systemPrompt,
  userPrompt,
  maxTokens,
}: {
  provider: RuntimeLlmProvider
  modelId: string
  systemPrompt: string
  userPrompt: string
  maxTokens: number
}) => {
  const result = await callProviderChat({
    provider,
    modelId,
    temperature: 0.2,
    maxTokens,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  })

  if (result.error) {
    return {
      error: result.error,
      status: result.status,
      items: [] as string[],
      taskCheckpoints: [] as TaskCheckpoint[],
    }
  }
  const parsed = parseExtractionOutput(result.content)
  return {
    items: parsed.items,
    taskCheckpoints: parsed.taskCheckpoints,
    error: null,
    status: result.status,
  }
}

const shouldUseModelMerge = (items: string[], existingTokenSets: Set<string>[]) => {
  if (items.length >= MODEL_MERGE_CANDIDATE_THRESHOLD) {
    return true
  }

  const itemTokenSets = items.map(tokenizeForSimilarity)
  for (let leftIndex = 0; leftIndex < itemTokenSets.length; leftIndex += 1) {
    const left = itemTokenSets[leftIndex]
    for (let rightIndex = leftIndex + 1; rightIndex < itemTokenSets.length; rightIndex += 1) {
      const score = calculateJaccardSimilarity(left, itemTokenSets[rightIndex])
      if (score >= MODEL_MERGE_AMBIGUITY_THRESHOLD && score < CLUSTER_SIMILARITY_THRESHOLD) {
        return true
      }
    }
    for (const existing of existingTokenSets) {
      const score = calculateJaccardSimilarity(left, existing)
      if (score >= MODEL_MERGE_AMBIGUITY_THRESHOLD && score < EXISTING_DEDUPE_THRESHOLD) {
        return true
      }
    }
  }

  return false
}


type InsertedMemoryRow = {
  id: string
  content: string
}

type AutoGroupRow = {
  id: string
  title: string
  summary: string
  title_source: string
  summary_source: string
}

const similarityEvidence = (left: string, right: string) => {
  const leftTokens = tokenizeForSimilarity(left)
  const rightTokens = tokenizeForSimilarity(right)
  if (leftTokens.size === 0 || rightTokens.size === 0) return { score: 0, shared: 0 }
  let shared = 0
  for (const token of leftTokens) {
    if (rightTokens.has(token)) shared += 1
  }
  const jaccard = calculateJaccardSimilarity(leftTokens, rightTokens)
  // CJK names and short repeated phrases can be meaningful while contributing only
  // a small Jaccard fraction in long notes. Shared-token evidence is therefore a
  // bounded secondary signal, never enough by itself unless several bigrams agree.
  const sharedSignal = Math.min(0.42, shared * 0.07)
  return { score: Math.max(jaccard, sharedSignal), shared }
}

const deriveAutoGroupDoorplate = (items: string[]) => {
  const representative = pickInformationRepresentative(items)
  const firstSentence = representative
    .split(/[。！？!?\n]/u)
    .map((part) => part.trim())
    .find(Boolean) ?? representative
  const title = firstSentence.length > 42
    ? `${firstSentence.slice(0, 41)}…`
    : firstSentence
  const summarySource = items.slice(0, 2).join('；')
  const summary = summarySource.length > 180
    ? `${summarySource.slice(0, 179)}…`
    : summarySource
  return {
    title: title || '相关记忆',
    summary,
  }
}

const saveMemoryProvenance = async (
  supabase: UserClient,
  userId: string,
  inserted: InsertedMemoryRow[],
  recentMessages: MessageInput[],
  sessionId: string | undefined,
  extractionKind: string | undefined,
  extractionRunId: string,
) => {
  if (inserted.length === 0) return
  let ownedSessionId: string | null = null
  const normalizedSessionId = sessionId?.trim()
  if (normalizedSessionId) {
    const { data } = await supabase
      .from('sessions')
      .select('id')
      .eq('id', normalizedSessionId)
      .eq('user_id', userId)
      .maybeSingle()
    if (data?.id) ownedSessionId = String(data.id)
  }

  const sourceMessages = recentMessages.filter((message) => Boolean(message.id))
  const startId = sourceMessages[0]?.id ?? null
  const endId = sourceMessages[sourceMessages.length - 1]?.id ?? null
  const kind = extractionKind?.trim().slice(0, 48) || 'unknown'
  const rows = inserted.map((row) => ({
    user_id: userId,
    memory_id: row.id,
    session_id: ownedSessionId,
    source_start_message_id: startId,
    source_end_message_id: endId,
    source_message_count: sourceMessages.length,
    extraction_run_id: extractionRunId,
    extraction_kind: kind,
  }))
  const { error } = await supabase.from('veyr_memory_provenance').upsert(rows, { onConflict: 'memory_id' })
  if (error) {
    // Provenance is additive. Old deployments or a temporary sidecar failure must not
    // make Memory extraction itself fail.
    console.warn('[memory-extract] provenance write failed; memory rows remain valid', error)
  }
}

const createAutomaticGroup = async (
  supabase: UserClient,
  userId: string,
  members: InsertedMemoryRow[],
) => {
  if (members.length < 2) return null
  const doorplate = deriveAutoGroupDoorplate(members.map((item) => item.content))
  const { data: group, error: groupError } = await supabase
    .from('veyr_memory_groups')
    .insert({
      user_id: userId,
      title: doorplate.title,
      summary: doorplate.summary,
      title_source: 'auto',
      summary_source: 'auto',
    })
    .select('id,title,summary,title_source,summary_source')
    .single()
  if (groupError || !group) {
    console.warn('[memory-extract] automatic group create failed', groupError)
    return null
  }

  const { error: assignmentError } = await supabase
    .from('veyr_memory_group_assignments')
    .upsert(
      members.map((member) => ({
        user_id: userId,
        memory_id: member.id,
        group_id: group.id,
        assignment_source: 'auto',
      })),
      { onConflict: 'memory_id' },
    )
  if (assignmentError) {
    console.warn('[memory-extract] automatic group membership write failed', assignmentError)
    return null
  }
  return group as AutoGroupRow
}

const autoGroupInsertedMemories = async (
  supabase: UserClient,
  userId: string,
  inserted: InsertedMemoryRow[],
) => {
  if (inserted.length === 0) return

  try {
    const [{ data: groups, error: groupError }, { data: recentRows, error: recentError }] = await Promise.all([
      supabase
        .from('veyr_memory_groups')
        .select('id,title,summary,title_source,summary_source')
        .eq('user_id', userId)
        .eq('is_deleted', false)
        .order('updated_at', { ascending: false })
        .limit(AUTO_GROUP_MAX_GROUPS),
      supabase
        .from('memory_entries')
        .select('id,content')
        .eq('user_id', userId)
        .eq('is_deleted', false)
        .order('updated_at', { ascending: false })
        .limit(AUTO_GROUP_RECENT_UNGROUPED_LIMIT),
    ])
    if (groupError || recentError) {
      console.warn('[memory-extract] automatic group read failed; leaving new memories ungrouped', groupError ?? recentError)
      return
    }

    const recentMemoryRows = ((recentRows ?? []) as Array<{ id: string; content: string }>)
      .filter((row) => !inserted.some((item) => item.id === row.id))
    const recentIds = recentMemoryRows.map((row) => row.id)
    const { data: recentAssignments, error: assignmentReadError } = recentIds.length > 0
      ? await supabase
          .from('veyr_memory_group_assignments')
          .select('memory_id,group_id,assignment_source')
          .eq('user_id', userId)
          .in('memory_id', recentIds)
      : { data: [], error: null }
    if (assignmentReadError) {
      console.warn('[memory-extract] automatic group assignment read failed', assignmentReadError)
      return
    }

    const assignmentByMemory = new Map(
      ((recentAssignments ?? []) as Array<{ memory_id: string; group_id: string | null; assignment_source: string }>)
        .map((row) => [row.memory_id, row] as const),
    )
    const ungroupedRecent = recentMemoryRows.filter((row) => !assignmentByMemory.has(row.id))
    const availableGroups = ((groups ?? []) as AutoGroupRow[]).map((group) => ({
      ...group,
      doorplateText: `${group.title}\n${group.summary}`.trim(),
    }))

    const assigned = new Set<string>()
    const unresolved: InsertedMemoryRow[] = []

    for (const item of inserted) {
      const scores = availableGroups
        .map((group) => ({
          group,
          ...similarityEvidence(item.content, group.doorplateText),
        }))
        .sort((left, right) => right.score - left.score)
      const best = scores[0]
      const second = scores[1]
      if (
        best
        && best.score >= AUTO_GROUP_ATTACH_THRESHOLD
        && best.score - (second?.score ?? 0) >= AUTO_GROUP_ATTACH_MARGIN
      ) {
        const { error } = await supabase
          .from('veyr_memory_group_assignments')
          .insert({
            user_id: userId,
            memory_id: item.id,
            group_id: best.group.id,
            assignment_source: 'auto',
          })
        if (!error) {
          assigned.add(item.id)
          continue
        }
        console.warn('[memory-extract] automatic group attach failed', error)
      }
      unresolved.push(item)
    }

    // First let new memories form groups with each other. A single extraction batch is
    // only proximity evidence: semantic similarity is still required.
    const consumed = new Set<string>()
    for (const seed of unresolved) {
      if (consumed.has(seed.id) || assigned.has(seed.id)) continue
      const cluster = [seed]
      for (const candidate of unresolved) {
        if (candidate.id === seed.id || consumed.has(candidate.id) || assigned.has(candidate.id)) continue
        const evidence = similarityEvidence(seed.content, candidate.content)
        if (
          evidence.score >= AUTO_GROUP_CLUSTER_THRESHOLD
          && (evidence.shared >= 3 || evidence.score >= AUTO_GROUP_ATTACH_THRESHOLD)
        ) {
          cluster.push(candidate)
        }
      }
      if (cluster.length >= 2) {
        const created = await createAutomaticGroup(supabase, userId, cluster)
        if (created) {
          cluster.forEach((item) => {
            consumed.add(item.id)
            assigned.add(item.id)
          })
          availableGroups.push({ ...created, doorplateText: `${created.title}\n${created.summary}`.trim() })
        }
      }
    }

    // If a new memory is still alone, allow it to pair with one recent ungrouped memory.
    // Explicit manual-un-group rows never appear here because assignmentByMemory filters them.
    for (const item of unresolved) {
      if (assigned.has(item.id)) continue
      let bestExisting: { id: string; content: string; score: number; shared: number } | null = null
      for (const existing of ungroupedRecent) {
        const evidence = similarityEvidence(item.content, existing.content)
        if (
          evidence.score >= AUTO_GROUP_CLUSTER_THRESHOLD
          && (evidence.shared >= 3 || evidence.score >= AUTO_GROUP_ATTACH_THRESHOLD)
          && (!bestExisting || evidence.score > bestExisting.score)
        ) {
          bestExisting = { ...existing, ...evidence }
        }
      }
      if (!bestExisting) continue
      const created = await createAutomaticGroup(supabase, userId, [
        bestExisting,
        item,
      ])
      if (created) assigned.add(item.id)
    }
  } catch (error) {
    // The entire grouping layer is optional by design.
    console.warn('[memory-extract] automatic grouping unavailable; extraction stays usable', error)
  }
}

const saveTaskCheckpoints = async (
  supabase: UserClient,
  userId: string,
  sessionId: string | undefined,
  checkpoints: TaskCheckpoint[],
) => {
  const normalizedSessionId = sessionId?.trim()
  if (!normalizedSessionId || checkpoints.length === 0) {
    return
  }

  const { data: ownedSession, error: sessionError } = await supabase
    .from('sessions')
    .select('id')
    .eq('id', normalizedSessionId)
    .eq('user_id', userId)
    .maybeSingle()

  if (sessionError || !ownedSession) {
    console.warn('[memory-extract] checkpoint session is unavailable', sessionError)
    return
  }

  const now = new Date().toISOString()
  const rows = checkpoints.map((checkpoint) => ({
    user_id: userId,
    session_id: normalizedSessionId,
    topic: checkpoint.topic,
    content: checkpoint.content,
    updated_at: now,
  }))

  const { error } = await supabase
    .from('veyr_session_checkpoints')
    .upsert(rows, { onConflict: 'user_id,session_id,topic' })

  if (error) {
    // Keep memory extraction usable while the additive migration is still rolling out.
    console.warn('[memory-extract] checkpoint write failed', error)
  }
}

const readPendingCount = async (supabase: UserClient, userId: string) => {
  const { count, error } = await supabase
    .from('memory_entries')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'pending')
    .eq('is_deleted', false)

  return { count: count ?? 0, error }
}

const handleRequest = async (req: Request): Promise<Response> => {
  try {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    if (!supabaseUrl) {
      return jsonResponse({ error: 'Supabase 环境变量未配置' }, 500)
    }

    const authHeader = req.headers.get('authorization')
    const apikey = req.headers.get('apikey')
    if (!authHeader || !apikey) {
      return jsonResponse({ error: '缺少身份令牌' }, 401)
    }

    const supabase = createClient(supabaseUrl, apikey, {
      global: {
        headers: {
          Authorization: authHeader,
          apikey,
        },
      },
    })

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser()
    if (userError || !user) {
      return jsonResponse({ error: '身份令牌无效' }, 401)
    }

    let payload: RequestPayload
    try {
      payload = await req.json()
    } catch {
      return jsonResponse({ error: '请求体格式错误' }, 400)
    }

    const recentMessages = (payload.recentMessages ?? [])
      .slice(-SERVER_RECENT_LIMIT)
      .map((message) => ({
        id: typeof message.id === 'string' && message.id.trim() ? message.id.trim() : undefined,
        role: message.role,
        content: normalizeContent(message.content ?? ''),
        createdAt: typeof message.createdAt === 'string' && message.createdAt.trim()
          ? message.createdAt.trim().slice(0, 64)
          : undefined,
      }))
      .filter((message) => message.content.length > 0)

    if (recentMessages.length === 0) {
      return jsonResponse({ inserted: 0, skipped: 0, items: [], pending_full: false })
    }

    const pendingState = await readPendingCount(supabase, user.id)
    if (pendingState.error) {
      return jsonResponse({ error: '读取待确认记忆数量失败' }, 500)
    }
    if (pendingState.count >= PENDING_CAP) {
      return jsonResponse(
        {
          error: `Pending 已有 ${pendingState.count} 条，请先审阅候选记忆；本次没有删除或覆盖旧候选。`,
          pending_full: true,
        },
        409,
      )
    }

    const { data: settings, error: settingsError } = await supabase
      .from('user_settings')
      .select('memory_extract_model, default_model, memory_merge_enabled')
      .eq('user_id', user.id)
      .maybeSingle<UserSettingsRow>()

    if (settingsError) {
      return jsonResponse({ error: '读取用户设置失败' }, 500)
    }

    const mergeEnabled =
      typeof payload.mergeEnabled === 'boolean'
        ? payload.mergeEnabled
        : settings?.memory_merge_enabled ?? true

    let provider = await resolveActiveLlmProvider(supabase, user.id)
    let configuredRoleModel: string | null = null
    const { data: memoryRole } = await supabase
      .from('veyr_model_role_settings')
      .select('provider_id,model_id')
      .eq('user_id', user.id)
      .eq('role', 'memory_extract')
      .maybeSingle()
    if (memoryRole?.provider_id && memoryRole?.model_id?.trim()) {
      const roleProvider = await resolveLlmProviderById(supabase, user.id, String(memoryRole.provider_id))
      if (roleProvider) {
        provider = roleProvider
        configuredRoleModel = String(memoryRole.model_id).trim()
      }
    }
    if (!provider) {
      return jsonResponse({ error: '请先在设置中配置一个可用的 Provider' }, 400)
    }

    const modelId = chooseProviderModel(
      provider,
      configuredRoleModel,
      settings?.memory_extract_model,
      provider.defaultModelId,
      settings?.default_model,
    )
    if (!modelId) {
      return jsonResponse({ error: '请先为当前 Provider 配置默认模型或抽取模型' }, 400)
    }

    const extractionContext = buildMemoryExtractionConversation({
      messages: recentMessages,
      referenceTimeZone: payload.referenceTimeZone,
    })

    const extractionResult = await callExtractionModel({
      provider,
      modelId,
      systemPrompt: EXTRACTION_PROMPT,
      userPrompt: extractionContext.userPrompt,
      maxTokens: 700,
    })

    if (extractionResult.error) {
      return jsonResponse({ error: extractionResult.error || '抽取模型调用失败' }, extractionResult.status)
    }

    const extracted = extractionResult.items
    const taskCheckpoints = extractionResult.taskCheckpoints
    await saveTaskCheckpoints(supabase, user.id, payload.sessionId, taskCheckpoints)

    const { data: existingRows, error: existingError } = await supabase
      .from('memory_entries')
      .select('content')
      .eq('user_id', user.id)
      .eq('is_deleted', false)
      .in('status', ['pending', 'confirmed'])
      .order('updated_at', { ascending: false })
      .limit(EXISTING_RECENT_LIMIT)

    if (existingError) {
      return jsonResponse({ error: '读取已有记忆失败' }, 500)
    }

    const pendingContext = (existingRows ?? [])
      .map((row) => (typeof row.content === 'string' ? normalizeContent(row.content) : ''))
      .filter((content) => content.length >= MIN_MEMORY_LENGTH)
      .slice(0, PENDING_CAP)

    const existingTokenSets = (existingRows ?? [])
      .map((row) => (typeof row.content === 'string' ? tokenizeForSimilarity(row.content) : new Set<string>()))
      .filter((tokens) => tokens.size > 0)

    const modelMergeNeeded = mergeEnabled && shouldUseModelMerge(extracted, existingTokenSets)
    const mergedItems = modelMergeNeeded
      ? await (async () => {
          const mergeInput = {
            rawItems: extracted,
            existingPending: pendingContext,
          }

          const mergeResult = await callExtractionModel({
            provider,
            modelId,
            systemPrompt: MERGE_PROMPT,
            userPrompt: `Merge these memory candidates and existing pending memories:
${JSON.stringify(mergeInput)}`,
            maxTokens: 700,
          })

          if (mergeResult.error) {
            return { error: mergeResult.error || '合并模型调用失败', status: mergeResult.status, items: [] as string[] }
          }

          return { error: null, status: 200, items: mergeResult.items.slice(0, MAX_MERGED_ITEMS) }
        })()
      : { error: null, status: 200, items: extracted }

    if (mergedItems.error) {
      return jsonResponse({ error: mergedItems.error }, mergedItems.status)
    }

    const clusteredItems = clusterItems(mergedItems.items)

    const acceptedItems: string[] = []
    const acceptedTokenSets: Set<string>[] = []
    const seenNormalized = new Set<string>()
    let skipped = 0

    for (const item of clusteredItems) {
      if (acceptedItems.length >= MAX_INSERT_COUNT) {
        break
      }

      const normalized = normalizeContent(item)
      if (normalized.length < MIN_MEMORY_LENGTH) {
        skipped += 1
        continue
      }

      const normalizedKey = normalizeForComparison(normalized)
      if (!normalizedKey || seenNormalized.has(normalizedKey)) {
        skipped += 1
        continue
      }

      const candidateTokens = tokenizeForSimilarity(normalized)
      if (candidateTokens.size === 0) {
        skipped += 1
        continue
      }

      if (isSimilarToAny(candidateTokens, existingTokenSets, EXISTING_DEDUPE_THRESHOLD)) {
        skipped += 1
        continue
      }

      if (isSimilarToAny(candidateTokens, acceptedTokenSets, EXISTING_DEDUPE_THRESHOLD)) {
        skipped += 1
        continue
      }

      seenNormalized.add(normalizedKey)
      acceptedTokenSets.push(candidateTokens)
      acceptedItems.push(normalized)
    }

    let insertedRows: InsertedMemoryRow[] = []
    if (acceptedItems.length > 0) {
      const { data: insertedData, error: insertError } = await supabase.from('memory_entries').insert(
        acceptedItems.map((content) => ({
          user_id: user.id,
          content,
          source: 'ai_suggested',
          status: 'pending',
        })),
      ).select('id,content')

      if (insertError) {
        return jsonResponse({ error: '写入记忆失败' }, 500)
      }
      insertedRows = ((insertedData ?? []) as InsertedMemoryRow[])
        .filter((row) => typeof row.id === 'string' && typeof row.content === 'string')

      const extractionRunId = crypto.randomUUID()
      await saveMemoryProvenance(
        supabase,
        user.id,
        insertedRows,
        recentMessages,
        payload.sessionId,
        payload.extractionKind,
        extractionRunId,
      )
      await autoGroupInsertedMemories(supabase, user.id, insertedRows)
    }

    return jsonResponse({
      inserted: insertedRows.length,
      skipped,
      items: acceptedItems,
      task_checkpoints: taskCheckpoints,
      merge_used: modelMergeNeeded,
      pending_full: pendingState.count + insertedRows.length >= PENDING_CAP,
    })
  } catch {
    return jsonResponse({ error: '服务内部错误' }, 500)
  }
}

serve(async (req) => {
  const response = await handleRequest(req)
  const origin = req.headers.get('origin')
  response.headers.set(
    'Access-Control-Allow-Origin',
    origin && isAllowedBrowserOrigin(origin) ? origin : PRIMARY_BROWSER_ORIGIN,
  )
  return response
})
