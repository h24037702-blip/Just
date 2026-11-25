import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import { headLibraryObject, type LibraryStorageProvider } from '../_shared/library_storage.ts'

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

const basename = (key: string): string => {
  const value = key.replace(/\\/g, '/').replace(/\/+$/, '')
  return value.slice(value.lastIndexOf('/') + 1).trim()
}

const normalizedProvider = (raw: unknown): LibraryStorageProvider | undefined => {
  if (raw == null || raw === '') return undefined
  const value = String(raw).trim().toLowerCase()
  if (value === 'r2' || value === 'supabase') return value
  throw new Error('invalid storage provider')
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

  try {
    const body = await request.json() as {
      key?: string
      provider?: LibraryStorageProvider
      bucket?: string
      fileName?: string
      sha256?: string | null
      metadata?: Record<string, unknown>
    }
    const key = String(body.key || '').trim()
    if (!key) throw new Error('missing object key')
    const provider = normalizedProvider(body.provider)
    const bucket = String(body.bucket || 'veyr-library').trim() || 'veyr-library'
    const head = await headLibraryObject({ userId: user.id, key, provider, bucket })
    if (!head) return withCors(request, json({ error: 'object not found' }, 404))

    const fileName = String(body.fileName || basename(key)).trim()
    if (!fileName) throw new Error('missing file name')

    const { data, error } = await client.rpc('veyr_register_library_file', {
      p_storage_provider: provider || (Deno.env.get('VEYR_LIBRARY_R2_URL')?.trim() ? 'r2' : 'supabase'),
      p_storage_bucket: bucket,
      p_storage_path: head.key,
      p_file_name: fileName,
      p_mime_type: head.contentType,
      p_size_bytes: head.size,
      p_etag: head.etag,
      p_source_modified_at: head.lastModified,
      p_sha256: body.sha256 || null,
      p_metadata: body.metadata || {},
    })
    if (error) throw error

    const row = Array.isArray(data) ? data[0] : data
    return withCors(request, json({ ok: true, ...row }))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const status = /^(missing object key|missing file name|invalid storage provider)$/u.test(message) ? 400 : 500
    return withCors(request, json({ error: message }, status))
  }
})
