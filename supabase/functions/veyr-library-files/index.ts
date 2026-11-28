import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import {
  deleteLibraryObject,
  getDefaultLibraryStorageProvider,
  headLibraryObject,
  listLibraryObjects,
  readLibraryObject,
  writeLibraryObject,
  type LibraryStorageProvider,
} from '../_shared/library_storage.ts'

const corsBase = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-veyr-storage-provider',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
  Vary: 'Origin',
}

const withCors = (request: Request, response: Response): Response => {
  const headers = new Headers(response.headers)
  const origin = request.headers.get('origin')
  headers.set(
    'Access-Control-Allow-Origin',
    origin && isAllowedBrowserOrigin(origin) ? origin : PRIMARY_BROWSER_ORIGIN,
  )
  for (const [key, value] of Object.entries(corsBase)) headers.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const json = (payload: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...corsBase },
  })

const authenticateUser = async (request: Request): Promise<{ userId: string } | Response> => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim()
  const authorization = request.headers.get('authorization')
  const apikey = request.headers.get('apikey')?.trim()
  if (!supabaseUrl) return json({ error: 'Supabase environment is not configured' }, 500)
  if (!authorization || !apikey) return json({ error: 'missing authentication' }, 401)

  const client = createClient(supabaseUrl, apikey, {
    global: { headers: { Authorization: authorization, apikey } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user }, error } = await client.auth.getUser()
  if (error || !user?.id) return json({ error: 'invalid session' }, 401)
  return { userId: user.id }
}

const requestedProvider = (request: Request): LibraryStorageProvider | undefined => {
  const value = request.headers.get('x-veyr-storage-provider')?.trim().toLowerCase()
  if (!value) return undefined
  if (value === 'r2' || value === 'supabase') return value
  throw new Error('invalid storage provider')
}

const readKey = (url: URL): string => {
  const key = url.searchParams.get('key')?.trim() || ''
  if (!key) throw new Error('missing object key')
  return key
}

const handler = async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsBase })

  const auth = await authenticateUser(request)
  if (auth instanceof Response) return auth

  try {
    const url = new URL(request.url)
    const provider = requestedProvider(request)
    const common = { userId: auth.userId, provider }

    if (request.method === 'GET' && url.searchParams.get('op') === 'provider') {
      return json({ provider: getDefaultLibraryStorageProvider() })
    }

    if (request.method === 'POST' && url.searchParams.get('op') === 'list') {
      const body = await request.json().catch(() => ({})) as {
        prefix?: string
        cursor?: string | null
        limit?: number
      }
      const result = await listLibraryObjects({
        ...common,
        prefix: body.prefix || '',
        cursor: body.cursor || null,
        limit: body.limit,
      })
      return json({ provider: provider || getDefaultLibraryStorageProvider(), ...result })
    }

    if (request.method === 'HEAD') {
      const result = await headLibraryObject({ ...common, key: readKey(url) })
      if (!result) return new Response(null, { status: 404 })
      const headers = new Headers()
      if (result.size != null) headers.set('content-length', String(result.size))
      if (result.etag) headers.set('etag', result.etag)
      if (result.contentType) headers.set('content-type', result.contentType)
      if (result.lastModified) headers.set('last-modified', result.lastModified)
      headers.set('x-veyr-storage-provider', provider || getDefaultLibraryStorageProvider())
      return new Response(null, { status: 200, headers })
    }

    if (request.method === 'GET') {
      const result = await readLibraryObject({ ...common, key: readKey(url) })
      const headers = new Headers(result.headers)
      headers.set('x-veyr-storage-provider', provider || getDefaultLibraryStorageProvider())
      return new Response(result.body, { status: result.status, headers })
    }

    if (request.method === 'PUT') {
      if (!request.body) return json({ error: 'missing request body' }, 400)
      const result = await writeLibraryObject({
        ...common,
        key: readKey(url),
        body: request.body,
        contentType: request.headers.get('content-type') || 'application/octet-stream',
        upsert: true,
      })
      return json({ provider: provider || getDefaultLibraryStorageProvider(), ...result })
    }

    if (request.method === 'DELETE') {
      await deleteLibraryObject({ ...common, key: readKey(url) })
      return new Response(null, { status: 204 })
    }

    return json({ error: 'not found' }, 404)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const clientError = /^(missing object key|invalid storage provider|invalid library object key|invalid library user id)$/u.test(message)
    return json({ error: message }, clientError ? 400 : 500)
  }
}

serve(async (request) => withCors(request, await handler(request)))
