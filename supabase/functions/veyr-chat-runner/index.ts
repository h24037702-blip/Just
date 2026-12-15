/// <reference types="npm:@supabase/functions-js@2.110.8/src/edge-runtime.d.ts" />
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdminKey } from '../_shared/supabase_secret.ts'
import { ApiModelStream } from '../conversation-dispatch/api-model-stream.ts'
import {
  buildConversationCorsHeaders,
  isAllowedConversationOrigin,
} from '../conversation-dispatch/contract.ts'

type RunnerRequest = {
  request_body?: Record<string, unknown>
  full_messages?: Array<Record<string, unknown>>
  allowed_skill_names?: string[]
  seen_memory_ids?: string[]
  max_rounds?: number
}

type AuthUserResponse = { id?: string }

type ToolCall = {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

const MUTATION_NAME_PATTERN =
  /(?:^|_)(?:add|append|create|delete|edit|insert|move|publish|remove|rename|set|submit|update|upsert|vote|write)(?:_|$)/iu

const BLOCKED_TOOL_NAMES = new Set([
  'generate_image',
  'recover_image_jobs',
  'present_asset',
  'leave_voss_question',
  'search_router',
  'special_source_router',
  'external_mcp_router',
  'map_atlas',
  'map_atlas_write',
  'open_wiki_relationship_review',
  'record_wiki_relationship_vote',
])

const serverForTool = (name: string) => {
  if (name.startsWith('library_')) return 'veyr-library-mcp'
  if (
    name === 'web_search'
    || name === 'academic_search'
    || name.startsWith('ao3_')
    || name === 'rss_read'
    || name === 'podcast_transcript_read'
  ) return 'veyr-web-search-mcp'
  if (name.startsWith('weread_')) return 'veyr-weread-mcp'
  if (
    name.includes('wiki')
    || name.includes('archive')
    || name.startsWith('stash_')
  ) return 'hamster-knowledge-mcp'
  if (
    name.includes('diary')
    || name.startsWith('lounge_')
    || name.startsWith('council_')
    || name.startsWith('mailbox_')
  ) return 'hamster-lounge-mcp'
  return 'hamster-mcp'
}

const parseToolDefinitions = (value: unknown) => {
  if (!Array.isArray(value)) return new Set<string>()
  return new Set(
    value.flatMap((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return []
      const fn = (item as Record<string, unknown>).function
      if (!fn || typeof fn !== 'object' || Array.isArray(fn)) return []
      const name = (fn as Record<string, unknown>).name
      return typeof name === 'string' && name.trim() ? [name.trim()] : []
    }),
  )
}

const parseArguments = (value: string) => {
  try {
    const parsed = value.trim() ? JSON.parse(value) : {}
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

const parseJsonRpc = async (response: Response, requestId: string) => {
  const text = await response.text()
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('text/event-stream')) {
    for (const line of text.split('\n')) {
      if (!line.trim().startsWith('data:')) continue
      try {
        const payload = JSON.parse(line.trim().slice(5).trim()) as Record<string, unknown>
        if (payload.id === requestId) return payload
      } catch {
        // Skip non-JSON SSE lines.
      }
    }
    throw new Error('MCP response did not contain the matching JSON-RPC result')
  }
  return JSON.parse(text) as Record<string, unknown>
}

const flattenToolResult = (result: Record<string, unknown>) => {
  const content = Array.isArray(result.content) ? result.content : []
  const text = content.map((part) => {
    if (!part || typeof part !== 'object' || Array.isArray(part)) return ''
    const value = (part as Record<string, unknown>).text
    return typeof value === 'string' ? value : ''
  }).filter(Boolean).join('\n')
  return {
    ok: result.isError !== true,
    text: text || (result.isError === true ? '工具执行失败。' : '(工具执行完成，无输出)'),
  }
}

const sanitizeProviderPayload = (payload: Record<string, unknown>) => {
  const cloned = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>
  const choices = Array.isArray(cloned.choices) ? cloned.choices : []
  const choice = choices[0]
  if (choice && typeof choice === 'object' && !Array.isArray(choice)) {
    const row = choice as Record<string, unknown>
    if (row.finish_reason === 'tool_calls' || row.finish_reason === 'function_call') {
      row.finish_reason = null
    }
    for (const key of ['delta', 'message']) {
      const value = row[key]
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        delete (value as Record<string, unknown>).tool_calls
        delete (value as Record<string, unknown>).function_call
      }
    }
  }
  return cloned
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin')
  if (!isAllowedConversationOrigin(origin)) {
    return new Response(JSON.stringify({ error: '不允许的来源' }), {
      status: 403,
      headers: { ...buildConversationCorsHeaders(origin), 'Content-Type': 'application/json' },
    })
  }
  const cors = buildConversationCorsHeaders(origin)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: '只支持 POST' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  const authorization = request.headers.get('authorization')
  const apikey = request.headers.get('apikey')
  if (!authorization || !apikey) {
    return new Response(JSON.stringify({ error: '缺少身份令牌' }), {
      status: 401,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? new URL(request.url).origin
  const authResponse = await fetch(new URL('/auth/v1/user', supabaseUrl), {
    headers: { Authorization: authorization, apikey },
  })
  if (!authResponse.ok) {
    return new Response(JSON.stringify({ error: '身份令牌无效' }), {
      status: 401,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }
  const authData = await authResponse.json() as AuthUserResponse
  const userId = typeof authData.id === 'string' ? authData.id : ''
  if (!userId) {
    return new Response(JSON.stringify({ error: '身份令牌无效' }), {
      status: 401,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  let input: RunnerRequest
  try {
    input = await request.json()
  } catch {
    return new Response(JSON.stringify({ error: '请求体格式错误' }), {
      status: 400,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  const requestBody = input.request_body && typeof input.request_body === 'object'
    ? { ...input.request_body }
    : null
  const fullMessages = Array.isArray(input.full_messages)
    ? input.full_messages.map((message) => ({ ...message }))
    : null
  const generationId = typeof requestBody?.generationId === 'string'
    ? requestBody.generationId.trim()
    : ''
  if (!requestBody || !fullMessages || !generationId) {
    return new Response(JSON.stringify({ error: '缺少 generation/request/full_messages' }), {
      status: 400,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  const offeredToolNames = parseToolDefinitions(requestBody.tools)
  const allowedSkillNames = new Set(
    Array.isArray(input.allowed_skill_names)
      ? input.allowed_skill_names.filter((value): value is string => typeof value === 'string')
      : [],
  )
  const seenMemoryIds = new Set(
    Array.isArray(input.seen_memory_ids)
      ? input.seen_memory_ids.filter((value): value is string => typeof value === 'string')
      : [],
  )
  const maxRounds = Math.min(6, Math.max(1, Number.isFinite(input.max_rounds) ? Math.trunc(Number(input.max_rounds)) : 6))
  const admin = createClient(supabaseUrl, getSupabaseAdminKey())
  const encoder = new TextEncoder()
  let sink: ReadableStreamDefaultController<Uint8Array> | null = null
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      sink = controller
    },
    cancel() {
      // Client leaving the page detaches only the visible stream.
      sink = null
    },
  })
  const emitRaw = (value: string) => {
    try {
      sink?.enqueue(encoder.encode(value))
    } catch {
      sink = null
    }
  }
  const emitPayload = (payload: Record<string, unknown>) =>
    emitRaw(`data: ${JSON.stringify(payload)}\n\n`)
  const heartbeat = setInterval(() => emitRaw(': veyr-detached-heartbeat\n\n'), 10_000)

  const updateGeneration = async (
    state: 'generating' | 'completed' | 'failed' | 'interrupted',
    partialContent: string,
    error: string | null = null,
  ) => {
    await admin.from('veyr_chat_generations').update({
      state,
      partial_content: partialContent,
      error_message: error,
      updated_at: new Date().toISOString(),
      ...(state === 'completed' || state === 'failed'
        ? { provider_completed_at: new Date().toISOString() }
        : {}),
    }).eq('id', generationId).eq('user_id', userId)
  }

  const callMemory = async (argumentsText: string) => {
    const args = parseArguments(argumentsText)
    const query = typeof args.query === 'string' ? args.query.trim() : ''
    if (!query) return { ok: false, text: 'search_memory 需要非空 query。' }
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit)
      ? Math.min(8, Math.max(1, Math.trunc(args.limit)))
      : 5
    const response = await fetch(`${supabaseUrl}/functions/v1/memory-search`, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        apikey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        group_id: typeof args.group_id === 'string' ? args.group_id : null,
        limit,
        seen_memory_ids: [...seenMemoryIds],
      }),
    })
    const payload = await response.json().catch(() => null) as Record<string, unknown> | null
    if (!response.ok) {
      return {
        ok: false,
        text: typeof payload?.error === 'string' ? payload.error : `Memory 搜索失败（HTTP ${response.status}）`,
      }
    }
    const items = Array.isArray(payload?.items) ? payload!.items : []
    for (const item of items) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const id = (item as Record<string, unknown>).memory_id
        if (typeof id === 'string') seenMemoryIds.add(id)
      }
    }
    return { ok: true, text: JSON.stringify(payload ?? { query, items: [] }) }
  }

  const callSkill = async (argumentsText: string) => {
    const args = parseArguments(argumentsText)
    const name = typeof args.name === 'string' ? args.name.trim() : ''
    if (!name || !allowedSkillNames.has(name)) {
      return { ok: false, text: 'read_skill 只能读取当前会话已授权的 Skill。' }
    }
    const { data, error } = await admin.from('prompt_templates')
      .select('name,content,version')
      .eq('user_id', userId)
      .eq('name', name)
      .eq('category', 'scenario')
      .eq('active', true)
      .maybeSingle()
    if (error || !data) return { ok: false, text: `Skill 不存在或当前版本不可用: ${name}` }
    return {
      ok: true,
      text: JSON.stringify({
        name: data.name,
        version: data.version,
        required: true,
        content: data.content,
      }),
    }
  }

  const callInternalMcp = async (name: string, argumentsText: string) => {
    if (name.startsWith('ext_') || BLOCKED_TOOL_NAMES.has(name) || MUTATION_NAME_PATTERN.test(name)) {
      return { ok: false, text: `工具 ${name} 当前需要前台接管，云端只自动执行读取型内部工具。` }
    }
    const args = parseArguments(argumentsText)
    const id = crypto.randomUUID()
    const response = await fetch(`${supabaseUrl}/functions/v1/${serverForTool(name)}`, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        apikey,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) return { ok: false, text: `工具服务未完成请求（HTTP ${response.status}）。` }
    const payload = await parseJsonRpc(response, id)
    if (payload.error) return { ok: false, text: '工具服务返回错误。' }
    const result = payload.result && typeof payload.result === 'object' && !Array.isArray(payload.result)
      ? payload.result as Record<string, unknown>
      : {}
    const flattened = flattenToolResult(result)
    if (flattened.text.length > 100_000) {
      flattened.text = flattened.text.slice(0, 100_000) + '\n[结果过长，已截断；请缩小查询范围。]'
    }
    return flattened
  }

  const executeTool = async (call: ToolCall) => {
    const name = call.function.name
    if (!offeredToolNames.has(name)) {
      return { ok: false, text: `工具 ${name} 不在本轮已授权 schema 中。` }
    }
    if (name === 'search_memory') return callMemory(call.function.arguments)
    if (name === 'read_skill') return callSkill(call.function.arguments)
    return callInternalMcp(name, call.function.arguments)
  }

  const fetchProviderRound = async (
    body: Record<string, unknown>,
    roundIndex: number,
  ) => {
    const roundBody = { ...body, generationRound: roundIndex }
    let response = await fetch(`${supabaseUrl}/functions/v1/openrouter-chat`, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        apikey,
        Origin: origin ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(roundBody),
    })
    if (response.status === 202) {
      // The same generation round is already owned elsewhere. Poll the idempotent replay key.
      for (let attempt = 0; attempt < 20 && response.status === 202; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 600))
        response = await fetch(`${supabaseUrl}/functions/v1/openrouter-chat`, {
          method: 'POST',
          headers: {
            Authorization: authorization,
            apikey,
            Origin: origin ?? '',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(roundBody),
        })
      }
    }
    return response
  }

  const readProviderRound = async (response: Response) => {
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(detail || `模型请求失败（HTTP ${response.status}）`)
    }
    const parser = new ApiModelStream()
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('text/event-stream')) {
      const payload = await response.json() as Record<string, unknown>
      parser.accept(payload)
      emitPayload(sanitizeProviderPayload(payload))
      return parser
    }
    if (!response.body) throw new Error('模型流没有响应体')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
        const events = buffer.split('\n\n')
        buffer = events.pop() ?? ''
        for (const event of events) {
          for (const line of event.split('\n')) {
            const trimmed = line.trim()
            if (!trimmed.startsWith('data:')) continue
            const data = trimmed.slice(5).trim()
            parser.line(trimmed)
            if (!data || data === '[DONE]') continue
            try {
              emitPayload(sanitizeProviderPayload(JSON.parse(data) as Record<string, unknown>))
            } catch {
              // The parser will surface malformed provider data.
            }
          }
        }
      }
      buffer += decoder.decode()
      if (buffer.trim()) {
        for (const line of buffer.split('\n')) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const data = trimmed.slice(5).trim()
          parser.line(trimmed)
          if (!data || data === '[DONE]') continue
          try {
            emitPayload(sanitizeProviderPayload(JSON.parse(data) as Record<string, unknown>))
          } catch {
            // Ignore only forwarding; parser validation still applies.
          }
        }
      }
      parser.finish()
      return parser
    } finally {
      reader.releaseLock()
    }
  }

  const work = (async () => {
    let visibleContent = ''
    let loopMessages = fullMessages
    try {
      await updateGeneration('generating', visibleContent)
      for (let round = 0; round < maxRounds; round++) {
        const body: Record<string, unknown> = {
          ...requestBody,
          messages: round === 0 ? requestBody.messages : loopMessages,
        }
        if (round > 0) {
          delete body.conversationId
          delete body.branchTipMessageId
        }
        let response = await fetchProviderRound(body, round * 10)
        if (!response.ok && response.status >= 400 && response.status < 500 && Array.isArray(body.tools)) {
          const fallback = { ...body }
          delete fallback.tools
          response = await fetchProviderRound(fallback, round * 10 + 1)
        }
        const model = await readProviderRound(response)
        visibleContent += model.content
        if (!model.calls.length) {
          if (!visibleContent.trim()) throw new Error('模型未返回可用内容')
          await updateGeneration('completed', visibleContent)
          emitPayload({
            choices: [{ delta: {}, finish_reason: 'stop' }],
            model: model.model,
          })
          emitRaw('data: [DONE]\n\n')
          return
        }

        loopMessages = [
          ...loopMessages,
          model.assistantMessage() as Record<string, unknown>,
        ]
        for (const call of model.calls) {
          if (!call.id || !call.function.name) throw new Error('工具调用数据不完整')
          const result = await executeTool(call)
          if (!result.ok && (
            call.function.name.startsWith('ext_')
            || BLOCKED_TOOL_NAMES.has(call.function.name)
            || MUTATION_NAME_PATTERN.test(call.function.name)
          )) {
            const reason = `needs_client_tool:${call.function.name}`
            await updateGeneration('interrupted', visibleContent, reason)
            emitPayload({
              error: reason,
              veyr_runner_state: 'needs_client',
              tool_name: call.function.name,
            })
            emitRaw('data: [DONE]\n\n')
            return
          }
          loopMessages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: result.text,
          })
        }
        await updateGeneration('generating', visibleContent)
      }
      throw new Error('已达到后台工具轮次上限')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await updateGeneration('failed', visibleContent, message.slice(0, 1800))
      emitPayload({ error: message, veyr_runner_state: 'failed' })
      emitRaw('data: [DONE]\n\n')
    } finally {
      clearInterval(heartbeat)
      try {
        ;(sink as ReadableStreamDefaultController<Uint8Array> | null)?.close()
      } catch {
        // Client may already be gone; work is intentionally detached.
      }
    }
  })()

  EdgeRuntime.waitUntil(work)

  return new Response(readable, {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Veyr-Detached-Runner': '1',
    },
  })
})
