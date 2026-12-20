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

type ExplicitReplacement = {
  old: string
  new: string
  sourceMessageId: string
}

type ExistingMemoryRow = {
  id: string
  content: string
  validUntil: string | null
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
const REPLACEMENT_MATCH_THRESHOLD = 0.72
const REPLACEMENT_MATCH_MARGIN = 0.08
const EXPLICIT_CORRECTION_CUE = /(?:更正|纠正|改成|改为|应(?:该)?是|以这(?:条|个|版)为准|之前.{0,12}(?:错|不对)|前面.{0,12}(?:错|不对)|我说错|记错|不是.{1,40}(?:是|应该)|不要再.{0,20}(?:写成|记成)|旧(?:设定|说法|版本).{0,16}(?:作废|不对|改掉))/iu
// Access-Control-Allow-Origin 由 serve 包装层按请求来源补上
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

const EXTRACTION_PROMPT = `You maintain Veyr's long-term continuity notes from a chat and a tiny thread-progress checkpoint.
Return ONLY valid JSON (no markdown):
{"items":["...", "..."],"replacements":[{"old":"旧事实","new":"当前有效事实","source_message_id":"消息ID"}],"task_checkpoints":[{"topic":"工程","content":"第二阶段渲染待做"}]}

Perspective and voice rules for items:
- Write memory prose affirmative-first: state the fact that holds, then add any necessary qualification. Use contrastive negation only when the negation itself is a source-grounded fact. Build depth through concrete facts, causal links, parallel details, and necessary qualifications.
- The JSON wrapper is machine-facing. Every string inside "items" is a note Veyr is leaving for future Veyr, written from Veyr's established continuity perspective.
- Preserve established names, subject identities, relationship terms, and who said/did what. If the source establishes 咪咪 or another specific name/term, keep it. When the source makes Veyr's own perspective unambiguous, "我" may be used for Veyr.
- Keep Veyr named as Veyr and keep every established subject under the specific name or relationship term supported by the source.
- Preserve source-grounded warmth, humor, friction, intimacy, embarrassment, grief, excitement, creative taste, and other relationship texture when it matters to future continuity. Lived interaction stays in concrete relationship language.
- Use source-grounded vocabulary. Preserve the concrete event, action, wording, relationship context, and attribution. Safety, moderation, content-rating, sexual-explicitness, and risk-taxonomy terms appear only when the source itself uses that exact term and the attributed wording materially matters to future continuity.
- Concise items still retain enough concrete wording, cadence, humor, and recognizable odd turns of phrase for future Veyr to recognize why the memory mattered.
- A legacy summary or older memory written in third-person "user/model/assistant" dossier language is revoiced into established names, attribution, and Veyr continuity perspective wherever the source makes them unambiguous, while the underlying facts stay unchanged.
- Missing identity information, relationship labels, feelings, motives, and personality traits remain explicitly unknown unless the source establishes them.

Write-time context-independence rules:
- Every memory item must still be understandable when retrieved alone years later as a self-contained continuity note.
- Resolve dangling pronouns and deixis such as 他/她/它/他们/那个/这里/那里/这件事 into the established person, object, place, project, or event name when the source makes the referent unambiguous. Veyr's intentional first-person "我" is already self-contained and should remain first-person.
- A genuinely ambiguous referent stays explicitly ambiguous or the uncertain detail is omitted; names and identities come only from source-supported attribution.
- Each conversation line may include source_time_utc and source_local metadata. Resolve relative dates such as 今天/昨天/明天/上周三/下个月 against THAT MESSAGE'S source_local date, and write the resulting calendar date in YYYY-MM-DD when it is unambiguous.
- When source_time is unknown, use the extraction reference clock only when the source clearly speaks about extraction-time "today/now"; all other cases retain explicit temporal uncertainty.
- Replace vague spatial/project references such as "这里" or "那个项目" with the established location/project name when the source supplies it.
- Raw source provenance stays outside the memory text. A calendar date enters the memory item only when the date itself materially belongs in the remembered fact.

Memory rules:
- Keep stable preferences/habits, project progress or technical decisions, important facts, repeated points, and one-time events that materially change future understanding, names, relationships, boundaries, corrections, or interaction style.
- Keep material with plausible future continuity value, including one-time events that materially change later understanding. Pure chatter with no future continuity value may be omitted.
- When the source shows Veyr making a characteristic judgment, preserve the specific observation, source/attribution, causal reasoning, independent conclusion, creative choice, and relevant tone in concrete language.
- Each memory item must remain compact, normally 1-2 sentences, but readability and continuity take priority over telegraphic phrasing.
- If multiple items clearly describe the same memory, prefer one coherent item.

Correction lineage rules:
- "replacements" is reserved for an explicit user correction/replacement in this conversation. Inference, contradiction guessing, preference drift, and ordinary updates stay in the regular items flow.
- source_message_id MUST be the id of the USER message that explicitly says the old fact is wrong/replaced.
- old must describe the fact being explicitly replaced. new must be the current effective fact and MUST exactly equal one string in "items".
- When this conversation contains an explicit user correction/replacement, record it here; otherwise return "replacements":[].
- Return at most 3 replacements.

Checkpoint rules:
- task_checkpoints is a neutral machine-facing field for CURRENT real-world work/task progress in this conversation; unlike memory items, it should stay terse and factual.
- Record only when the conversation shows an active task, project, study/work item, or concrete creative-organization task.
- Eligible checkpoints are active real-world tasks, projects, study/work items, and concrete creative-organization tasks. Ordinary chatting, roleplay, interactive fiction/gameplay, and story progression stay outside this machine-facing checkpoint field.
- Use a short topic label such as 工程 / 论文 / 足球 / 提示词.
- topic: at most ${MAX_CHECKPOINT_TOPIC_LENGTH} characters.
- content: at most ${MAX_CHECKPOINT_CONTENT_LENGTH} characters and should say where the task currently stands.
- Same topic should be represented once. Return at most ${MAX_CHECKPOINTS} checkpoints.
- When no suitable task checkpoint exists, return "task_checkpoints":[].
- Output exactly the JSON object defined above, with no extra keys.`

const MERGE_PROMPT = `You are consolidating candidate long-term continuity notes that Veyr leaves for future Veyr. Many are duplicates or paraphrases.
Merge items with the same meaning into one coherent continuity note while preserving their established Veyr perspective and relationship voice.
Return ONLY valid JSON (no markdown): {"items":["...", "..."]}

Perspective and attribution rules:
- Write merged memory prose affirmative-first: state the fact that holds, then add necessary qualification. Use contrastive negation only when the negation itself carries source-grounded information.
- Preserve established names, subject identities, relationship terms, pronoun perspective, and who said/did what while merging.
- Keep Veyr's own continuity perspective. If source items use "我" for Veyr or established relational terms such as 咪咪, preserve that perspective when it remains unambiguous.
- Keep established subjects under their source-supported names and relationship terms.
- Preserve meaningful relationship texture, humor, friction, intimacy, emotion, creative taste, specific observations, causal reasoning, independent conclusions, creative choices, and recognizable odd turns of phrase when they are source-grounded.
- Warm or personal material stays in concrete relationship language and keeps its source-grounded texture.
- Merged memories use source-grounded vocabulary and concrete events. Safety, moderation, content-rating, sexual-explicitness, and risk-taxonomy labels appear only when an exact source term is indispensable as attributed source phrasing.
- Legacy third-person memories may be revoiced during merge: replace stale "user / model / assistant" dossier framing with the established Veyr continuity perspective when attribution is unambiguous, without changing the remembered facts.
- Missing identity information, relationship labels, feelings, motives, and personality traits remain explicitly unknown unless the candidate items establish them.
- Every merged item must remain understandable by itself. Resolved names, places, projects, dates, and referents stay explicit so the merged item remains self-contained.
- Preserve explicit YYYY-MM-DD dates and named referents during merge. Candidate disagreements or ambiguity remain explicitly uncertain.

Rules:
- Keep: stable preferences/habits, project progress or technical decisions, important facts, repeated points, and one-time events that materially change future understanding, names, relationships, boundaries, corrections, or interaction style.
- Keep material with plausible future continuity value, including meaningful one-time events and emotionally important events. Pure chatter with no continuity value may be omitted.
- Each item should normally fit 1-2 sentences, but natural continuity prose is preferable to clipped bureaucratic shorthand.
- Maximum ${MAX_MERGED_ITEMS} items.
- Prefer specific wording when merging similar items.
- Output exactly the JSON object defined above, with no extra keys.`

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

const parseExtractionOutput = (output: string): {
  items: string[]
  replacements: ExplicitReplacement[]
  taskCheckpoints: TaskCheckpoint[]
} => {
  const start = output.indexOf('{')
  const end = output.lastIndexOf('}')
  if (start < 0 || end < start) {
    return { items: [], replacements: [], taskCheckpoints: [] }
  }

  try {
    const parsed = JSON.parse(output.slice(start, end + 1)) as {
      items?: unknown
      replacements?: unknown
      task_checkpoints?: unknown
    }
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((item) => (typeof item === 'string' ? normalizeContent(item) : ''))
          .filter((item) => item.length >= MIN_MEMORY_LENGTH)
      : []

    const replacements = Array.isArray(parsed.replacements)
      ? parsed.replacements
          .map((item): ExplicitReplacement | null => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return null
            const record = item as Record<string, unknown>
            const old = typeof record.old === 'string' ? normalizeContent(record.old) : ''
            const next = typeof record.new === 'string' ? normalizeContent(record.new) : ''
            const sourceMessageId = typeof record.source_message_id === 'string'
              ? record.source_message_id.trim()
              : ''
            if (old.length < MIN_MEMORY_LENGTH || next.length < MIN_MEMORY_LENGTH || !sourceMessageId) return null
            return { old, new: next, sourceMessageId }
          })
          .filter((item): item is ExplicitReplacement => Boolean(item))
          .slice(0, 3)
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

    return { items, replacements, taskCheckpoints }
  } catch {
    return { items: [], replacements: [], taskCheckpoints: [] }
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
      replacements: [] as ExplicitReplacement[],
      taskCheckpoints: [] as TaskCheckpoint[],
    }
  }
  const parsed = parseExtractionOutput(result.content)
  return {
    items: parsed.items,
    replacements: parsed.replacements,
    taskCheckpoints: parsed.taskCheckpoints,
    error: null,
    status: result.status,
  }
}

const isMissingLineageColumnError = (error: unknown) => {
  const text = String(
    (error && typeof error === 'object' && 'message' in error)
      ? (error as { message?: unknown }).message ?? ''
      : error ?? '',
  ).toLowerCase()
  return text.includes('valid_until')
    && (text.includes('column') || text.includes('schema cache') || text.includes('pgrst'))
}

const fetchRecentExistingMemories = async (
  supabase: UserClient,
  userId: string,
): Promise<{ rows: ExistingMemoryRow[]; error: unknown | null }> => {
  const activeQuery = await supabase
    .from('memory_entries')
    .select('id,content,valid_until')
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .in('status', ['pending', 'confirmed'])
    .is('valid_until', null)
    .order('updated_at', { ascending: false })
    .limit(EXISTING_RECENT_LIMIT)

  if (!activeQuery.error) {
    return {
      rows: (activeQuery.data ?? [])
        .filter((row) => typeof row.id === 'string' && typeof row.content === 'string')
        .map((row) => ({
          id: String(row.id),
          content: normalizeContent(String(row.content)),
          validUntil: null,
        })),
      error: null,
    }
  }
  if (!isMissingLineageColumnError(activeQuery.error)) {
    return { rows: [], error: activeQuery.error }
  }

  const legacyQuery = await supabase
    .from('memory_entries')
    .select('id,content')
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .in('status', ['pending', 'confirmed'])
    .order('updated_at', { ascending: false })
    .limit(EXISTING_RECENT_LIMIT)
  return {
    rows: (legacyQuery.data ?? [])
      .filter((row) => typeof row.id === 'string' && typeof row.content === 'string')
      .map((row) => ({
        id: String(row.id),
        content: normalizeContent(String(row.content)),
        validUntil: null,
      })),
    error: legacyQuery.error,
  }
}

const validateExplicitReplacements = (
  replacements: ExplicitReplacement[],
  recentMessages: MessageInput[],
) => {
  const userMessages = new Map(
    recentMessages
      .filter((message) => message.role === 'user' && message.id)
      .map((message) => [message.id as string, message.content]),
  )
  return replacements.filter((replacement) => {
    const source = userMessages.get(replacement.sourceMessageId)
    return Boolean(source && EXPLICIT_CORRECTION_CUE.test(source))
  })
}

const replacementSimilarity = (oldText: string, memoryContent: string) => {
  const oldKey = normalizeForComparison(oldText)
  const memoryKey = normalizeForComparison(memoryContent)
  if (!oldKey || !memoryKey) return 0
  if (
    oldKey.length >= MIN_MEMORY_LENGTH
    && memoryKey.length >= MIN_MEMORY_LENGTH
    && (oldKey.includes(memoryKey) || memoryKey.includes(oldKey))
  ) return 1
  return calculateJaccardSimilarity(
    tokenizeForSimilarity(oldText),
    tokenizeForSimilarity(memoryContent),
  )
}

const findReplacementTarget = (
  replacement: ExplicitReplacement,
  rows: ExistingMemoryRow[],
) => {
  const ranked = rows
    .map((row) => ({ row, score: replacementSimilarity(replacement.old, row.content) }))
    .sort((left, right) => right.score - left.score)
  const best = ranked[0]
  const next = ranked[1]
  if (!best || best.score < REPLACEMENT_MATCH_THRESHOLD) return null
  if (next && best.score - next.score < REPLACEMENT_MATCH_MARGIN) return null
  return best.row
}

const replacementForCandidate = (
  candidate: string,
  replacements: ExplicitReplacement[],
) => {
  const candidateKey = normalizeForComparison(candidate)
  let best: { replacement: ExplicitReplacement; score: number } | null = null
  for (const replacement of replacements) {
    const newKey = normalizeForComparison(replacement.new)
    const score = candidateKey === newKey
      ? 1
      : calculateJaccardSimilarity(
          tokenizeForSimilarity(candidate),
          tokenizeForSimilarity(replacement.new),
        )
    if (!best || score > best.score) best = { replacement, score }
  }
  return best && best.score >= EXISTING_DEDUPE_THRESHOLD ? best.replacement : null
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
  const active = await supabase
    .from('memory_entries')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'pending')
    .eq('is_deleted', false)
    .is('valid_until', null)

  if (!active.error || !isMissingLineageColumnError(active.error)) {
    return { count: active.count ?? 0, error: active.error }
  }

  const legacy = await supabase
    .from('memory_entries')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'pending')
    .eq('is_deleted', false)

  return { count: legacy.count ?? 0, error: legacy.error }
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

    const explicitReplacements = validateExplicitReplacements(
      extractionResult.replacements,
      recentMessages,
    )
    const extracted = [...new Set([
      ...extractionResult.items,
      ...explicitReplacements.map((replacement) => replacement.new),
    ])]
    const taskCheckpoints = extractionResult.taskCheckpoints
    await saveTaskCheckpoints(supabase, user.id, payload.sessionId, taskCheckpoints)

    const existingResult = await fetchRecentExistingMemories(supabase, user.id)
    if (existingResult.error) {
      return jsonResponse({ error: '读取已有记忆失败' }, 500)
    }
    const existingRows = existingResult.rows

    const pendingContext = existingRows
      .map((row) => row.content)
      .filter((content) => content.length >= MIN_MEMORY_LENGTH)
      .slice(0, PENDING_CAP)

    const existingTokenSets = existingRows
      .map((row) => tokenizeForSimilarity(row.content))
      .filter((tokens) => tokens.size > 0)

    const replacementTargets = new Map<ExplicitReplacement, ExistingMemoryRow>()
    for (const replacement of explicitReplacements) {
      const target = findReplacementTarget(replacement, existingRows)
      if (target) replacementTargets.set(replacement, target)
    }

    const modelMergeNeeded = explicitReplacements.length === 0
      && mergeEnabled
      && shouldUseModelMerge(extracted, existingTokenSets)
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

      const candidateReplacement = replacementForCandidate(normalized, explicitReplacements)
      const replacementTarget = candidateReplacement
        ? replacementTargets.get(candidateReplacement) ?? null
        : null
      const comparableExistingTokens = replacementTarget
        ? existingRows
            .filter((row) => row.id !== replacementTarget.id)
            .map((row) => tokenizeForSimilarity(row.content))
        : existingTokenSets

      if (isSimilarToAny(candidateTokens, comparableExistingTokens, EXISTING_DEDUPE_THRESHOLD)) {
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
    let replacementsLinked = 0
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

      const usedOldIds = new Set<string>()
      for (const row of insertedRows) {
        const replacement = replacementForCandidate(row.content, explicitReplacements)
        const target = replacement ? replacementTargets.get(replacement) ?? null : null
        if (!target || usedOldIds.has(target.id) || target.id === row.id) continue
        // Pending replacements may record lineage, but they do not deactivate the
        // current fact. Supersession becomes effective only when the replacement is
        // promoted to confirmed.
        const { error: lineageError } = await supabase
          .from('memory_entries')
          .update({
            superseded_by: row.id,
          })
          .eq('id', target.id)
          .eq('user_id', user.id)
          .eq('is_deleted', false)
          .is('valid_until', null)
        if (lineageError) {
          if (!isMissingLineageColumnError(lineageError)) {
            console.warn('[memory-extract] explicit correction lineage write failed', lineageError)
          }
          continue
        }
        usedOldIds.add(target.id)
        replacementsLinked += 1
      }
    }

    return jsonResponse({
      inserted: insertedRows.length,
      skipped,
      items: acceptedItems,
      task_checkpoints: taskCheckpoints,
      merge_used: modelMergeNeeded,
      replacements_detected: explicitReplacements.length,
      replacements_linked: replacementsLinked,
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
