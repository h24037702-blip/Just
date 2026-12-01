import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import { callProviderChat, resolveLlmProviderById, type RuntimeLlmProvider } from '../_shared/llm-provider.ts'

type Candidate = {
  providerId: string
  modelId: string
  originalIndex: number
  provider: RuntimeLlmProvider
}

type SettingsRow = {
  enabled: boolean | null
  strategy: string | null
  failure_mode: string | null
  min_chars: number | null
  candidates: unknown
  rotation_cursor: number | null
  health: unknown
}

type RequestPayload = {
  query?: string
  toolName?: string
  sourceText?: string
}

type Chunk = {
  id: string
  index: number
  text: string
}

type AttemptRecord = {
  key: string
  ok: boolean
  status: number
  latencyMs: number
  error: string | null
}

const CHUNK_TARGET_CHARS = 3_500
const BATCH_MAX_CHUNKS = 18
const MAX_SOURCE_CHARS = 500_000
const MAX_OUTPUT_TOKENS = 900

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

const jsonResponse = (payload: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

const normalizeCandidates = (value: unknown) => {
  if (!Array.isArray(value)) return [] as Array<{ providerId: string; modelId: string; originalIndex: number }>
  const seen = new Set<string>()
  const rows: Array<{ providerId: string; modelId: string; originalIndex: number }> = []
  for (let index = 0; index < value.length; index += 1) {
    const raw = value[index]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const row = raw as Record<string, unknown>
    const providerId = typeof row.provider_id === 'string' ? row.provider_id.trim() : ''
    const modelId = typeof row.model_id === 'string' ? row.model_id.trim() : ''
    const key = providerId + ':' + modelId
    if (!providerId || !modelId || seen.has(key)) continue
    seen.add(key)
    rows.push({ providerId, modelId, originalIndex: index })
  }
  return rows
}

const splitSource = (source: string): Chunk[] => {
  const chunks: Chunk[] = []
  let start = 0
  while (start < source.length) {
    let end = Math.min(source.length, start + CHUNK_TARGET_CHARS)
    if (end < source.length) {
      const newline = source.lastIndexOf('\n', end)
      if (newline > start + Math.floor(CHUNK_TARGET_CHARS * 0.55)) {
        end = newline + 1
      }
    }
    if (end <= start) end = Math.min(source.length, start + CHUNK_TARGET_CHARS)
    const index = chunks.length
    chunks.push({
      id: 'C' + String(index + 1).padStart(4, '0'),
      index,
      text: source.slice(start, end),
    })
    start = end
  }
  return chunks
}

const parseKeepIds = (output: string, allowed: Set<string>): string[] => {
  const start = output.indexOf('{')
  const end = output.lastIndexOf('}')
  if (start < 0 || end < start) return []
  try {
    const parsed = JSON.parse(output.slice(start, end + 1)) as { keep?: unknown }
    if (!Array.isArray(parsed.keep)) return []
    const seen = new Set<string>()
    const result: string[] = []
    for (const value of parsed.keep) {
      if (typeof value !== 'string') continue
      const id = value.trim()
      if (!allowed.has(id) || seen.has(id)) continue
      seen.add(id)
      result.push(id)
    }
    return result
  } catch {
    return []
  }
}

const systemPrompt = `Select the source chunk IDs needed to answer the user's query.
Return ONLY valid JSON in this exact shape: {"keep":["C0001","C0002"]}

Rules:
- Select IDs only. Never rewrite, summarize, paraphrase, translate, or invent source facts.
- Keep chunks containing relevant facts, quotations, examples, definitions, caveats, dates, names, or context needed to interpret nearby material.
- When uncertain whether a chunk matters, keep it.
- Do not return IDs that are not present in the supplied batch.
- Return at least one ID when the batch contains material that could plausibly help answer the query.
- No markdown and no extra keys.`

const filterBatch = async ({
  query,
  toolName,
  batch,
  candidates,
}: {
  query: string
  toolName: string
  batch: Chunk[]
  candidates: Candidate[]
}) => {
  const allowed = new Set(batch.map((chunk) => chunk.id))
  const source = batch.map((chunk) => '[' + chunk.id + ']\n' + chunk.text).join('\n\n')
  const userPrompt = 'User query:\n' + query + '\n\nScrapling tool: ' + toolName + '\n\nSource chunks:\n' + source
  const attempts: AttemptRecord[] = []

  for (const candidate of candidates) {
    const started = Date.now()
    const key = candidate.providerId + ':' + candidate.modelId
    let result: Awaited<ReturnType<typeof callProviderChat>>
    try {
      result = await callProviderChat({
        provider: candidate.provider,
        modelId: candidate.modelId,
        temperature: 0.1,
        maxTokens: MAX_OUTPUT_TOKENS,
        signal: AbortSignal.timeout(25_000),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      })
    } catch (error) {
      const latencyMs = Date.now() - started
      attempts.push({
        key,
        ok: false,
        status: 0,
        latencyMs,
        error: error instanceof Error ? error.message.slice(0, 180) : String(error).slice(0, 180),
      })
      continue
    }
    const latencyMs = Date.now() - started
    if (result.error) {
      attempts.push({
        key,
        ok: false,
        status: result.status,
        latencyMs,
        error: result.error.slice(0, 180),
      })
      continue
    }

    const keep = parseKeepIds(result.content, allowed)
    if (keep.length === 0) {
      attempts.push({
        key,
        ok: false,
        status: 422,
        latencyMs,
        error: '模型未返回有效 chunk ID',
      })
      continue
    }

    attempts.push({ key, ok: true, status: result.status, latencyMs, error: null })
    return { keep, candidate, attempts }
  }

  return { keep: [] as string[], candidate: null as Candidate | null, attempts }
}

type RuntimeStateClient = {
  from: (relation: string) => {
    update: (values: Record<string, unknown>) => {
      eq: (column: string, value: string) => unknown
    }
  }
}

const updateRuntimeState = async (
  supabase: RuntimeStateClient,
  userId: string,
  settings: SettingsRow,
  attempts: AttemptRecord[],
  nextCursor: number | null,
) => {
  try {
    const currentHealth =
      settings.health && typeof settings.health === 'object' && !Array.isArray(settings.health)
        ? settings.health as Record<string, unknown>
        : {}
    const health = { ...currentHealth }
    const now = new Date().toISOString()
    for (const attempt of attempts) {
      health[attempt.key] = {
        ok: attempt.ok,
        status: attempt.status,
        latency_ms: attempt.latencyMs,
        error: attempt.error,
        at: now,
      }
    }
    const payload: Record<string, unknown> = {
      health,
      updated_at: now,
    }
    if (nextCursor !== null) payload.rotation_cursor = nextCursor
    await supabase
      .from('veyr_scrapling_prefilter_settings')
      .update(payload)
      .eq('user_id', userId)
  } catch (error) {
    console.warn('[veyr-scrapling-prefilter] runtime state update failed', error)
  }
}

const handleRequest = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const authHeader = req.headers.get('authorization')
  const apikey = req.headers.get('apikey')
  if (!supabaseUrl || !authHeader || !apikey) {
    return jsonResponse({ error: '缺少 Supabase 配置或身份令牌' }, 401)
  }

  const supabase = createClient(supabaseUrl, apikey, {
    global: { headers: { Authorization: authHeader, apikey } },
  })
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user) return jsonResponse({ error: '身份令牌无效' }, 401)

  let payload: RequestPayload
  try {
    payload = await req.json()
  } catch {
    return jsonResponse({ error: '请求体格式错误' }, 400)
  }

  const sourceText = typeof payload.sourceText === 'string' ? payload.sourceText : ''
  const query = typeof payload.query === 'string' ? payload.query.trim() : ''
  const toolName = typeof payload.toolName === 'string' ? payload.toolName.trim() : 'scrapling'

  if (!sourceText) return jsonResponse({ text: sourceText, filtered: false, bypassed: true, reason: 'empty_source' })

  const { data, error } = await supabase
    .from('veyr_scrapling_prefilter_settings')
    .select('enabled,strategy,failure_mode,min_chars,candidates,rotation_cursor,health')
    .eq('user_id', user.id)
    .maybeSingle()

  if (error || !data) {
    return jsonResponse({ text: sourceText, filtered: false, bypassed: true, reason: 'not_configured' })
  }

  const settings = data as SettingsRow
  if (settings.enabled !== true) {
    return jsonResponse({ text: sourceText, filtered: false, bypassed: true, reason: 'disabled' })
  }

  const minChars = Math.min(500_000, Math.max(8_000, Number(settings.min_chars) || 32_000))
  if (sourceText.length < minChars) {
    return jsonResponse({ text: sourceText, filtered: false, bypassed: true, reason: 'short_source' })
  }
  if (sourceText.length > MAX_SOURCE_CHARS) {
    return jsonResponse({ text: sourceText, filtered: false, bypassed: true, reason: 'source_too_large' })
  }

  const rawCandidates = normalizeCandidates(settings.candidates)
  const resolved: Candidate[] = []
  for (const candidate of rawCandidates) {
    const provider = await resolveLlmProviderById(supabase, user.id, candidate.providerId)
    if (!provider || !provider.enabledModelIds.includes(candidate.modelId)) continue
    resolved.push({ ...candidate, provider })
  }

  if (resolved.length < 2) {
    const message = 'Scrapling 预过滤需要至少两个仍可用的候选模型。'
    if (settings.failure_mode === 'stop') return jsonResponse({ stop: true, error: message }, 409)
    return jsonResponse({ text: sourceText, filtered: false, bypassed: true, reason: 'insufficient_candidates' })
  }

  const strategy = settings.strategy === 'failover' ? 'failover' : 'round_robin'
  const cursor = Math.max(0, Number(settings.rotation_cursor) || 0) % resolved.length
  const ordered = strategy === 'round_robin'
    ? [...resolved.slice(cursor), ...resolved.slice(0, cursor)]
    : resolved

  const chunks = splitSource(sourceText)
  if (chunks.length < 2) {
    return jsonResponse({ text: sourceText, filtered: false, bypassed: true, reason: 'single_chunk' })
  }

  const selected = new Set<string>()
  const allAttempts: AttemptRecord[] = []
  let lastCandidate: Candidate | null = null

  for (let offset = 0; offset < chunks.length; offset += BATCH_MAX_CHUNKS) {
    const batch = chunks.slice(offset, offset + BATCH_MAX_CHUNKS)
    const filtered = await filterBatch({
      query,
      toolName,
      batch,
      candidates: ordered,
    })
    allAttempts.push(...filtered.attempts)
    if (!filtered.candidate || filtered.keep.length === 0) {
      await updateRuntimeState(supabase, user.id, settings, allAttempts, null)
      const message = '所有预过滤候选在本次网页筛选中都失败。'
      if (settings.failure_mode === 'stop') return jsonResponse({ stop: true, error: message }, 409)
      return jsonResponse({ text: sourceText, filtered: false, bypassed: true, reason: 'all_candidates_failed' })
    }
    lastCandidate = filtered.candidate
    for (const id of filtered.keep) selected.add(id)
  }

  const idToChunk = new Map(chunks.map((chunk) => [chunk.id, chunk]))
  const expanded = new Set<number>()
  for (const id of selected) {
    const chunk = idToChunk.get(id)
    if (!chunk) continue
    expanded.add(chunk.index)
    if (chunk.index > 0) expanded.add(chunk.index - 1)
    if (chunk.index + 1 < chunks.length) expanded.add(chunk.index + 1)
  }

  const keptChunks = [...expanded]
    .sort((left, right) => left - right)
    .map((index) => chunks[index])

  const nextCursor = strategy === 'round_robin' && lastCandidate
    ? (lastCandidate.originalIndex + 1) % Math.max(1, rawCandidates.length)
    : null
  await updateRuntimeState(supabase, user.id, settings, allAttempts, nextCursor)

  if (keptChunks.length === 0 || keptChunks.length / chunks.length > 0.9) {
    return jsonResponse({
      text: sourceText,
      filtered: false,
      bypassed: true,
      reason: keptChunks.length === 0 ? 'empty_selection' : 'low_savings',
      original_chunks: chunks.length,
      kept_chunks: keptChunks.length,
    })
  }

  const filteredText = [
    '[Scrapling 预过滤：以下内容均为原始抓取文本块；中间模型只选择块编号，没有重写网页事实。]',
    ...keptChunks.map((chunk) => '[' + chunk.id + ']\n' + chunk.text),
  ].join('\n\n')

  return jsonResponse({
    text: filteredText,
    filtered: true,
    bypassed: false,
    original_chunks: chunks.length,
    kept_chunks: keptChunks.length,
    attempts: allAttempts.length,
  })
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
