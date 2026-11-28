import { createClient } from 'jsr:@supabase/supabase-js@2'
import { getSupabaseAdminKey } from './supabase_secret.ts'

export type LibraryStorageProvider = 'supabase' | 'r2'

export type LibraryObjectHead = {
  key: string
  size: number | null
  etag: string | null
  contentType: string | null
  lastModified: string | null
}

export type LibraryListObject = {
  key: string
  size: number | null
  etag: string | null
  uploaded: string | null
}

export type LibraryListResult = {
  objects: LibraryListObject[]
  cursor: string | null
  truncated: boolean
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const DEFAULT_BUCKET = 'veyr-library'

const requireUserId = (userId: string): string => {
  const normalized = userId.trim()
  if (!UUID_RE.test(normalized)) throw new Error('invalid library user id')
  return normalized
}

export const normalizeLibraryObjectKey = (userId: string, rawKey: string): string => {
  const owner = requireUserId(userId)
  const key = rawKey.replace(/^\/+/, '').trim()
  const segments = key.split('/')
  if (!key || segments.some((segment) => segment === '.' || segment === '..') || key.includes('\\') || key.includes('\0')) {
    throw new Error('invalid library object key')
  }
  const prefix = `${owner}/`
  return key.startsWith(prefix) ? key : `${prefix}${key}`
}

const normalizeR2BridgeUrl = (raw: string): string => {
  if (!raw) return ''
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return ''
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return ''
  }
}

const r2Config = () => {
  const rawUrl = Deno.env.get('VEYR_LIBRARY_R2_URL')?.trim() || ''
  const url = normalizeR2BridgeUrl(rawUrl)
  const secret = Deno.env.get('VEYR_LIBRARY_R2_SECRET')?.trim() || ''
  return { url, secret, configured: Boolean(url && secret) }
}

export const getDefaultLibraryStorageProvider = (): LibraryStorageProvider =>
  r2Config().configured ? 'r2' : 'supabase'

const supabaseAdmin = () => {
  const url = Deno.env.get('SUPABASE_URL')?.trim()
  if (!url) throw new Error('SUPABASE_URL is not configured')
  return createClient(url, getSupabaseAdminKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

const r2Request = async (
  userId: string,
  pathname: string,
  init: RequestInit = {},
): Promise<Response> => {
  const owner = requireUserId(userId)
  const config = r2Config()
  if (!config.configured) throw new Error('R2 library bridge is not configured')
  const headers = new Headers(init.headers)
  // Machine credentials are authoritative and cannot be overridden by a caller.
  headers.set('authorization', `Bearer ${config.secret}`)
  headers.set('x-veyr-owner', owner)
  return await fetch(`${config.url}${pathname}`, {
    ...init,
    headers,
    redirect: 'error',
  })
}

export const listLibraryObjects = async (args: {
  userId: string
  provider?: LibraryStorageProvider
  prefix?: string
  cursor?: string | null
  limit?: number
  bucket?: string
}): Promise<LibraryListResult> => {
  const provider = args.provider || getDefaultLibraryStorageProvider()
  const owner = requireUserId(args.userId)
  const limit = Math.min(Math.max(args.limit || 100, 1), 1000)

  if (provider === 'r2') {
    const response = await r2Request(owner, '/v1/list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prefix: args.prefix || '', cursor: args.cursor || null, limit }),
    })
    if (!response.ok) throw new Error(`R2 list failed (${response.status})`)
    return await response.json() as LibraryListResult
  }

  const client = supabaseAdmin()
  const bucket = args.bucket || DEFAULT_BUCKET
  const path = args.prefix
    ? normalizeLibraryObjectKey(owner, args.prefix).replace(/\/+$/, '')
    : owner
  const parsedOffset = Number(args.cursor || '0')
  const offset = Number.isInteger(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0
  const { data, error } = await client.storage.from(bucket).list(path, {
    limit,
    offset,
    sortBy: { column: 'name', order: 'asc' },
  })
  if (error) throw error
  const rows = data || []
  const truncated = rows.length === limit
  return {
    objects: rows.map((item) => ({
      key: `${path}/${item.name}`,
      size: typeof item.metadata?.size === 'number' ? item.metadata.size : null,
      etag: typeof item.metadata?.eTag === 'string' ? item.metadata.eTag : null,
      uploaded: item.created_at || null,
    })),
    cursor: truncated ? String(offset + rows.length) : null,
    truncated,
  }
}

export const headLibraryObject = async (args: {
  userId: string
  key: string
  provider?: LibraryStorageProvider
  bucket?: string
}): Promise<LibraryObjectHead | null> => {
  const provider = args.provider || getDefaultLibraryStorageProvider()
  const owner = requireUserId(args.userId)
  const key = normalizeLibraryObjectKey(owner, args.key)

  if (provider === 'r2') {
    const response = await r2Request(args.userId, `/v1/object?key=${encodeURIComponent(key)}`, { method: 'HEAD' })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`R2 head failed (${response.status})`)
    const sizeHeader = response.headers.get('content-length')
    const parsedSize = sizeHeader === null || sizeHeader.trim() === '' ? null : Number(sizeHeader)
    let size = parsedSize !== null && Number.isFinite(parsedSize) ? parsedSize : null
    let listedEtag: string | null = null
    let listedUploaded: string | null = null
    if (size === null) {
      const listResponse = await r2Request(owner, '/v1/list', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prefix: key, limit: 2 }),
      })
      if (listResponse.ok) {
        const listed = await listResponse.json() as LibraryListResult
        const match = listed.objects.find((item) => item.key === key)
        if (match) {
          size = match.size
          listedEtag = match.etag
          listedUploaded = match.uploaded
        }
      }
    }
    return {
      key,
      size,
      etag: response.headers.get('etag') || listedEtag,
      contentType: response.headers.get('content-type'),
      lastModified: response.headers.get('last-modified') || listedUploaded,
    }
  }

  // Supabase Storage does not expose HEAD in the JS client. Resolve metadata by
  // listing only the object's parent directory, avoiding a full object download.
  const client = supabaseAdmin()
  const bucket = args.bucket || DEFAULT_BUCKET
  const slash = key.lastIndexOf('/')
  const parent = slash >= 0 ? key.slice(0, slash) : ''
  const name = slash >= 0 ? key.slice(slash + 1) : key
  const { data, error } = await client.storage.from(bucket).list(parent, {
    limit: 100,
    offset: 0,
    search: name,
  })
  if (error) throw error
  const item = (data || []).find((entry) => entry.name === name)
  if (!item) return null
  const size = typeof item.metadata?.size === 'number' ? item.metadata.size : null
  const etag = typeof item.metadata?.eTag === 'string' ? item.metadata.eTag : null
  const contentType = typeof item.metadata?.mimetype === 'string'
    ? item.metadata.mimetype
    : (typeof item.metadata?.contentType === 'string' ? item.metadata.contentType : null)
  return {
    key,
    size,
    etag,
    contentType,
    lastModified: item.updated_at || item.created_at || null,
  }
}


export type LibraryObjectFetchDescriptor = {
  url: string
  headers?: Record<string, string>
}

export const getLibraryObjectFetchDescriptor = async (args: {
  userId: string
  key: string
  provider?: LibraryStorageProvider
  bucket?: string
  expiresInSeconds?: number
}): Promise<LibraryObjectFetchDescriptor> => {
  const provider = args.provider || getDefaultLibraryStorageProvider()
  const owner = requireUserId(args.userId)
  const key = normalizeLibraryObjectKey(owner, args.key)

  if (provider === 'r2') {
    const config = r2Config()
    if (!config.configured) throw new Error('R2 library bridge is not configured')
    return {
      url: `${config.url}/v1/object?key=${encodeURIComponent(key)}`,
      headers: {
        authorization: `Bearer ${config.secret}`,
        'x-veyr-owner': owner,
      },
    }
  }

  const client = supabaseAdmin()
  const expiresIn = Math.min(Math.max(args.expiresInSeconds || 600, 60), 3600)
  const { data, error } = await client.storage.from(args.bucket || DEFAULT_BUCKET).createSignedUrl(key, expiresIn)
  if (error || !data?.signedUrl) throw error || new Error('failed to sign library object')
  return { url: data.signedUrl }
}

export const readLibraryObject = async (args: {
  userId: string
  key: string
  provider?: LibraryStorageProvider
  bucket?: string
}): Promise<Response> => {
  const provider = args.provider || getDefaultLibraryStorageProvider()
  const key = normalizeLibraryObjectKey(args.userId, args.key)

  if (provider === 'r2') {
    const response = await r2Request(args.userId, `/v1/object?key=${encodeURIComponent(key)}`, { method: 'GET' })
    if (!response.ok) throw new Error(`R2 read failed (${response.status})`)
    return response
  }

  const client = supabaseAdmin()
  const { data, error } = await client.storage.from(args.bucket || DEFAULT_BUCKET).download(key)
  if (error) throw error
  return new Response(data, {
    headers: { 'content-type': data.type || 'application/octet-stream' },
  })
}


export const readLibraryObjectRange = async (args: {
  userId: string
  key: string
  start: number
  endInclusive: number
  provider?: LibraryStorageProvider
  bucket?: string
}): Promise<Response> => {
  const provider = args.provider || getDefaultLibraryStorageProvider()
  const key = normalizeLibraryObjectKey(args.userId, args.key)
  const start = Math.max(0, Math.floor(args.start))
  const endInclusive = Math.max(start, Math.floor(args.endInclusive))
  const range = `bytes=${start}-${endInclusive}`

  if (provider === 'r2') {
    const response = await r2Request(
      args.userId,
      `/v1/object?key=${encodeURIComponent(key)}`,
      { method: 'GET', headers: { range } },
    )
    if (!response.ok) throw new Error(`R2 ranged read failed (${response.status})`)
    return response
  }

  const client = supabaseAdmin()
  const bucket = args.bucket || DEFAULT_BUCKET
  const { data, error } = await client.storage.from(bucket).createSignedUrl(key, 60)
  if (error || !data?.signedUrl) throw error || new Error('failed to sign library object')
  const response = await fetch(data.signedUrl, {
    headers: { Range: range },
    redirect: 'error',
  })
  if (!response.ok && response.status !== 206) {
    throw new Error(`Supabase ranged read failed (${response.status})`)
  }
  return response
}

export const writeLibraryObject = async (args: {
  userId: string
  key: string
  body: Blob | ArrayBuffer | Uint8Array | ReadableStream<Uint8Array>
  contentType?: string
  provider?: LibraryStorageProvider
  bucket?: string
  upsert?: boolean
}): Promise<{ key: string; etag: string | null }> => {
  const provider = args.provider || getDefaultLibraryStorageProvider()
  const key = normalizeLibraryObjectKey(args.userId, args.key)
  const contentType = args.contentType || 'application/octet-stream'

  if (provider === 'r2') {
    const response = await r2Request(args.userId, `/v1/object?key=${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'content-type': contentType },
      body: args.body as BodyInit,
    })
    if (!response.ok) throw new Error(`R2 write failed (${response.status})`)
    const result = await response.json() as { etag?: string | null }
    return { key, etag: result.etag || null }
  }

  const client = supabaseAdmin()
  // Supabase Storage's JS client does not reliably accept a ReadableStream in
  // every Edge runtime. R2 can stay streaming; the fallback materializes only
  // when Supabase is the selected backend.
  const uploadBody = args.body instanceof ReadableStream
    ? await new Response(args.body).blob()
    : args.body
  const { error } = await client.storage.from(args.bucket || DEFAULT_BUCKET).upload(key, uploadBody, {
    contentType,
    upsert: args.upsert ?? true,
  })
  if (error) throw error
  return { key, etag: null }
}

export const deleteLibraryObject = async (args: {
  userId: string
  key: string
  provider?: LibraryStorageProvider
  bucket?: string
}): Promise<void> => {
  const provider = args.provider || getDefaultLibraryStorageProvider()
  const key = normalizeLibraryObjectKey(args.userId, args.key)

  if (provider === 'r2') {
    const response = await r2Request(args.userId, `/v1/object?key=${encodeURIComponent(key)}`, { method: 'DELETE' })
    if (!response.ok && response.status !== 404) throw new Error(`R2 delete failed (${response.status})`)
    return
  }

  const client = supabaseAdmin()
  const { error } = await client.storage.from(args.bucket || DEFAULT_BUCKET).remove([key])
  if (error) throw error
}
