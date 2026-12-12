import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { isAllowedBrowserOrigin } from '../_shared/cors.ts'
import {
  buildRuntimeFingerprint,
  estimateMessagesIncrementally,
  normalizeRuntimeMessages,
  payloadBytes,
  type RuntimeMessage,
} from '../_shared/veyr_context_runtime.ts'

const MAX_SNAPSHOT_BYTES = 512 * 1024
const MAX_SNAPSHOTS_PER_SESSION = 8

const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin ?? '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
})

const json = (origin: string | null, body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors(origin), 'Content-Type': 'application/json' },
})

const asRecordArray = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object')) : []

serve(async (req) => {
  const origin = req.headers.get('origin')
  if (origin && !isAllowedBrowserOrigin(origin)) return json(origin, { error: 'Origin not allowed' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) })
  if (req.method !== 'POST') return json(origin, { error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY')
  const authorization = req.headers.get('authorization') ?? ''
  if (!url || !anonKey || !authorization) return json(origin, { error: 'Authentication required' }, 401)

  const client = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } })
  const { data: auth, error: authError } = await client.auth.getUser(authorization.replace(/^Bearer\s+/i, ''))
  if (authError || !auth.user) return json(origin, { error: 'Authentication failed' }, 401)

  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
  const requestedTip = typeof body?.branchTipMessageId === 'string' ? body.branchTipMessageId : null
  const configFingerprint = typeof body?.configFingerprint === 'string' && body.configFingerprint
    ? body.configFingerprint
    : 'default'
  if (!sessionId) return json(origin, { error: 'sessionId is required' }, 400)

  const startedAt = performance.now()
  const { data: session, error: sessionError } = await client
    .from('sessions')
    .select('current_message_id,context_revision')
    .eq('id', sessionId)
    .eq('user_id', auth.user.id)
    .maybeSingle()
  if (sessionError || !session) return json(origin, { error: sessionError?.message ?? 'Session not found' }, 404)
  const tip = requestedTip ?? (typeof session.current_message_id === 'string' ? session.current_message_id : null)
  if (!tip) return json(origin, { messages: [], telemetry: { dbReadMessages: 0, tokenRecomputedMessages: 0 } })
  const contextRevision = Number(session.context_revision ?? 0)

  const { data: exact } = await client
    .from('veyr_context_runtime_snapshots')
    .select('history_payload,token_estimate,message_count,runtime_fingerprint,payload_bytes')
    .eq('session_id', sessionId)
    .eq('branch_tip_message_id', tip)
    .eq('context_revision', contextRevision)
    .eq('config_fingerprint', configFingerprint)
    .maybeSingle()
  if (exact) {
    return json(origin, {
      messages: exact.history_payload,
      runtimeFingerprint: exact.runtime_fingerprint,
      telemetry: {
        cache: 'exact', dbReadMessages: 0, tokenRecomputedMessages: 0,
        tokenEstimate: exact.token_estimate, payloadBytes: exact.payload_bytes,
        contextBuildMs: Math.round(performance.now() - startedAt),
      },
    })
  }

  const { data: previous } = await client
    .from('veyr_context_runtime_snapshots')
    .select('branch_tip_message_id,history_payload,token_estimate,message_count')
    .eq('session_id', sessionId)
    .eq('context_revision', contextRevision)
    .eq('config_fingerprint', configFingerprint)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  let messages: RuntimeMessage[] = []
  let cache: 'delta' | 'full' = 'full'
  let dbReadMessages = 0
  let tokenRecomputedMessages = 0
  let tokenEstimate = 0
  if (previous && typeof previous.branch_tip_message_id === 'string') {
    const { data: delta } = await client.rpc('veyr_chat_branch_delta', {
      p_session_id: sessionId,
      p_from_tip: previous.branch_tip_message_id,
      p_to_tip: tip,
    })
    const deltaRecord = delta && typeof delta === 'object' && !Array.isArray(delta) ? delta as Record<string, unknown> : null
    if (deltaRecord?.base_found === true) {
      const deltaMessages = normalizeRuntimeMessages(asRecordArray(deltaRecord.messages))
      const baseMessages = normalizeRuntimeMessages(asRecordArray(previous.history_payload))
      messages = [...baseMessages, ...deltaMessages]
      const estimate = await estimateMessagesIncrementally(deltaMessages)
      tokenEstimate = Number(previous.token_estimate ?? 0) + estimate.tokens
      tokenRecomputedMessages = estimate.recomputed
      dbReadMessages = deltaMessages.length
      cache = 'delta'
    }
  }

  if (messages.length === 0) {
    const { data, error } = await client.rpc('veyr_chat_branch_path', {
      p_session_id: sessionId,
      p_tip_message_id: tip,
    })
    if (error) return json(origin, { error: error.message }, 500)
    messages = normalizeRuntimeMessages(asRecordArray(data))
    const estimate = await estimateMessagesIncrementally(messages)
    tokenEstimate = estimate.tokens
    tokenRecomputedMessages = estimate.recomputed
    dbReadMessages = messages.length
  }

  const bytes = payloadBytes(messages)
  const runtimeFingerprint = await buildRuntimeFingerprint({
    sessionId, branchTipMessageId: tip, contextRevision, configFingerprint,
    messageCount: messages.length, tokenEstimate,
  })
  if (bytes <= MAX_SNAPSHOT_BYTES) {
    await client.from('veyr_context_runtime_snapshots').upsert({
      user_id: auth.user.id,
      session_id: sessionId,
      branch_tip_message_id: tip,
      context_revision: contextRevision,
      config_fingerprint: configFingerprint,
      runtime_fingerprint: runtimeFingerprint,
      history_payload: messages,
      token_estimate: tokenEstimate,
      message_count: messages.length,
      payload_bytes: bytes,
      metadata: { cache },
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,session_id,branch_tip_message_id,context_revision,config_fingerprint' })
    const { data: stale } = await client
      .from('veyr_context_runtime_snapshots')
      .select('id')
      .eq('session_id', sessionId)
      .order('updated_at', { ascending: false })
      .range(MAX_SNAPSHOTS_PER_SESSION, MAX_SNAPSHOTS_PER_SESSION + 31)
    const staleIds = (stale ?? []).map((row) => row.id)
    if (staleIds.length) await client.from('veyr_context_runtime_snapshots').delete().in('id', staleIds)
  }

  return json(origin, {
    messages,
    runtimeFingerprint,
    telemetry: {
      cache, dbReadMessages, tokenRecomputedMessages, tokenEstimate, payloadBytes: bytes,
      contextBuildMs: Math.round(performance.now() - startedAt), snapshotStored: bytes <= MAX_SNAPSHOT_BYTES,
    },
  })
})
