import { ToolHistoryLedger } from './tool-history-ledger.js'
export { ToolHistoryLedger }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_LIST_LIMIT = 1000

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
})

const timingSafeEqual = (left, right) => {
  const encoder = new TextEncoder()
  const a = encoder.encode(left)
  const b = encoder.encode(right)
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i]
  return diff === 0
}

const requireMachineAuth = (request, env) => {
  const expected = String(env.VEYR_LIBRARY_BRIDGE_SECRET || '').trim()
  const auth = request.headers.get('authorization') || ''
  const supplied = auth.replace(/^Bearer\s+/i, '').trim()
  if (!expected || !supplied || !timingSafeEqual(supplied, expected)) {
    return { ok: false, response: json({ error: 'unauthorized' }, 401) }
  }
  const owner = (request.headers.get('x-veyr-owner') || '').trim()
  if (!UUID_RE.test(owner)) {
    return { ok: false, response: json({ error: 'invalid owner' }, 400) }
  }
  return { ok: true, owner }
}

const normalizeObjectKey = (owner, rawKey) => {
  const key = String(rawKey || '').replace(/^\/+/, '').trim()
  const segments = key.split('/')
  if (!key || segments.some((segment) => segment === '.' || segment === '..') || key.includes('\\') || key.includes('\0')) {
    throw new Error('invalid object key')
  }
  const prefix = `${owner}/`
  return key.startsWith(prefix) ? key : `${prefix}${key}`
}

const copyObjectHeaders = (object, headers) => {
  if (!object) return
  headers.set('etag', object.httpEtag || object.etag || '')
  if (object.size != null) headers.set('content-length', String(object.size))
  if (object.uploaded) headers.set('last-modified', new Date(object.uploaded).toUTCString())
  if (object.httpMetadata?.contentType) headers.set('content-type', object.httpMetadata.contentType)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/health') return json({ ok: true, service: 'veyr-library-bridge' })

    const auth = requireMachineAuth(request, env)
    if (!auth.ok) return auth.response
    const owner = auth.owner

    try {
      if (url.pathname === '/v1/tool-history' && request.method === 'POST') {
        if (!env.TOOL_HISTORY) return json({ error: 'tool history unavailable' }, 503)
        const stub = env.TOOL_HISTORY.get(env.TOOL_HISTORY.idFromName(owner))
        return await stub.fetch(request)
      }
      if (url.pathname === '/v1/list' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}))
        const rawPrefix = String(body.prefix || '').replace(/^\/+/, '')
        const prefix = rawPrefix ? normalizeObjectKey(owner, rawPrefix) : `${owner}/`
        const limit = Math.min(Math.max(Number(body.limit) || 100, 1), MAX_LIST_LIMIT)
        const result = await env.LIBRARY.list({ prefix, cursor: body.cursor || undefined, limit })
        return json({
          objects: result.objects.map((item) => ({
            key: item.key,
            size: item.size,
            etag: item.httpEtag || item.etag || null,
            uploaded: item.uploaded || null,
          })),
          truncated: result.truncated,
          cursor: result.truncated ? result.cursor : null,
        })
      }

      if (url.pathname === '/v1/object') {
        const key = normalizeObjectKey(owner, url.searchParams.get('key'))

        if (request.method === 'HEAD') {
          const object = await env.LIBRARY.head(key)
          if (!object) return new Response(null, { status: 404 })
          const headers = new Headers()
          copyObjectHeaders(object, headers)
          return new Response(null, { status: 200, headers })
        }

        if (request.method === 'GET') {
          const rangeHeader = request.headers.get('range')
          const object = await env.LIBRARY.get(key, rangeHeader ? { range: request.headers } : undefined)
          if (!object) return new Response(null, { status: 404 })
          const headers = new Headers()
          copyObjectHeaders(object, headers)
          headers.set('accept-ranges', 'bytes')
          if (object.range && typeof object.range.offset === 'number' && typeof object.range.length === 'number') {
            headers.set('content-range', `bytes ${object.range.offset}-${object.range.offset + object.range.length - 1}/${object.size}`)
            headers.set('content-length', String(object.range.length))
          }
          return new Response(object.body, { status: rangeHeader ? 206 : 200, headers })
        }

        if (request.method === 'PUT') {
          if (!request.body) return json({ error: 'missing body' }, 400)
          const contentType = request.headers.get('content-type') || 'application/octet-stream'
          const object = await env.LIBRARY.put(key, request.body, {
            httpMetadata: { contentType },
            customMetadata: { owner },
          })
          return json({ key, etag: object.httpEtag || object.etag || null })
        }

        if (request.method === 'DELETE') {
          await env.LIBRARY.delete(key)
          return new Response(null, { status: 204 })
        }
      }

      return json({ error: 'not found' }, 404)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const status = message === 'invalid object key' ? 400 : 500
      return json({ error: message }, status)
    }
  },
}
