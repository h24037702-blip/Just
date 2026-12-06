import { FguRelay } from './fgu-relay.js'

export { FguRelay }

const SUPABASE_EXTERNAL_MCP_URL =
  'https://gcefvygjwbgsghleifnk.supabase.co/functions/v1/veyr-external-mcp-proxy'

const FGU_RELAY_KEY_RE = /^[0-9a-f]{64}$/iu

const copyHeader = (from, to, name) => {
  const value = from.get(name)
  if (value) to.set(name, value)
}

const sha256Hex = async (value) => {
  const bytes = new TextEncoder().encode(value)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const routeFguRelay = async (request, env) => {
  const pathname = new URL(request.url).pathname
  if (pathname.endsWith('/health')) {
    return Response.json(
      {
        ok: true,
        service: 'veyr-fgu-relay',
        transport: 'cloudflare-durable-object-websocket',
        endpoint: '/api/fgu-relay/mcp',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        Allow: 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Accept, X-API-Key, Mcp-Session-Id, Last-Event-Id',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    })
  }

  const key = request.headers.get('x-api-key')?.trim() ?? ''
  if (!FGU_RELAY_KEY_RE.test(key)) {
    return Response.json(
      { error: 'Fantasy Grounds relay requires the 64-hex local X-API-Key.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const roomName = await sha256Hex(key)
  const id = env.FGU_RELAY.idFromName(roomName)
  const stub = env.FGU_RELAY.get(id)
  return stub.fetch(request)
}

const proxyExternalMcp = async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        Allow: 'POST, OPTIONS',
        'Cache-Control': 'no-store',
      },
    })
  }

  if (request.method !== 'POST') {
    return Response.json({ error: '只支持 POST' }, {
      status: 405,
      headers: { Allow: 'POST, OPTIONS', 'Cache-Control': 'no-store' },
    })
  }

  const incomingUrl = new URL(request.url)
  const upstreamHeaders = new Headers()
  copyHeader(request.headers, upstreamHeaders, 'authorization')
  copyHeader(request.headers, upstreamHeaders, 'apikey')
  copyHeader(request.headers, upstreamHeaders, 'content-type')
  copyHeader(request.headers, upstreamHeaders, 'accept')
  upstreamHeaders.set('origin', incomingUrl.origin)

  const body = await request.arrayBuffer()
  const upstream = await fetch(SUPABASE_EXTERNAL_MCP_URL, {
    method: 'POST',
    headers: upstreamHeaders,
    body,
    redirect: 'manual',
  })

  const responseHeaders = new Headers()
  copyHeader(upstream.headers, responseHeaders, 'content-type')
  responseHeaders.set('Cache-Control', 'no-store')

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname.startsWith('/api/fgu-relay/')) {
      try {
        return await routeFguRelay(request, env)
      } catch (error) {
        return Response.json(
          { error: 'Fantasy Grounds Cloudflare Relay failed: ' + (error instanceof Error ? error.message : String(error)) },
          { status: 502, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    }

    if (url.pathname === '/api/external-mcp-proxy') {
      try {
        return await proxyExternalMcp(request)
      } catch (error) {
        return Response.json(
          { error: 'External MCP 同源代理失败：' + (error instanceof Error ? error.message : String(error)) },
          { status: 502, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    }

    return env.ASSETS.fetch(request)
  },
}
