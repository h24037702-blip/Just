const SUPABASE_EXTERNAL_MCP_URL =
  'https://gcefvygjwbgsghleifnk.supabase.co/functions/v1/veyr-external-mcp-proxy'

const copyHeader = (from, to, name) => {
  const value = from.get(name)
  if (value) to.set(name, value)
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
    if (url.pathname === '/api/external-mcp-proxy') {
      try {
        return await proxyExternalMcp(request)
      } catch (error) {
        return Response.json(
          { error: `External MCP 同源代理失败：${error instanceof Error ? error.message : String(error)}` },
          { status: 502, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    }

    return env.ASSETS.fetch(request)
  },
}
