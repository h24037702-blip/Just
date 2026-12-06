import { DurableObject } from 'cloudflare:workers'

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

const bufferToBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

const base64ToBytes = (value) => {
  const binary = atob(value || '')
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

const headersToObject = (headers) => {
  const result = {}
  for (const [name, value] of headers) {
    const lower = name.toLowerCase()
    if (HOP_BY_HOP_HEADERS.has(lower) || lower.startsWith('cf-') || lower.startsWith('x-forwarded-')) continue
    result[lower] = value
  }
  return result
}

const objectToHeaders = (value) => {
  const headers = new Headers()
  if (!value || typeof value !== 'object') return headers
  for (const [name, raw] of Object.entries(value)) {
    const lower = name.toLowerCase()
    if (HOP_BY_HOP_HEADERS.has(lower) || lower.startsWith('cf-')) continue
    if (typeof raw === 'string') headers.set(name, raw)
  }
  headers.set('Cache-Control', 'no-store')
  return headers
}

export class FguRelay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.pending = new Map()
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  currentAgent() {
    return this.ctx.getWebSockets('agent').find((socket) => socket.readyState === WebSocket.OPEN) ?? null
  }

  failPending(id, error) {
    const pending = this.pending.get(id)
    if (!pending) return
    clearTimeout(pending.timeout)
    this.pending.delete(id)
    if (pending.started) {
      try {
        pending.controller.error(error)
      } catch {
      }
    } else {
      pending.rejectStart(error)
    }
  }

  failAll(error) {
    for (const id of [...this.pending.keys()]) this.failPending(id, error)
  }

  async acceptAgent(request) {
    if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
      return new Response('Fantasy Grounds relay agent requires WebSocket upgrade.', { status: 426 })
    }

    for (const socket of this.ctx.getWebSockets('agent')) {
      try {
        socket.close(1012, 'Replaced by a newer Veyr FG relay agent.')
      } catch {
      }
    }

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server, ['agent'])
    server.serializeAttachment({ role: 'agent', connectedAt: Date.now() })
    return new Response(null, { status: 101, webSocket: client })
  }

  async proxyToAgent(request) {
    const agent = this.currentAgent()
    if (!agent) {
      return Response.json(
        { error: 'Fantasy Grounds Windows relay is offline. Start the local FG bridge; no VPS SSH tunnel is required.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      )
    }

    const id = crypto.randomUUID()
    const hasBody = !['GET', 'HEAD'].includes(request.method)
    const body = hasBody ? await request.arrayBuffer() : new ArrayBuffer(0)

    let controller
    const responseBody = new ReadableStream({
      start(streamController) {
        controller = streamController
      },
      cancel: () => {
        this.failPending(id, new Error('FG relay downstream request was cancelled.'))
        try {
          agent.send(JSON.stringify({ type: 'cancel', id }))
        } catch {
        }
      },
    })

    let resolveStart
    let rejectStart
    const startPromise = new Promise((resolve, reject) => {
      resolveStart = resolve
      rejectStart = reject
    })

    const timeout = setTimeout(() => {
      this.failPending(id, new Error('FG relay timed out waiting for the Windows bridge.'))
    }, 130_000)

    this.pending.set(id, {
      controller,
      resolveStart,
      rejectStart,
      started: false,
      timeout,
    })

    try {
      agent.send(JSON.stringify({
        type: 'request',
        id,
        method: request.method,
        headers: headersToObject(request.headers),
        bodyBase64: bufferToBase64(body),
      }))
    } catch (error) {
      this.failPending(id, error instanceof Error ? error : new Error(String(error)))
    }

    try {
      const start = await startPromise
      const status = Number.isInteger(start.status) && start.status >= 100 && start.status <= 599
        ? start.status
        : 502
      const headers = objectToHeaders(start.headers)
      if (request.method === 'HEAD' || [204, 205, 304].includes(status)) {
        return new Response(null, { status, headers })
      }
      return new Response(responseBody, { status, headers })
    } catch (error) {
      return Response.json(
        { error: error instanceof Error ? error.message : String(error) },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      )
    }
  }

  async fetch(request) {
    const pathname = new URL(request.url).pathname
    if (pathname.endsWith('/agent')) return this.acceptAgent(request)
    if (pathname.endsWith('/status')) {
      const agent = this.currentAgent()
      let connectedAt = null
      if (agent) {
        const attachment = agent.deserializeAttachment()
        connectedAt = attachment?.connectedAt ?? null
      }
      return Response.json(
        { online: Boolean(agent), connectedAt },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    if (pathname.endsWith('/mcp')) return this.proxyToAgent(request)
    return new Response('Not found', { status: 404 })
  }

  async webSocketMessage(socket, message) {
    if (typeof message !== 'string' || message === 'ping') return

    let frame
    try {
      frame = JSON.parse(message)
    } catch {
      return
    }

    if (!frame || typeof frame.id !== 'string') return
    const pending = this.pending.get(frame.id)
    if (!pending) return

    if (frame.type === 'response_start') {
      if (pending.started) return
      pending.started = true
      pending.resolveStart({
        status: Number(frame.status),
        headers: frame.headers,
      })
      return
    }

    if (frame.type === 'response_chunk' && pending.started) {
      try {
        pending.controller.enqueue(base64ToBytes(frame.bodyBase64))
      } catch (error) {
        this.failPending(frame.id, error instanceof Error ? error : new Error(String(error)))
      }
      return
    }

    if (frame.type === 'response_end') {
      clearTimeout(pending.timeout)
      this.pending.delete(frame.id)
      try {
        pending.controller.close()
      } catch {
      }
      return
    }

    if (frame.type === 'response_error') {
      this.failPending(frame.id, new Error(typeof frame.message === 'string' ? frame.message : 'Windows FG bridge failed.'))
    }
  }

  async webSocketClose(socket, code, reason) {
    const attachment = socket.deserializeAttachment()
    if (attachment?.role === 'agent') {
      this.failAll(new Error('Fantasy Grounds Windows relay disconnected.'))
    }
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
      socket.close(code, reason)
    } else {
      socket.close()
    }
  }

  async webSocketError(socket) {
    const attachment = socket.deserializeAttachment()
    if (attachment?.role === 'agent') {
      this.failAll(new Error('Fantasy Grounds Windows relay WebSocket failed.'))
    }
  }
}
