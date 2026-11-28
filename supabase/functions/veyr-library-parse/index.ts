import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import {
  getLibraryObjectFetchDescriptor,
  headLibraryObject,
  readLibraryObject,
  readLibraryObjectRange,
  writeLibraryObject,
  type LibraryStorageProvider,
} from '../_shared/library_storage.ts'
import { chunkTextDocument } from '../_shared/library_text_chunker.ts'
import {
  createPreparedChunkRecords,
  parsePreparedChunkLines,
  serializePreparedChunkRecords,
} from '../_shared/library_prepared_chunks.ts'
import {
  parseDocxDocument,
  parseEpubDocument,
  parsePdfDocument,
  openPdfDocument,
  extractPdfPageText,
  extractPdfScanImage,
  getPdfDocumentTitle,
  type BinaryParserName,
} from '../_shared/library_binary_document_parser.ts'

const TEXT_PARSER_VERSION = 'text-v2-range'
const BINARY_PARSER_VERSIONS: Record<BinaryParserName, string> = {
  pdf: 'pdf-v2-page-ocr',
  docx: 'docx-v1-mammoth-sidecar',
  epub: 'epub-v1-jszip-sidecar',
}
const DEFAULT_BATCH_SIZE = 50
const MAX_BATCH_SIZE = 200
const TEXT_CHUNK_MAX_CHARS = 4200
const RANGE_MARGIN_BYTES = 64 * 1024
const MIN_RANGE_BYTES = 128 * 1024
const MAX_RANGE_BYTES = 4 * 1024 * 1024
const PREPARED_RANGE_BYTES = 1024 * 1024
const MAX_ARCHIVE_SOURCE_BYTES = 48 * 1024 * 1024
const PDF_PAGES_PER_BATCH = 8
const PDF_OCR_PAGES_PER_BATCH = 2
const PDF_OCR_MAX_IMAGE_BYTES = 8 * 1024 * 1024
const PDF_OCR_MAX_OUTPUT_TOKENS = 7000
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

const describeParseError = (error: unknown): string => {
  if (error instanceof Error) return error.message || error.name || 'Unknown parser error'
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const row = error as Record<string, unknown>
    const keys = ['name', 'message', 'code', 'details', 'hint', 'reason', 'error']
    const parts = keys
      .map((key) => row[key])
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim())
    if (parts.length) return [...new Set(parts)].join(' · ')
    try {
      const serialized = JSON.stringify(error)
      if (serialized && serialized !== '{}') return serialized.slice(0, 1000)
    } catch {
      // Fall through to the generic label below.
    }
  }
  const fallback = String(error)
  return fallback === '[object Object]' ? 'Unknown structured parser error' : fallback
}

const sha256Hex = async (text: string): Promise<string> => {
  const bytes = encoder.encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const parserVersionFor = (parser: string) =>
  parser === 'pdf' || parser === 'docx' || parser === 'epub'
    ? BINARY_PARSER_VERSIONS[parser]
    : TEXT_PARSER_VERSION

const isBinaryParser = (parser: string): parser is BinaryParserName =>
  parser === 'pdf' || parser === 'docx' || parser === 'epub'

/* eslint-disable @typescript-eslint/no-explicit-any */
// Local schema generics are erased only at the SDK-version boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type UserClient = SupabaseClient<any, 'public', any>
/* eslint-enable @typescript-eslint/no-explicit-any */
type ParseJobRow = {
  id: string
  user_id: string
  file_id: string
  parser: string | null
  parser_version: string | null
  status: string
  total_units: number | null
  completed_units: number | null
  cursor: Record<string, unknown> | null
  metadata?: Record<string, unknown> | null
  started_at: string | null
  updated_at: string
}
type LibraryFileRow = {
  id: string
  user_id: string
  file_name: string
  mime_type: string | null
  storage_provider: string
  storage_bucket: string
  storage_path: string
  parser: string | null
  size_bytes: number | null
  metadata?: Record<string, unknown> | null
}

const normalizeCapabilityKey = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, '_')

const supportsVision = (capabilities: unknown): boolean => {
  if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) return false
  const enabled = new Set(
    Object.entries(capabilities as Record<string, unknown>)
      .filter(([, value]) => value === true)
      .map(([key]) => normalizeCapabilityKey(key)),
  )
  return ['vision', 'image', 'images', 'image_input', 'multimodal'].some((key) => enabled.has(key))
}

type OcrVisionModel = { modelId: string }

const resolveOcrVisionModel = async (
  client: UserClient,
  userId: string,
): Promise<OcrVisionModel | null> => {
  const { data: provider, error: providerError } = await client
    .from('llm_providers')
    .select('id')
    .eq('user_id', userId)
    .eq('active', true)
    .order('priority', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (providerError) throw providerError
  if (!provider?.id) return null

  const { data: models, error: modelsError } = await client
    .from('enabled_models')
    .select('model_id,is_default,capabilities,enabled_at')
    .eq('user_id', userId)
    .eq('provider_id', provider.id)
    .order('is_default', { ascending: false })
    .order('enabled_at', { ascending: true })
  if (modelsError) throw modelsError
  const vision = (models ?? []).find((row) =>
    typeof row.model_id === 'string' && row.model_id.trim() && supportsVision(row.capabilities)
  )
  return vision?.model_id ? { modelId: String(vision.model_id).trim() } : null
}

const bytesToBase64 = (bytes: Uint8Array): string => {
  const chunkSize = 0x8000
  let binary = ''
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(bytes.byteLength, offset + chunkSize))
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

const extractChatCompletionText = (payload: unknown): string => {
  if (!payload || typeof payload !== 'object') return ''
  const choices = Array.isArray((payload as Record<string, unknown>).choices)
    ? (payload as Record<string, unknown>).choices as unknown[]
    : []
  const first = choices[0]
  if (!first || typeof first !== 'object') return ''
  const message = (first as Record<string, unknown>).message
  if (!message || typeof message !== 'object') return ''
  const content = (message as Record<string, unknown>).content
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content.map((part) => {
    if (!part || typeof part !== 'object') return ''
    const row = part as Record<string, unknown>
    return typeof row.text === 'string' ? row.text : typeof row.content === 'string' ? row.content : ''
  }).filter(Boolean).join('\n').trim()
}

const ocrPdfPage = async (args: {
  supabaseUrl: string
  authorization: string
  apikey: string
  modelId: string
  pageNumber: number
  image: Uint8Array
}): Promise<string> => {
  if (args.image.byteLength > PDF_OCR_MAX_IMAGE_BYTES) {
    throw new Error(`PDF 第 ${args.pageNumber} 页扫描图超过 8MB，当前视觉 OCR 保护上限无法安全发送。`)
  }
  const imageDataUrl = `data:image/png;base64,${bytesToBase64(args.image)}`
  const response = await fetch(`${args.supabaseUrl}/functions/v1/openrouter-chat`, {
    method: 'POST',
    headers: {
      Authorization: args.authorization,
      apikey: args.apikey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      module: 'library-ocr',
      modelId: args.modelId,
      stream: false,
      temperature: 0,
      max_tokens: PDF_OCR_MAX_OUTPUT_TOKENS,
      messages: [
        {
          role: 'system',
          content: 'You are a document OCR transcriber. Return only the faithfully transcribed visible text. Preserve reading order and useful line breaks. Do not summarize, explain, translate, or add missing text.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: `Transcribe page ${args.pageNumber}. If the page contains no readable text, return an empty response.` },
            { type: 'image_url', image_url: { url: imageDataUrl, detail: 'high' } },
          ],
        },
      ],
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(90_000),
  })
  if (!response.ok) {
    const body = await response.text()
    throw new Error(`PDF OCR 请求失败（${response.status}）：${body.slice(0, 500)}`)
  }
  return extractChatCompletionText(await response.json())
}

const pausePdfForOcr = async (args: {
  client: UserClient
  userId: string
  jobId: string
  fileId: string
  claimUpdatedAt: string
  cursor: Record<string, unknown>
  completedUnits: number
  message: string
  pageCount: number
  metadata: Record<string, unknown>
}) => {
  const { data: paused, error } = await args.client.from('veyr_parse_jobs').update({
    status: 'paused',
    completed_units: args.completedUnits,
    total_units: Math.max(args.completedUnits + 1, Number(args.metadata.total_chunks_hint ?? 0)),
    cursor: args.cursor,
    metadata: args.metadata,
    last_error: args.message,
  })
    .eq('id', args.jobId)
    .eq('user_id', args.userId)
    .eq('updated_at', args.claimUpdatedAt)
    .select('id')
    .maybeSingle()
  if (error) throw error
  if (!paused) return { ok: false, status: 'stale', retryable: true, error: 'parse job claim was superseded' }
  await args.client.from('veyr_library_files').update({
    parse_status: 'partial',
    parser: 'pdf',
    parser_version: BINARY_PARSER_VERSIONS.pdf,
    page_count: args.pageCount,
  }).eq('id', args.fileId).eq('user_id', args.userId)
  return { ok: true, status: 'paused', completed: false, retryable: true, error: args.message }
}

const processPdfBatch = async (args: {
  client: UserClient
  userId: string
  job: ParseJobRow
  file: LibraryFileRow
  claimUpdatedAt: string
  batchSize: number
  supabaseUrl: string
  authorization: string
  apikey: string
}) => {
  const descriptor = await getLibraryObjectFetchDescriptor({
    userId: args.userId,
    key: args.file.storage_path,
    provider: args.file.storage_provider as LibraryStorageProvider,
    bucket: args.file.storage_bucket,
    expiresInSeconds: 1800,
  })
  const pdf = await openPdfDocument(descriptor)
  const cursor = args.job.cursor && typeof args.job.cursor === 'object'
    ? args.job.cursor as Record<string, unknown>
    : {}
  const nextPageRaw = Number(cursor.next_page ?? 1)
  const nextChunkRaw = Number(cursor.next_chunk_index ?? args.job.completed_units ?? 0)
  const nextPage = Number.isInteger(nextPageRaw) && nextPageRaw >= 1 ? nextPageRaw : 1
  const nextChunkIndex = Number.isInteger(nextChunkRaw) && nextChunkRaw >= 0 ? nextChunkRaw : 0
  const metadata = args.job.metadata && typeof args.job.metadata === 'object'
    ? { ...args.job.metadata }
    : {}
  let ocrModel: OcrVisionModel | null | undefined
  let pageNumber = nextPage
  let chunkIndex = nextChunkIndex
  let ocrPagesThisBatch = 0
  let ocrPagesTotal = Number(cursor.ocr_pages_total ?? 0)
  const warnings = Array.isArray(metadata.parser_warnings)
    ? metadata.parser_warnings.filter((value): value is string => typeof value === 'string').slice(-50)
    : []
  const rows: Array<Record<string, unknown>> = []

  try {
    const pageBudget = Math.min(PDF_PAGES_PER_BATCH, Math.max(1, Math.ceil(args.batchSize / 8)))
    let processedPages = 0
    while (pageNumber <= pdf.numPages && processedPages < pageBudget) {
      let text = await extractPdfPageText(pdf, pageNumber)
      let ocrUsed = false
      if (!text) {
        const scan = await extractPdfScanImage(pdf, pageNumber)
        if (scan) {
          if (ocrModel === undefined) ocrModel = await resolveOcrVisionModel(args.client, args.userId)
          if (!ocrModel) {
            const pausedCursor = {
              ...cursor,
              next_page: pageNumber,
              next_chunk_index: chunkIndex,
              ocr_pages_total: ocrPagesTotal,
            }
            const message = `PDF 第 ${pageNumber} 页是扫描页；当前 active Provider 没有启用 vision/image_input 模型。配置视觉模型后可从本页继续。`
            return await pausePdfForOcr({
              client: args.client,
              userId: args.userId,
              jobId: args.job.id,
              fileId: args.file.id,
              claimUpdatedAt: args.claimUpdatedAt,
              cursor: pausedCursor,
              completedUnits: chunkIndex,
              message,
              pageCount: pdf.numPages,
              metadata: { ...metadata, parser_warnings: warnings, ocr_required_page: pageNumber },
            })
          }
          if (ocrPagesThisBatch >= PDF_OCR_PAGES_PER_BATCH) break
          text = await ocrPdfPage({
            supabaseUrl: args.supabaseUrl,
            authorization: args.authorization,
            apikey: args.apikey,
            modelId: ocrModel.modelId,
            pageNumber,
            image: scan.data,
          })
          ocrUsed = true
          ocrPagesThisBatch += 1
          ocrPagesTotal += 1
        }
      }

      if (text) {
        const records = createPreparedChunkRecords([{
          text,
          pageStart: pageNumber,
          pageEnd: pageNumber,
          locator: { page: pageNumber, ...(ocrUsed ? { ocr: true, ocr_model: ocrModel?.modelId ?? null } : {}) },
        }], 'pdf', TEXT_CHUNK_MAX_CHARS)
        for (const record of records) {
          rows.push({
            user_id: args.userId,
            file_id: args.file.id,
            chunk_index: chunkIndex,
            content: record.content,
            heading: record.heading,
            chapter: record.chapter,
            page_start: record.pageStart,
            page_end: record.pageEnd,
            start_offset: null,
            end_offset: null,
            token_count: record.tokenCount,
            content_hash: await sha256Hex(record.content),
            source_locator: record.sourceLocator,
          })
          chunkIndex += 1
        }
      } else {
        warnings.push(`第 ${pageNumber} 页没有可索引文字。`)
      }
      pageNumber += 1
      processedPages += 1
    }

    if (rows.length > 0) {
      const { error: upsertError } = await args.client.from('veyr_library_chunks').upsert(rows, {
        onConflict: 'user_id,file_id,chunk_index',
      })
      if (upsertError) throw upsertError
    }

    const completed = pageNumber > pdf.numPages
    const title = typeof metadata.extracted_title === 'string' && metadata.extracted_title.trim()
      ? metadata.extracted_title
      : await getPdfDocumentTitle(pdf)
    const nextCursor = {
      ...cursor,
      next_page: pageNumber,
      next_chunk_index: chunkIndex,
      ocr_pages_total: ocrPagesTotal,
    }
    const nextMetadata = {
      ...metadata,
      extracted_title: title,
      parser_warnings: warnings.slice(-100),
      ocr_pages_total: ocrPagesTotal,
      ocr_model_id: ocrModel?.modelId ?? metadata.ocr_model_id ?? null,
      pdf_pages_processed: Math.min(pdf.numPages, pageNumber - 1),
      pdf_page_count: pdf.numPages,
    }
    const now = new Date().toISOString()
    const { data: progressed, error: progressError } = await args.client.from('veyr_parse_jobs').update({
      status: completed ? 'completed' : 'queued',
      parser_version: BINARY_PARSER_VERSIONS.pdf,
      total_units: completed ? chunkIndex : Math.max(chunkIndex + 1, Number(args.job.total_units ?? 0)),
      completed_units: chunkIndex,
      failed_units: 0,
      cursor: nextCursor,
      metadata: nextMetadata,
      finished_at: completed ? now : null,
      last_error: null,
    })
      .eq('id', args.job.id)
      .eq('user_id', args.userId)
      .eq('updated_at', args.claimUpdatedAt)
      .select('id')
      .maybeSingle()
    if (progressError) throw progressError
    if (!progressed) return { ok: false, status: 'stale', retryable: true, error: 'parse job claim was superseded' }

    const { error: fileError } = await args.client.from('veyr_library_files').update({
      parse_status: completed ? 'ready' : 'partial',
      parser: 'pdf',
      parser_version: BINARY_PARSER_VERSIONS.pdf,
      page_count: pdf.numPages,
      metadata: { ...(args.file.metadata || {}), pdf_title: title, ocr_pages_total: ocrPagesTotal },
    }).eq('id', args.file.id).eq('user_id', args.userId)
    if (fileError) throw fileError

    return {
      ok: true,
      status: completed ? 'completed' : 'queued',
      completed,
      completedChunks: chunkIndex,
      totalChunks: completed ? chunkIndex : null,
      nextChunkIndex: completed ? null : chunkIndex,
      nextPage: completed ? null : pageNumber,
      pageCount: pdf.numPages,
      ocrPages: ocrPagesTotal,
    }
  } finally {
    pdf.cleanup?.()
    await pdf.destroy?.().catch(() => undefined)
  }
}

const prepareBinarySidecar = async (args: {
  client: UserClient
  userId: string
  job: ParseJobRow
  file: LibraryFileRow
  parser: BinaryParserName
  parserVersion: string
  claimUpdatedAt: string
}) => {
  const { client, userId, job, file, parser, parserVersion } = args
  const provider = file.storage_provider as LibraryStorageProvider
  let document
  if (parser === 'pdf') {
    const descriptor = await getLibraryObjectFetchDescriptor({
      userId,
      key: file.storage_path,
      provider,
      bucket: file.storage_bucket,
      expiresInSeconds: 1800,
    })
    document = await parsePdfDocument(descriptor)
  } else {
    if (typeof file.size_bytes === 'number' && file.size_bytes > MAX_ARCHIVE_SOURCE_BYTES) {
      throw new Error(`${parser.toUpperCase()} 文件超过 48MB；请等待大文件专用 worker，当前 Edge parser 不会整包载入。`)
    }
    const response = await readLibraryObject({
      userId,
      key: file.storage_path,
      provider,
      bucket: file.storage_bucket,
    })
    const bytes = new Uint8Array(await response.arrayBuffer())
    document = parser === 'docx' ? await parseDocxDocument(bytes) : await parseEpubDocument(bytes)
  }

  const records = createPreparedChunkRecords(document.sections, parser, TEXT_CHUNK_MAX_CHARS)
  if (!records.length) {
    throw new Error('没有提取到可索引正文')
  }
  const sidecar = serializePreparedChunkRecords(records)
  const sidecarKey = `derived/${file.id}/${job.id}/${parserVersion}/chunks.ndjson`
  const stored = await writeLibraryObject({
    userId,
    key: sidecarKey,
    body: sidecar,
    contentType: 'application/x-ndjson; charset=utf-8',
    provider,
    bucket: file.storage_bucket,
    upsert: true,
  })
  const nextCursor = {
    prepared_key: stored.key,
    prepared_size_bytes: sidecar.byteLength,
    prepared_total_chunks: records.length,
    next_prepared_byte_offset: 0,
    next_chunk_index: 0,
  }
  const metadata = {
    ...(job.metadata || {}),
    extracted_title: document.title,
    parser_warnings: document.warnings,
    prepared_key: stored.key,
  }
  const { data: preparedJob, error: prepareError } = await client.from('veyr_parse_jobs').update({
    status: 'queued',
    parser_version: parserVersion,
    total_units: records.length,
    completed_units: 0,
    failed_units: 0,
    cursor: nextCursor,
    metadata,
    last_error: null,
  })
    .eq('id', job.id)
    .eq('user_id', userId)
    .eq('updated_at', args.claimUpdatedAt)
    .select('id,updated_at,total_units,completed_units,cursor')
    .maybeSingle()
  if (prepareError) throw prepareError
  if (!preparedJob?.updated_at) throw new Error('parse job claim was superseded during binary preparation')

  const filePatch: Record<string, unknown> = {
    parse_status: 'partial',
    parser,
    parser_version: parserVersion,
  }
  if (typeof document.pageCount === 'number') filePatch.page_count = document.pageCount
  const { error: fileError } = await client.from('veyr_library_files').update(filePatch).eq('id', file.id).eq('user_id', userId)
  if (fileError) throw fileError

  return {
    cursor: nextCursor,
    totalUnits: records.length,
    completedUnits: 0,
    claimUpdatedAt: String(preparedJob.updated_at),
    warnings: document.warnings,
  }
}

const consumePreparedSidecar = async (args: {
  client: UserClient
  userId: string
  jobId: string
  fileId: string
  parser: BinaryParserName
  parserVersion: string
  provider: LibraryStorageProvider
  bucket: string
  cursor: Record<string, unknown>
  totalUnits: number
  completedUnits: number
  claimUpdatedAt: string
  batchSize: number
}) => {
  const preparedKey = typeof args.cursor.prepared_key === 'string' ? args.cursor.prepared_key : ''
  const preparedSize = Number(args.cursor.prepared_size_bytes ?? 0)
  const startByte = Number(args.cursor.next_prepared_byte_offset ?? 0)
  const nextChunkIndex = Number(args.cursor.next_chunk_index ?? args.completedUnits)
  if (!preparedKey || !Number.isInteger(preparedSize) || preparedSize < 0) throw new Error('binary parser sidecar cursor is invalid')
  if (!Number.isInteger(startByte) || startByte < 0 || !Number.isInteger(nextChunkIndex) || nextChunkIndex < 0) {
    throw new Error('binary parser resume cursor is invalid')
  }

  if (nextChunkIndex >= args.totalUnits || startByte >= preparedSize) {
    const now = new Date().toISOString()
    const { data, error } = await args.client.from('veyr_parse_jobs').update({
      status: 'completed',
      completed_units: args.totalUnits,
      failed_units: 0,
      finished_at: now,
      last_error: null,
    })
      .eq('id', args.jobId)
      .eq('user_id', args.userId)
      .eq('updated_at', args.claimUpdatedAt)
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!data) throw new Error('parse job claim was superseded before completion')
    await args.client.from('veyr_library_files').update({
      parse_status: 'ready', parser: args.parser, parser_version: args.parserVersion,
    }).eq('id', args.fileId).eq('user_id', args.userId)
    return {
      ok: true, status: 'completed', completed: true,
      totalChunks: args.totalUnits, completedChunks: args.totalUnits,
    }
  }

  const endInclusive = Math.min(preparedSize - 1, startByte + PREPARED_RANGE_BYTES - 1)
  const response = await readLibraryObjectRange({
    userId: args.userId,
    key: preparedKey,
    start: startByte,
    endInclusive,
    provider: args.provider,
    bucket: args.bucket,
  })
  const bytes = new Uint8Array(await response.arrayBuffer())
  const reachedEof = startByte + bytes.byteLength >= preparedSize
  const rawText = decoder.decode(bytes)
  const stableEnd = reachedEof ? rawText.length : rawText.lastIndexOf('\n') + 1
  if (stableEnd <= 0) throw new Error('prepared chunk range did not contain a complete record')
  const stableText = rawText.slice(0, stableEnd)
  const lines = stableText.split('\n').filter((line) => line.trim()).slice(0, args.batchSize)
  if (!lines.length) throw new Error('prepared sidecar contained no chunk records')
  const consumedText = `${lines.join('\n')}\n`
  const records = parsePreparedChunkLines(consumedText)
  const rows = await Promise.all(records.map(async (record, offset) => ({
    user_id: args.userId,
    file_id: args.fileId,
    chunk_index: nextChunkIndex + offset,
    content: record.content,
    heading: record.heading,
    chapter: record.chapter,
    page_start: record.pageStart,
    page_end: record.pageEnd,
    start_offset: null,
    end_offset: null,
    token_count: record.tokenCount,
    content_hash: await sha256Hex(record.content),
    source_locator: record.sourceLocator,
  })))
  const { error: upsertError } = await args.client.from('veyr_library_chunks').upsert(rows, {
    onConflict: 'user_id,file_id,chunk_index',
  })
  if (upsertError) throw upsertError

  const consumedBytes = encoder.encode(consumedText).byteLength
  const completedUnits = nextChunkIndex + records.length
  const nextByteOffset = startByte + consumedBytes
  const completed = completedUnits >= args.totalUnits || nextByteOffset >= preparedSize
  const now = new Date().toISOString()
  const nextCursor = {
    ...args.cursor,
    next_chunk_index: completedUnits,
    next_prepared_byte_offset: nextByteOffset,
  }
  const { data: progressedJob, error: progressError } = await args.client.from('veyr_parse_jobs').update({
    status: completed ? 'completed' : 'queued',
    completed_units: completed ? args.totalUnits : completedUnits,
    failed_units: 0,
    cursor: nextCursor,
    finished_at: completed ? now : null,
    last_error: null,
  })
    .eq('id', args.jobId)
    .eq('user_id', args.userId)
    .eq('updated_at', args.claimUpdatedAt)
    .select('id,updated_at,completed_units,status')
    .maybeSingle()
  if (progressError) throw progressError
  if (!progressedJob) {
    return { ok: false, status: 'stale', retryable: true, error: 'parse job claim was superseded; retry from latest cursor' }
  }
  const { error: fileUpdateError } = await args.client.from('veyr_library_files').update({
    parse_status: completed ? 'ready' : 'partial',
    parser: args.parser,
    parser_version: args.parserVersion,
  }).eq('id', args.fileId).eq('user_id', args.userId)
  if (fileUpdateError) throw fileUpdateError

  return {
    ok: true,
    status: completed ? 'completed' : 'queued',
    completed,
    totalChunks: args.totalUnits,
    completedChunks: completed ? args.totalUnits : completedUnits,
    nextChunkIndex: completed ? null : completedUnits,
  }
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

    const { data: rawJob, error: jobError } = await client
      .from('veyr_parse_jobs')
      .select('id,user_id,file_id,parser,parser_version,status,total_units,completed_units,cursor,metadata,started_at,updated_at')
      .eq('id', jobId)
      .single()
    const job = rawJob as ParseJobRow | null
    if (jobError || !job) return withCors(request, json({ error: 'parse job not found' }, 404))
    if (job.user_id !== user.id) return withCors(request, json({ error: 'parse job not found' }, 404))
    fileId = job.file_id
    if (job.status === 'completed' || job.status === 'cancelled') {
      return withCors(request, json({ ok: true, jobId, fileId, status: job.status, completed: job.status === 'completed' }))
    }

    const { data: rawFile, error: fileError } = await client
      .from('veyr_library_files')
      .select('id,user_id,file_name,mime_type,storage_provider,storage_bucket,storage_path,parser,size_bytes,metadata')
      .eq('id', fileId)
      .single()
    const file = rawFile as LibraryFileRow | null
    if (fileError || !file || file.user_id !== user.id) return withCors(request, json({ error: 'library file not found' }, 404))

    const parser = String(job.parser || file.parser || '').toLowerCase()
    const supported = parser === 'text' || parser === 'markdown' || isBinaryParser(parser)
    if (!supported) {
      await client.from('veyr_parse_jobs').update({ status: 'paused', last_error: `Parser ${parser || 'unknown'} is not implemented yet` }).eq('id', jobId)
      await client.from('veyr_library_files').update({ parse_status: 'unsupported' }).eq('id', fileId).eq('user_id', user.id)
      return withCors(request, json({ error: `parser ${parser || 'unknown'} is not implemented yet`, retryable: false }, 422))
    }
    const parserVersion = parserVersionFor(parser)

    let expectedCompletedUnits = Number(job.completed_units ?? 0)
    if (job.parser_version && job.parser_version !== parserVersion) {
      const previousParserVersion = job.parser_version
      const { data: resetRows, error: resetError } = await client.rpc('veyr_reset_library_parse_for_version', {
        p_job_id: jobId,
        p_expected_updated_at: job.updated_at,
        p_parser_version: parserVersion,
      })
      if (resetError) throw resetError
      const resetRow = Array.isArray(resetRows) ? resetRows[0] : resetRows
      const resetUpdatedAt = resetRow && typeof resetRow === 'object'
        ? (resetRow as { updated_at?: unknown }).updated_at
        : null
      if (typeof resetUpdatedAt !== 'string' || !resetUpdatedAt) {
        return withCors(request, json({
          ok: false, jobId, fileId, status: 'stale', retryable: true,
          error: 'parse job changed while upgrading parser version; retry from latest state',
        }, 409))
      }
      job.parser_version = parserVersion
      job.completed_units = 0
      job.total_units = 0
      job.cursor = {}
      job.metadata = {
        ...(job.metadata || {}),
        parser_upgraded_from: previousParserVersion,
      }
      job.updated_at = resetUpdatedAt
      expectedCompletedUnits = 0
    }

    const { data: claimedJob, error: claimError } = await client.from('veyr_parse_jobs').update({
      status: 'running',
      parser_version: parserVersion,
      started_at: job.started_at || new Date().toISOString(),
      last_error: null,
    })
      .eq('id', jobId)
      .eq('user_id', user.id)
      .eq('completed_units', expectedCompletedUnits)
      .eq('updated_at', job.updated_at)
      .select('id,updated_at')
      .maybeSingle()
    if (claimError) throw claimError
    if (!claimedJob?.updated_at) {
      return withCors(request, json({
        ok: false, jobId, fileId, status: 'stale', retryable: true,
        error: 'parse job advanced by another worker; retry from the latest cursor',
      }, 409))
    }
    claimUpdatedAt = String(claimedJob.updated_at)

    await client.from('veyr_library_files').update({ parse_status: 'parsing', parser_version: parserVersion }).eq('id', fileId).eq('user_id', user.id)

    let cursor = (job.cursor && typeof job.cursor === 'object') ? job.cursor as Record<string, unknown> : {}
    if (isBinaryParser(parser)) {
      if (parser === 'pdf') {
        const result = await processPdfBatch({
          client,
          userId: user.id,
          job,
          file,
          claimUpdatedAt,
          batchSize,
          supabaseUrl,
          authorization,
          apikey,
        })
        const status = result.status === 'stale' ? 409 : 200
        return withCors(request, json({ jobId, fileId, parser, ...result }, status))
      }

      let totalUnits = Number(job.total_units ?? 0)
      let completedUnits = expectedCompletedUnits
      if (typeof cursor.prepared_key !== 'string' || !cursor.prepared_key) {
        const prepared = await prepareBinarySidecar({
          client,
          userId: user.id,
          job,
          file,
          parser,
          parserVersion,
          claimUpdatedAt,
        })
        cursor = prepared.cursor
        totalUnits = prepared.totalUnits
        completedUnits = prepared.completedUnits
        claimUpdatedAt = prepared.claimUpdatedAt
      }
      const result = await consumePreparedSidecar({
        client,
        userId: user.id,
        jobId,
        fileId,
        parser,
        parserVersion,
        provider: file.storage_provider as LibraryStorageProvider,
        bucket: file.storage_bucket,
        cursor,
        totalUnits,
        completedUnits,
        claimUpdatedAt,
        batchSize,
      })
      const status = result.status === 'stale' ? 409 : 200
      return withCors(request, json({ jobId, fileId, parser, ...result }, status))
    }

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
      if (!progressedJob) return withCors(request, json({ ok: false, jobId, fileId, status: 'stale', retryable: true }, 409))
      await client.from('veyr_library_files').update({
        parse_status: 'ready', parser, parser_version: parserVersion,
      }).eq('id', fileId).eq('user_id', user.id)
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
    if (bytes.byteLength > desiredBytes + 1024) throw new Error('存储后端忽略 Range 请求，已停止解析以避免整本文件进入内存。')
    const rawText = decoder.decode(bytes)
    const reachedEof = startByte + bytes.byteLength >= totalBytes
    const chunks = chunkTextDocument(rawText, {
      format: parser === 'markdown' ? 'markdown' : 'text',
      normalizeNewlines: false,
      maxChars: TEXT_CHUNK_MAX_CHARS,
    })
    const stableChunks = reachedEof ? chunks : chunks.slice(0, -1)
    const selectedChunks = stableChunks.slice(0, batchSize)

    let consumedChars = 0
    if (selectedChunks.length > 0) {
      consumedChars = selectedChunks[selectedChunks.length - 1].endOffset
      const priorHeading = typeof cursor.active_heading === 'string' && cursor.active_heading.trim() ? cursor.active_heading.trim() : null
      let activeHeading = priorHeading
      const rows = await Promise.all(selectedChunks.map(async (chunk, offset) => {
        if (chunk.heading) activeHeading = chunk.heading
        const chunkStartByte = startByte + encoder.encode(rawText.slice(0, chunk.startOffset)).byteLength
        const chunkEndByte = startByte + encoder.encode(rawText.slice(0, chunk.endOffset)).byteLength
        return {
          user_id: user.id,
          file_id: fileId,
          chunk_index: nextChunkIndex + offset,
          content: chunk.content,
          heading: chunk.heading || activeHeading,
          chapter: null,
          page_start: null,
          page_end: null,
          start_offset: chunkStartByte,
          end_offset: chunkEndByte,
          token_count: chunk.tokenCount,
          content_hash: await sha256Hex(chunk.content),
          source_locator: { format: parser, byte_start: chunkStartByte, byte_end: chunkEndByte },
        }
      }))
      const { error: upsertError } = await client.from('veyr_library_chunks').upsert(rows, { onConflict: 'user_id,file_id,chunk_index' })
      if (upsertError) throw upsertError
    } else if (!reachedEof) {
      if (rawText.trim().length > 0) throw new Error('解析窗口不足以形成稳定 chunk；请降低 batchSize 后重试。')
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
    const totalUnits = completed ? completedUnits : Math.max(completedUnits + 1, Number(job.total_units ?? 0))

    const { data: progressedJob, error: progressError } = await client.from('veyr_parse_jobs').update({
      status: completed ? 'completed' : 'queued',
      total_units: totalUnits,
      completed_units: completedUnits,
      failed_units: 0,
      cursor: { next_chunk_index: completedUnits, next_byte_offset: nextByteOffset, active_heading: activeHeading },
      finished_at: completed ? now : null,
      last_error: null,
    })
      .eq('id', jobId)
      .eq('user_id', user.id)
      .eq('updated_at', claimUpdatedAt)
      .select('id,completed_units,status')
      .maybeSingle()
    if (progressError) throw progressError
    if (!progressedJob) return withCors(request, json({ ok: false, jobId, fileId, status: 'stale', retryable: true, error: 'parse job claim was superseded; retry from the latest cursor' }, 409))

    const { error: fileUpdateError } = await client.from('veyr_library_files').update({
      parse_status: completed ? 'ready' : 'partial', parser, parser_version: parserVersion,
    }).eq('id', fileId).eq('user_id', user.id)
    if (fileUpdateError) throw fileUpdateError

    return withCors(request, json({
      ok: true, jobId, fileId, parser,
      status: completed ? 'completed' : 'queued', completed,
      totalChunks: completed ? completedUnits : null,
      completedChunks: completedUnits,
      nextChunkIndex: completed ? null : completedUnits,
      nextByteOffset: completed ? null : nextByteOffset,
    }))
  } catch (error) {
    const message = describeParseError(error)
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
      try { await client.from('veyr_library_files').update({ parse_status: 'failed' }).eq('id', fileId).eq('user_id', user.id) } catch { /* best effort */ }
    }
    return withCors(request, json({ error: message, retryable: true }, 500))
  }
})
