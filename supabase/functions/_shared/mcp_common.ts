/// <reference types="npm:@supabase/functions-js@2.110.8/src/edge-runtime.d.ts" />
import { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/webStandardStreamableHttp.js'
import { Hono } from 'npm:hono@^4.9.7'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.110.8'
import { isMcpKeyAuthorized } from './mcp_key_auth.ts'
import { getVerifiedUserJwtId, timingSafeEqual } from './auth.ts'
import { getOwnerUserId } from './owner.ts'
import { getSupabaseAdminKey, isApprovedSupabaseSecretKey } from './supabase_secret.ts'
import { isAllowedBrowserOrigin } from './cors.ts'

export const MCP_VERSION = '5.18.1'

const startupErrors: string[] = []

const readAdminKey = () => {
  try {
    return getSupabaseAdminKey()
  } catch (error) {
    startupErrors.push(error instanceof Error ? error.message : String(error))
    return 'invalid-mcp-admin-key'
  }
}

const readSupabaseUrl = () => {
  const value = Deno.env.get('SUPABASE_URL')?.trim() ?? ''
  if (value) return value
  startupErrors.push('SUPABASE_URL is not configured')
  return 'https://invalid.local'
}

// Supabase's generated schema generic is intentionally erased at this shared MCP boundary;
// MCP tool contracts provide the narrow row shapes above it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type McpSupabaseClient = SupabaseClient<any, 'public', 'public', any, any>

export const supabase: McpSupabaseClient = createClient(
  readSupabaseUrl(),
  readAdminKey(),
)

const readOwnerUserId = async (): Promise<string> => {
  try {
    return getOwnerUserId()
  } catch (ownerError) {
    const ownerMessage = ownerError instanceof Error ? ownerError.message : String(ownerError)
    try {
      const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 2 })
      if (error) throw error
      const users = data?.users ?? []
      if (users.length === 1 && users[0]?.id) {
        console.warn('[Veyr MCP] owner UUID secret invalid; recovered the unique Auth user')
        return users[0].id
      }
      startupErrors.push(
        `${ownerMessage}; automatic owner recovery requires exactly one Auth user (found ${users.length})`,
      )
      return ''
    } catch (fallbackError) {
      startupErrors.push(ownerMessage)
      startupErrors.push(
        `automatic owner recovery failed: ${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`,
      )
      return ''
    }
  }
}

export const USER_ID = await readOwnerUserId()

const startupConfigurationError = () =>
  startupErrors.length > 0
    ? `MCP startup configuration error: ${Array.from(new Set(startupErrors)).join(' | ')}`
    : null

const isAllowedOrigin = (origin: string) => isAllowedBrowserOrigin(origin)

const buildCorsHeaders = (origin: string): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, mcp-session-id, mcp-protocol-version, x-hamster-mcp-key, x-veyr-worker-generation-id, x-veyr-worker-claim-token',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
})

const isAuthorizedRequest = async (req: Request): Promise<boolean> => {
  const expectedKey = Deno.env.get('HAMSTER_MCP_KEY') ?? ''
  if (isMcpKeyAuthorized(req, expectedKey)) return true

  const workerGenerationId = req.headers.get('x-veyr-worker-generation-id')?.trim() ?? ''
  const workerClaimToken = req.headers.get('x-veyr-worker-claim-token')?.trim() ?? ''
  const apiKey = req.headers.get('apikey')?.trim() ?? ''
  if (
    workerGenerationId
    && workerClaimToken
    && isApprovedSupabaseSecretKey(apiKey)
  ) {
    const { data: generation, error } = await supabase
      .from('veyr_chat_generations')
      .select('user_id')
      .eq('id', workerGenerationId)
      .eq('worker_claim_token', workerClaimToken)
      .eq('worker_state', 'running')
      .eq('background_mode', 'detached')
      .maybeSingle()
    if (!error && generation?.user_id && timingSafeEqual(generation.user_id, USER_ID)) {
      return true
    }
  }

  const verifiedUserId = await getVerifiedUserJwtId(req)
  return Boolean(verifiedUserId && timingSafeEqual(verifiedUserId, USER_ID))
}

// Compact on purpose: the reader is a model, and indentation only adds tokens
// (12–19% on memo / timeline / event-thread reads).
export const jsonResult = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
})

export const errorResult = (err: unknown) => {
  let msg: string
  if (err instanceof Error) {
    msg = err.message
  } else if (typeof err === 'object' && err !== null) {
    msg = (err as Record<string, unknown>).message as string ?? JSON.stringify(err)
  } else {
    msg = String(err)
  }
  return { isError: true, content: [{ type: 'text' as const, text: `Error: ${msg}` }] }
}

export const clampLimit = (limit: number | undefined, fallback: number, max: number) =>
  Math.min(Math.max(limit ?? fallback, 1), max)

type ServeMcpOptions = {
  serverName?: string
  // 随 initialize 握手下发一次的服务器级使用说明：放跨工具的共性约定（时区、枚举语义、
  // 写入习惯等），工具描述里只留"做什么"。不是所有客户端都会注入 instructions，
  // 关键触发时机仍由各客户端的系统提示负责。
  instructions?: string
}

export function serveMcp(
  functionName: string,
  registerTools: (server: McpServer) => void | Promise<void>,
  options: string | ServeMcpOptions = {},
) {
  const { serverName = 'hamster-nest', instructions } =
    typeof options === 'string' ? { serverName: options, instructions: undefined } : options
  const app = new Hono().basePath(`/${functionName}`)

  app.use('*', async (c, next) => {
    const origin = c.req.header('origin') ?? null
    const corsHeaders = origin && isAllowedOrigin(origin) ? buildCorsHeaders(origin) : null

    if (c.req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders ?? {} })
    if (origin && !corsHeaders) {
      return new Response(JSON.stringify({ error: '不允许的来源' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const configurationError = startupConfigurationError()
    if (configurationError) {
      return new Response(JSON.stringify({ error: configurationError }), {
        status: 503,
        headers: { ...(corsHeaders ?? {}), 'Content-Type': 'application/json' },
      })
    }

    if (!(await isAuthorizedRequest(c.req.raw))) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401,
        headers: { ...(corsHeaders ?? {}), 'Content-Type': 'application/json' },
      })
    }

    await next()

    if (corsHeaders) {
      const headers = new Headers(c.res.headers)
      for (const [name, value] of Object.entries(corsHeaders)) headers.set(name, value)
      c.res = new Response(c.res.body, { status: c.res.status, headers })
    }
  })

  // 每个请求新建 server + transport（SDK 无状态样板）：共享一个 server 时，同一 isolate 里
  // 并发的请求会被最后 connect 的 transport 抢走响应，其余请求一直挂起。注册只是同步建表，毫秒级。
  app.all('*', async (c) => {
    const server = new McpServer(
      { name: serverName, version: MCP_VERSION },
      instructions ? { instructions } : undefined,
    )
    await registerTools(server)
    const transport = new WebStandardStreamableHTTPServerTransport()
    await server.connect(transport)
    return transport.handleRequest(c.req.raw)
  })

  Deno.serve(app.fetch)
}
