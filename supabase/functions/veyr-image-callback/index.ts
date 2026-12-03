import { createClient } from 'npm:@supabase/supabase-js@2.110.8'
import { getSupabaseAdminKey } from '../_shared/supabase_secret.ts'
import { materializeImageTaskPayload } from '../_shared/image-provider.ts'
import { failImageJob, persistImageJobResult, updateImageJobState, type ImageJobRow } from '../_shared/image-job-store.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

const readSupabaseUrl = () => {
  const value = Deno.env.get('SUPABASE_URL')?.trim() ?? ''
  if (!value) throw new Error('SUPABASE_URL is not configured')
  return value
}

const supabase = createClient(readSupabaseUrl(), getSupabaseAdminKey())

const safeEqual = (left: string, right: string) => {
  const encoder = new TextEncoder()
  const a = encoder.encode(left)
  const b = encoder.encode(right)
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index += 1) diff |= a[index] ^ b[index]
  return diff === 0
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const readString = (payload: Record<string, unknown>, keys: string[]) => {
  const records = [
    payload,
    asRecord(payload.data),
    asRecord(payload.result),
    asRecord(payload.task),
  ].filter((value): value is Record<string, unknown> => Boolean(value))
  for (const record of records) {
    for (const key of keys) {
      const value = record[key]
      if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) {
        return String(value).trim()
      }
    }
  }
  return ''
}

const successStates = new Set(['success', 'succeeded', 'completed', 'complete', 'done', 'finished'])
const failureStates = new Set(['fail', 'failed', 'failure', 'error', 'cancelled', 'canceled', 'rejected', 'expired'])

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const url = new URL(req.url)
  const jobId = url.searchParams.get('job')?.trim() ?? ''
  const token = url.searchParams.get('token')?.trim() ?? ''
  if (!jobId || !token) return json({ error: 'missing_callback_capability' }, 401)

  const { data, error } = await supabase
    .from('veyr_image_jobs')
    .select('*')
    .eq('id', jobId)
    .maybeSingle()
  if (error) return json({ error: 'job_lookup_failed' }, 500)
  const job = data as ImageJobRow | null
  if (!job || !safeEqual(token, job.callback_token)) {
    return json({ error: 'invalid_callback_capability' }, 401)
  }
  if (job.status === 'success' && job.asset_id) {
    return json({ ok: true, duplicate: true, job_id: job.id, asset_id: job.asset_id })
  }

  let payload: Record<string, unknown>
  try {
    const raw = await req.json()
    const record = asRecord(raw)
    if (!record) return json({ error: 'invalid_json_body' }, 400)
    payload = record
  } catch {
    return json({ error: 'invalid_json_body' }, 400)
  }

  const taskId = readString(payload, ['taskId', 'task_id', 'id'])
  const status = readString(payload, ['status', 'state']).toLowerCase()
  if (job.provider_task_id && taskId && job.provider_task_id !== taskId) {
    return json({ error: 'provider_task_mismatch' }, 409)
  }

  await updateImageJobState(supabase, job.id, {
    status: successStates.has(status)
      ? 'processing'
      : failureStates.has(status)
        ? 'fail'
        : 'processing',
    provider_status: status || job.provider_status || 'callback',
    ...(taskId ? { provider_task_id: taskId } : {}),
  })

  if (failureStates.has(status)) {
    await failImageJob(
      supabase,
      job.id,
      readString(payload, ['error', 'message', 'detail']) || `Provider task failed: ${status}`,
      { terminal: true, providerStatus: status },
    )
    return json({ ok: true, job_id: job.id, status: 'fail' })
  }

  const generated = await materializeImageTaskPayload(payload)
  if (!generated) {
    if (successStates.has(status)) {
      await failImageJob(
        supabase,
        job.id,
        'Provider callback reported success but contained no readable image result.',
        { terminal: true, providerStatus: status || 'success' },
      )
      return json({ ok: false, job_id: job.id, status: 'fail', error: 'missing_image_result' }, 422)
    }
    return json({ ok: true, job_id: job.id, status: status || 'processing' })
  }

  const saved = await persistImageJobResult(supabase, job.id, generated)
  return json({
    ok: true,
    job_id: job.id,
    status: 'success',
    asset_id: saved.assetId,
  })
})
