import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import { headLibraryObject, readLibraryObjectRange, type LibraryStorageProvider } from '../_shared/library_storage.ts'
import { chunkTextDocument } from '../_shared/library_text_chunker.ts'

const PARSER_VERSION = 'text-v2-range'
const DEFAULT_BATCH_SIZE = 50
const MAX_BATCH_SIZE = 200
const TEXT_CHUNK_MAX_CHARS = 4200
const RANGE_MARGIN_BYTES = 64 * 1024
const MIN_RANGE_BYTES = 128 * 1024
const MAX_RANGE_BYTES = 4 * 1024 * 1024
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: false })

const corsBase = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

const withCors = (request: Request, response: Response): Response => {
  const headers = new Headers(response.headers)
  const origin = request.headers.get('origin')
  headers.set('Access-Control-Allow-Origin', origin && isAllowedBrowserOrigin(origin) ? origin : PRIMARY_BROWSER_ORIGIN)
  for (const [key, value] of Object.entries(corsBase)) headers.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...corsBase },
})

const sha256Hex = async (text: string): Promise<string> => {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

serve(async (request) => {
  if (request.method === 'OPTIONS') return withCors(request, new Response(null, { status: 204 }))
  if (request.method !== 'POST') return withCors(request, json({ error: 'method not allowed' }, 405))

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim()
  const authorization = request.headers.get('authorization')
  const apikey = request.headers.get('apikey')?.trim()
  if (!supabaseUrl) return withCors(request, json({ error: 'Supabase environment is not configured' }, 500))
  if (!authorization || !apikey) return withCors(request, json({ error: 'missing authentication' }, 401))

  const client = createClient(supabaseUrl, apikey, {
    global: { headers: { Authorization: authorization, apikey } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user }, error: authError } = await client.auth.getUser()
  if (authError || !user?.id) return withCors(request, json({ error: 'invalid session' }, 401))

  let jobId: string | null = null
  let fileId: string | null = null
  let claimUpdatedAt: string | null = null
  try {
    const body = await request.json() as { jobId?: string; batchSize?: number }
    jobId = String(body.jobId || '').trim()
    if (!jobId) return withCors(request, json({ error: 'jobId is required' }, 400))
    const batchSize = Math.min(Math.max(Number(body.batchSize) || DEFAULT_BATCH_SIZE, 1), MAX_BATCH_SIZE)

    const { data: job, error: jobError } = await client
      .from('veyr_parse_jobs')
      .select('id,user_id,file_id,parser,status,total_units,completed_units,cursor,started_at,updated_at')
      .eq('id', jobId)
      .single()
    if (jobError || !job) return withCors(request, json({ error: 'parse job not found' }, 404))
    if (job.user_id !== user.id) return withCors(request, json({ error: 'parse job not found' }, 404))
    fileId = job.file_id
    if (job.status === 'completed' || job.status === 'cancelled') {
      return withCors(request, json({ ok: true, jobId, fileId, status: job.status, completed: job.status === 'completed' }))
    }

    const { data: file, error: fileError } = await client
      .from('veyr_library_files')
      .select('id,user_id,file_name,mime_type,storage_provider,storage_bucket,storage_path,parser,size_bytes')
      .eq('id', fileId)
      .single()
    if (fileError || !file || file.user_id !== user.id) return withCors(request, json({ error: 'library file not found' }, 404))

    const parser = String(job.parser || file.parser || '').toLowerCase()
    if (parser !== 'text' && parser !== 'markdown') {
      await client.from('veyr_parse_jobs').update({ status: 'paused', last_error: `Parser ${parser || 'unknown'} is not implemented yet` }).eq('id', jobId)
      return withCors(request, json({ error: `parser ${parser || 'unknown'} is not implemented yet`, retryable: false }, 422))
    }

    // Claim this exact job snapshot before reading bytes. A second worker can
    // supersede the claim, but then only the newest claim may advance/fail it.
    const expectedCompletedUnits = Number(job.completed_units ?? 0)
    const { data: claimedJob, error: claimError } = await client.from('veyr_parse_jobs').update({
      status: 'running',
      parser_version: PARSER_VERSION,
      started_at: job.started_at || new Date().toISOString(),
      last_error: null,
    })
      .eq('id', jobId)
      .eq('user_id', user.id)
      .eq('completed_units', expectedCompletedUnits)
      .select('id,updated_at')
      .maybeSingle()
    if (claimError) throw claimError
    if (!claimedJob?.updated_at) {
      return withCors(request, json({
        ok: false,
        jobId,
        fileId,
        status: 'stale',
        retryable: true,
        error: 'parse job advanced by another worker; retry from the latest cursor',
      }, 409))
    }
    claimUpdatedAt = String(claimedJob.updated_at)

    await client.from('veyr_library_files').update({ parse_status: 'parsing', parser_version: PARSER_VERSION }).eq('id', fileId)

    const cursor = (job.cursor && typeof job.cursor === 'object') ? job.cursor as Record<string, unknown> : {}
    const requestedChunkIndex = Number(cursor.next_chunk_index ?? job.completed_units ?? 0)
    const nextChunkIndex = Number.isInteger(requestedChunkIndex) && requestedChunkIndex >= 0
      ? requestedChunkIndex
      : expectedCompletedUnits
    const hasByteCursor = cursor.next_byte_offset !== undefined && cursor.next_byte_offset !== null
    const rawByteOffset = Number(hasByteCursor ? cursor.next_byte_offset : 0)
    if (expectedCompletedUnits > 0 && (!hasByteCursor || !Number.isInteger(rawByteOffset) || rawByteOffset < 0)) {
      throw new Error('旧解析任务缺少 byte cursor；请重新创建解析任务后续建。')
    }
    const startByte = Number.isInteger(rawByteOffset) && rawByteOffset >= 0 ? rawByteOffset : 0

    let totalBytes = typeof file.size_bytes === 'number' && file.size_bytes >= 0 ? file.size_bytes : null
    if (totalBytes === null) {
      const head = await headLibraryObject({
        userId: user.id,
        key: file.storage_path,
        provider: file.storage_provider as LibraryStorageProvider,
        bucket: file.storage_bucket,
      })
      totalBytes = head?.size ?? null
    }
    if (totalBytes === null) throw new Error('无法确定源文件大小，不能安全续建解析。')

    if (startByte >= totalBytes) {
      const now = new Date().toISOString()
      const { data: progressedJob, error: progressError } = await client.from('veyr_parse_jobs').update({
        status: 'completed',
        total_units: expectedCompletedUnits,
        completed_units: expectedCompletedUnits,
        failed_units: 0,
        cursor: { next_chunk_index: expectedCompletedUnits, next_byte_offset: totalBytes },
        finished_at: now,
        last_error: null,
      })
        .eq('id', jobId)
        .eq('user_id', user.id)
        .eq('updated_at', claimUpdatedAt)
        .select('id,completed_units,status')
        .maybeSingle()
      if (progressError) throw progressError
      if (!progressedJob) {
        return withCors(request, json({ ok: false, jobId, fileId, status: 'stale', retryable: true }, 409))
      }
      await client.from('veyr_library_files').update({
        parse_status: 'ready', parser, parser_version: PARSER_VERSION,
      }).eq('id', fileId)
      return withCors(request, json({
        ok: true, jobId, fileId, parser, status: 'completed', completed: true,
        totalChunks: expectedCompletedUnits, completedChunks: expectedCompletedUnits, nextChunkIndex: null,
      }))
    }

    const desiredBytes = Math.min(
      MAX_RANGE_BYTES,
      Math.max(MIN_RANGE_BYTES, batchSize * TEXT_CHUNK_MAX_CHARS * 4 + RANGE_MARGIN_BYTES),
    )
    const endByteInclusive = Math.min(totalBytes - 1, startByte + desiredBytes - 1)
    const response = await readLibraryObjectRange({
      userId: user.id,
      key: file.storage_path,
      start: startByte,
      endInclusive: endByteInclusive,
      provider: file.storage_provider as LibraryStorageProvider,
      bucket: file.storage_bucket,
    })
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > desiredBytes + 1024) {
      throw new Error('存储后端忽略 Range 请求，已停止解析以避免整本文件进入内存。')
    }
    const rawText = decoder.decode(bytes)
    const reachedEof = startByte + bytes.byteLength >= totalBytes
    const chunks = chunkTextDocument(rawText, {
      format: parser === 'markdown' ? 'markdown' : 'text',
      normalizeNewlines: false,
      maxChars: TEXT_CHUNK_MAX_CHARS,
    })

    // The final chunk of a non-EOF byte window may be truncated mid-paragraph;
    // keep it for the next range so chunk hashes/offsets stay deterministic.
    const stableChunks = reachedEof ? chunks : chunks.slice(0, -1)
    const selectedChunks = stableChunks.slice(0, batchSize)

    let consumedChars = 0
    if (selectedChunks.length > 0) {
      consumedChars = selectedChunks[selectedChunks.length - 1].endOffset
      const priorHeading = typeof cursor.active_heading === 'string' && cursor.active_heading.trim()
        ? cursor.active_heading.trim()
        : null
      let activeHeading = priorHeading
      const rows = await Promise.all(selectedChunks.map(async (chunk, offset) => {
        if (chunk.heading) activeHeading = chunk.heading
        return {
          user_id: user.id,
          file_id: fileId,
          chunk_index: nextChunkIndex + offset,
          content: chunk.content,
          heading: chunk.heading || activeHeading,
          chapter: null,
          page_start: null,
          page_end: null,
          start_offset: startByte + encoder.encode(rawText.slice(0, chunk.startOffset)).byteLength,
          end_offset: startByte + encoder.encode(rawText.slice(0, chunk.endOffset)).byteLength,
          token_count: chunk.tokenCount,
          content_hash: await sha256Hex(chunk.content),
          source_locator: {
            format: parser,
            byte_start: startByte + encoder.encode(rawText.slice(0, chunk.startOffset)).byteLength,
            byte_end: startByte + encoder.encode(rawText.slice(0, chunk.endOffset)).byteLength,
          },
        }
      }))
      const { error: upsertError } = await client.from('veyr_library_chunks').upsert(rows, {
        onConflict: 'user_id,file_id,chunk_index',
      })
      if (upsertError) throw upsertError
    } else if (!reachedEof) {
      // A range containing only whitespace still has to make forward progress.
      if (rawText.trim().length > 0) {
        throw new Error('解析窗口不足以形成稳定 chunk；请降低 batchSize 后重试。')
      }
      consumedChars = rawText.length
    }

    const consumedBytes = encoder.encode(rawText.slice(0, consumedChars)).byteLength
    const nextByteOffset = Math.min(totalBytes, startByte + consumedBytes)
    const completedUnits = nextChunkIndex + selectedChunks.length
    const completed = nextByteOffset >= totalBytes
    const now = new Date().toISOString()
    const activeHeading = selectedChunks.reduce<string | null>((heading, chunk) => chunk.heading || heading, (
      typeof cursor.active_heading === 'string' ? cursor.active_heading : null
    ))
    // total_units remains a conservative lower bound until EOF, then becomes exact.
    const totalUnits = completed ? completedUnits : Math.max(completedUnits + 1, Number(job.total_units ?? 0))

    const { data: progressedJob, error: progressError } = await client.from('veyr_parse_jobs').update({
      status: completed ? 'completed' : 'queued',
      total_units: totalUnits,
      completed_units: completedUnits,
      failed_units: 0,
      cursor: {
        next_chunk_index: completedUnits,
        next_byte_offset: nextByteOffset,
        active_heading: activeHeading,
      },
      finished_at: completed ? now : null,
      last_error: null,
    })
      .eq('id', jobId)
      .eq('user_id', user.id)
      .eq('updated_at', claimUpdatedAt)
      .select('id,completed_units,status')
      .maybeSingle()
    if (progressError) throw progressError
    if (!progressedJob) {
      return withCors(request, json({
        ok: false,
        jobId,
        fileId,
        status: 'stale',
        retryable: true,
        error: 'parse job claim was superseded; retry from the latest cursor',
      }, 409))
    }

    const { error: fileUpdateError } = await client.from('veyr_library_files').update({
      parse_status: completed ? 'ready' : 'partial',
      parser,
      parser_version: PARSER_VERSION,
    }).eq('id', fileId)
    if (fileUpdateError) throw fileUpdateError

    return withCors(request, json({
      ok: true,
      jobId,
      fileId,
      parser,
      status: completed ? 'completed' : 'queued',
      completed,
      totalChunks: completed ? completedUnits : null,
      completedChunks: completedUnits,
      nextChunkIndex: completed ? null : completedUnits,
      nextByteOffset: completed ? null : nextByteOffset,
    }))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    let markedFailed = false
    if (jobId) {
      try {
        let query = client.from('veyr_parse_jobs').update({ status: 'failed', last_error: message }).eq('id', jobId)
        if (claimUpdatedAt) query = query.eq('updated_at', claimUpdatedAt)
        const { data } = await query.select('id').maybeSingle()
        markedFailed = Boolean(data)
      } catch { /* best effort */ }
    }
    if (fileId && markedFailed) {
      try { await client.from('veyr_library_files').update({ parse_status: 'failed' }).eq('id', fileId) } catch { /* best effort */ }
    }
    return withCors(request, json({ error: message, retryable: true }, 500))
  }
})
