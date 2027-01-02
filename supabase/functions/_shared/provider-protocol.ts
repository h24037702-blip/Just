export type ProviderProtocol = 'chat-completions' | 'responses'

export type ProviderEndpoint = {
  protocol: ProviderProtocol
  url: string
}

const normalizeBaseUrl = (value: string) => value.trim().replace(/\/+$/, '')

const VENDOR_PREFIXES_TO_STRIP = [
  'anthropic/',
  'openai/',
  'google/',
  'deepseek/',
  'qwen/',
  'meta-llama/',
  'mistralai/',
  'x-ai/',
  'cohere/',
  'perplexity/',
  'moonshotai/',
  'zhipuai/',
] as const

// Unknown/custom gateways must receive model IDs exactly as their own catalog
// reports them. Some providers use vendor/organization namespaces as a real
// part of the model ID (for example Qwen/... on multi-vendor gateways). Only
// known upstreams that expect native, prefix-free IDs are normalized.
const PROVIDERS_STRIP_VENDOR_PREFIX = new Set([
  'openai',
  'anthropic',
  'aihubmix',
  'deepseek',
  'groq',
  'mistral',
  'together',
  'togetherai',
  'xai',
  'x-ai',
  'cohere',
  'perplexity',
  'moonshot',
  'moonshotai',
  'qwen',
  'dashscope',
  'google',
  'gemini',
])

export const normalizeModelIdForProvider = (modelId: string, providerName: string): string => {
  const provider = providerName.trim().toLowerCase()
  let normalized = modelId.trim()
  if (!PROVIDERS_STRIP_VENDOR_PREFIX.has(provider)) return normalized

  const lower = normalized.toLowerCase()
  for (const prefix of VENDOR_PREFIXES_TO_STRIP) {
    if (lower.startsWith(prefix)) {
      normalized = normalized.slice(prefix.length)
      break
    }
  }

  if ((provider === 'anthropic' || provider === 'aihubmix') && normalized.toLowerCase().startsWith('claude-')) {
    normalized = normalized.replace(/(\d+)\.(\d+)/g, '$1-$2')
  }
  return normalized
}


export const getProviderApiRoot = (baseUrl: string) => {
  const normalized = normalizeBaseUrl(baseUrl)
  return normalized
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/responses$/i, '')
}

const providerPrefersResponses = (providerName: string) => {
  const name = providerName.trim().toLowerCase()
  return name.includes('responses') || name.includes('codex')
}

export const isOpenRouterApiUrl = (baseUrl: string): boolean => {
  try { return new URL(baseUrl).hostname.toLowerCase() === 'openrouter.ai' }
  catch { return false }
}

export const isZenMuxOpenAiRoute = (baseUrl: string, modelId: string): boolean => {
  try {
    return new URL(baseUrl).hostname.toLowerCase() === 'zenmux.ai'
      && /^(?:openai\/)?(?:gpt-|o\d(?:[.-]|$))/i.test(modelId.trim())
  } catch {
    return false
  }
}

export const buildProviderEndpoints = (
  baseUrl: string,
  providerName = '',
  modelId = '',
  preserveSampling = false,
): ProviderEndpoint[] => {
  const normalized = normalizeBaseUrl(baseUrl)
  if (/\/responses$/i.test(normalized)) {
    return [{ protocol: 'responses', url: normalized }]
  }
  if (/\/chat\/completions$/i.test(normalized)) {
    return [{ protocol: 'chat-completions', url: normalized }]
  }

  const chat = { protocol: 'chat-completions' as const, url: `${normalized}/chat/completions` }
  const responses = { protocol: 'responses' as const, url: `${normalized}/responses` }
  // The ZenMux Chat transport previously accepted user sampling parameters.
  // Do not move a configured sampling request onto Responses merely to get
  // visible reasoning summaries. Exact endpoints and explicit preferences win.
  const zenMuxResponses = isZenMuxOpenAiRoute(baseUrl, modelId) && !preserveSampling
  return (providerPrefersResponses(providerName) || zenMuxResponses)
    ? [responses, chat] : [chat, responses]
}

export const shouldFallbackProtocol = (status: number, body: string) => {
  if ([404, 405, 415, 501].includes(status)) return true
  if (status !== 400 && status !== 422) return false
  const text = body.toLowerCase()
  return [
    'unsupported endpoint',
    'unsupported api',
    'unknown endpoint',
    'not found',
    'chat/completions',
    '/responses',
    'responses api',
  ].some((needle) => text.includes(needle))
}

export type ChatTextPart = {
  type: 'text'
  text: string
}

export type ChatImageUrlPart = {
  type: 'image_url'
  image_url: {
    url: string
    detail?: 'auto' | 'low' | 'high'
  }
}

export type ChatMessageContent = string | Array<ChatTextPart | ChatImageUrlPart>

export type ChatLikeMessage = {
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool'
  content: ChatMessageContent
  tool_calls?: unknown
  tool_call_id?: string
}

export const chatMessageContentText = (content: ChatMessageContent): string => {
  if (typeof content === 'string') return content
  return content
    .filter((part): part is ChatTextPart => part.type === 'text')
    .map((part) => part.text)
    .join('')
}

const buildResponsesMessageContent = (content: ChatMessageContent): string | unknown[] => {
  if (typeof content === 'string') return content
  return content.map((part) => {
    if (part.type === 'image_url') {
      return {
        type: 'input_image',
        image_url: part.image_url.url,
        ...(part.image_url.detail ? { detail: part.image_url.detail } : {}),
      }
    }
    return { type: 'input_text', text: part.text }
  })
}

type ChatTool = {
  type?: string
  function?: {
    name?: string
    description?: string
    parameters?: unknown
    strict?: boolean
  }
  [key: string]: unknown
}

// Ordinary turns rebuild the canonical branch before injecting dynamic notes.
// Identify only the unchanged history BEFORE the current user. This value is
// used to place cache breakpoints, never to remove any messages.
export const stableHistoryPrefixCount = (canonical: ChatLikeMessage[], current: ChatLikeMessage[]): number => {
  const currentUser = canonical.map(message => message.role).lastIndexOf('user')
  const limit = currentUser >= 0 ? currentUser : canonical.length
  let count = 0
  while (count < limit && count < current.length) {
    const left = canonical[count], right = current[count]
    if (left.role !== right.role || JSON.stringify(left.content) !== JSON.stringify(right.content)
      || left.tool_call_id !== right.tool_call_id || JSON.stringify(left.tool_calls) !== JSON.stringify(right.tool_calls)) break
    count++
  }
  return count
}

export const leadingStableInstructionCount = (messages: ChatLikeMessage[], prefixCount = messages.length): number => {
  let count = 0
  const limit = Math.max(0, Math.min(messages.length, prefixCount))
  while (count < limit && (messages[count].role === 'system' || messages[count].role === 'developer')) count++
  return count
}

export const keepClaudeTurnInstructionsInPlace = (
  messages: ChatLikeMessage[],
  prefixCount: number,
): ChatLikeMessage[] => {
  const leading = leadingStableInstructionCount(messages, prefixCount)
  return messages.map((message, index) => {
    if (index < leading || (message.role !== 'system' && message.role !== 'developer')) return message
    const label = message.role === 'developer' ? 'DEVELOPER' : 'SYSTEM'
    return { role: 'user', content: `[APPLICATION CONTEXT / ${label}]\n${chatMessageContentText(message.content)}` }
  })
}

export const buildResponsesInput = (messages: ChatLikeMessage[]): unknown[] => {
  const input: unknown[] = []
  for (const message of messages) {
    if (message.role === 'tool') {
      if (message.tool_call_id) {
        input.push({
          type: 'function_call_output',
          call_id: message.tool_call_id,
          output: chatMessageContentText(message.content),
        })
      }
      continue
    }

    const contentText = chatMessageContentText(message.content)
    if (contentText || Array.isArray(message.content)) {
      input.push({ role: message.role, content: buildResponsesMessageContent(message.content) })
    }

    if (message.role === 'assistant' && Array.isArray(message.tool_calls)) {
      for (const raw of message.tool_calls) {
        if (!raw || typeof raw !== 'object') continue
        const toolCall = raw as Record<string, unknown>
        const fn = toolCall.function && typeof toolCall.function === 'object'
          ? toolCall.function as Record<string, unknown>
          : {}
        const name = typeof fn.name === 'string' ? fn.name : ''
        if (!name) continue
        input.push({
          type: 'function_call',
          call_id: typeof toolCall.id === 'string' ? toolCall.id : undefined,
          name,
          arguments: typeof fn.arguments === 'string' ? fn.arguments : '',
        })
      }
    }
  }
  return input
}

export const convertToolsForResponses = (tools: unknown[] | undefined): unknown[] | undefined => {
  if (!tools) return undefined
  return tools.map((raw) => {
    if (!raw || typeof raw !== 'object') return raw
    const tool = raw as ChatTool
    if (tool.type !== 'function' || !tool.function) return tool
    return {
      type: 'function',
      name: tool.function.name,
      description: tool.function.description,
      parameters: tool.function.parameters,
      ...(tool.function.strict !== undefined ? { strict: tool.function.strict } : {}),
    }
  })
}

export const convertToolChoiceForResponses = (toolChoice: unknown): unknown => {
  if (!toolChoice || typeof toolChoice !== 'object' || Array.isArray(toolChoice)) return toolChoice
  const row = toolChoice as Record<string, unknown>
  if (row.type !== 'function' || !row.function || typeof row.function !== 'object') return toolChoice
  const fn = row.function as Record<string, unknown>
  return typeof fn.name === 'string' ? { type: 'function', name: fn.name } : toolChoice
}

const flattenContentText = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map((part) => {
    if (typeof part === 'string') return part
    if (!part || typeof part !== 'object') return ''
    const row = part as Record<string, unknown>
    if (typeof row.text === 'string') return row.text
    if (typeof row.content === 'string') return row.content
    return ''
  }).filter(Boolean).join('')
}

export const extractResponsesText = (payload: Record<string, unknown>): string => {
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text.trim()
  }
  const output = Array.isArray(payload.output) ? payload.output : []
  const parts: string[] = []
  for (const raw of output) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    if (item.type === 'message' && Array.isArray(item.content)) {
      for (const rawPart of item.content) {
        if (!rawPart || typeof rawPart !== 'object') continue
        const part = rawPart as Record<string, unknown>
        if ((part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') {
          parts.push(part.text)
        }
      }
    } else if ((item.type === 'output_text' || item.type === 'text') && typeof item.text === 'string') {
      parts.push(item.text)
    }
  }
  if (parts.length > 0) return parts.join('').trim()
  return flattenContentText(output.filter((item) => !item || typeof item !== 'object' || (item as Record<string, unknown>).type !== 'reasoning')).trim()
}

export const normalizeResponsesUsage = (value: unknown): Record<string, unknown> | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const usage = value as Record<string, unknown>
  return {
    ...usage,
    ...(typeof usage.input_tokens === 'number' ? { prompt_tokens: usage.input_tokens } : {}),
    ...(typeof usage.output_tokens === 'number' ? { completion_tokens: usage.output_tokens } : {}),
    ...(usage.input_tokens_details ? { prompt_tokens_details: usage.input_tokens_details } : {}),
    ...(usage.output_tokens_details ? { completion_tokens_details: usage.output_tokens_details } : {}),
  }
}

// Only read provider-returned display text. Encrypted items are never decoded.
export const readVisibleReasoningText = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map((part) => {
    if (typeof part === 'string') return part
    if (!part || typeof part !== 'object') return ''
    const row = part as Record<string, unknown>
    if (row.type === 'reasoning.encrypted' || row.type === 'encrypted_content') return ''
    return typeof row.text === 'string' ? row.text : typeof row.summary === 'string' ? row.summary : ''
  }).join('')
}

const readResponseReasoningItem = (value: unknown): string => {
  if (!value || typeof value !== 'object') return ''
  const row = value as Record<string, unknown>
  if (row.type !== 'reasoning') return ''
  return readVisibleReasoningText(row.summary) || readVisibleReasoningText(row.content)
}

export const responsesToChatCompletion = (
  payload: Record<string, unknown>,
  fallbackModel: string,
): Record<string, unknown> => {
  const output = Array.isArray(payload.output) ? payload.output : []
  const toolCalls: Array<Record<string, unknown>> = []
  for (const raw of output) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    if (item.type !== 'function_call') continue
    const name = typeof item.name === 'string' ? item.name : ''
    if (!name) continue
    toolCalls.push({
      id: typeof item.call_id === 'string'
        ? item.call_id
        : typeof item.id === 'string' ? item.id : `call_${toolCalls.length}`,
      type: 'function',
      function: {
        name,
        arguments: typeof item.arguments === 'string' ? item.arguments : '',
      },
    })
  }
  const content = extractResponsesText(payload)
  const reasoning = output.map(readResponseReasoningItem).join('')
  const usage = normalizeResponsesUsage(payload.usage)
  return {
    id: typeof payload.id === 'string' ? payload.id : `resp_${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: typeof payload.model === 'string' ? payload.model : fallbackModel,
    ...(typeof payload.service_tier === 'string' ? { service_tier: payload.service_tier } : {}),
    choices: [{
      index: 0,
      message: {
        role: 'assistant',
        content,
        ...(reasoning ? { reasoning } : {}),
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      },
      finish_reason: payload.status === 'incomplete'
        ? ((payload.incomplete_details as Record<string, unknown> | undefined)?.reason === 'content_filter' ? 'content_filter' : 'length')
        : toolCalls.length > 0 && !content ? 'tool_calls' : 'stop',
    }],
    ...(usage ? { usage } : {}),
  }
}

const encodeSseData = (payload: Record<string, unknown>) =>
  `data: ${JSON.stringify(payload)}\n\n`

export const transformResponsesSseToChat = (
  upstream: ReadableStream<Uint8Array>,
  fallbackModel: string,
): ReadableStream<Uint8Array> => {
  const reader = upstream.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ''
  let toolCounter = 0
  const toolIndexByOutput = new Map<number, number>()
  let doneSent = false
  let sawTextDelta = false
  const reasoningParts = new Map<string, string>()
  const reasoningItemText = new Map<string, string>()
  const reasoningItemKey = (data: Record<string, unknown>, item?: Record<string, unknown>) =>
    typeof data.output_index === 'number' ? String(data.output_index)
      : typeof data.item_id === 'string' ? data.item_id
      : typeof item?.id === 'string' ? item.id : '0'
  const recordReasoningPart = (data: Record<string, unknown>, type: string, text: string, complete: boolean) => {
    const itemKey = reasoningItemKey(data)
    const partKey = itemKey + ':' + (type.includes('summary') ? 'summary:' + (data.summary_index ?? 0) : 'body:' + (data.content_index ?? 0))
    const prior = reasoningParts.get(partKey) ?? ''
    const next = complete ? (text.startsWith(prior) ? text.slice(prior.length) : prior ? '' : text) : text
    if (next) {
      reasoningParts.set(partKey, prior + next)
      reasoningItemText.set(itemKey, (reasoningItemText.get(itemKey) ?? '') + next)
    }
    return next
  }

  const transformEvent = (block: string): string => {
    const lines = block.split(/\r?\n/)
    const eventLine = lines.find((line) => line.startsWith('event:'))
    const dataLines = lines
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.replace(/^data:\s*/, ''))
    if (dataLines.length === 0) return ''
    const raw = dataLines.join('\n')
    if (raw === '[DONE]') {
      doneSent = true
      return 'data: [DONE]\n\n'
    }

    let data: Record<string, unknown>
    try {
      data = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return ''
    }
    const type = typeof data.type === 'string'
      ? data.type
      : eventLine?.replace(/^event:\s*/, '').trim() ?? ''
    const model = typeof data.model === 'string' ? data.model : fallbackModel
    const base = {
      id: typeof data.response_id === 'string' ? data.response_id : 'responses-stream',
      object: 'chat.completion.chunk',
      created: Math.floor(Date.now() / 1000),
      model,
    }

    if (type === 'response.output_text.delta' && typeof data.delta === 'string') {
      sawTextDelta = true
      return encodeSseData({ ...base, choices: [{ index: 0, delta: { content: data.delta }, finish_reason: null }] })
    }
    if (type === 'response.reasoning_text.delta' || type === 'response.reasoning_summary_text.delta' || type === 'response.reasoning.delta') {
      const delta = typeof data.delta === 'string' ? data.delta : data.delta && typeof data.delta === 'object' ? readVisibleReasoningText([data.delta]) : ''
      const reasoning = recordReasoningPart(data, type, delta, false)
      return reasoning ? encodeSseData({ ...base, choices: [{ index: 0, delta: { reasoning }, finish_reason: null }] }) : ''
    }
    if (type === 'response.reasoning_text.done' || type === 'response.reasoning_summary_text.done' || type === 'response.reasoning_summary_part.done' || type === 'response.reasoning.done') {
      const finalText = typeof data.text === 'string' ? data.text : readVisibleReasoningText([data.part])
      const reasoning = recordReasoningPart(data, type, finalText, true)
      return reasoning ? encodeSseData({ ...base, choices: [{ index: 0, delta: { reasoning }, finish_reason: null }] }) : ''
    }
    if (type === 'response.output_item.done' && data.item && typeof data.item === 'object') {
      const item = data.item as Record<string, unknown>
      if (item.type === 'reasoning') {
        const key = reasoningItemKey(data, item)
        const finalText = readResponseReasoningItem(item)
        const prior = reasoningItemText.get(key) ?? ''
        const reasoning = finalText.startsWith(prior) ? finalText.slice(prior.length) : prior ? '' : finalText
        if (reasoning) reasoningItemText.set(key, prior + reasoning)
        return reasoning ? encodeSseData({ ...base, choices: [{ index: 0, delta: { reasoning }, finish_reason: null }] }) : ''
      }
    }
    if (type === 'response.output_item.added' && data.item && typeof data.item === 'object') {
      const item = data.item as Record<string, unknown>
      if (item.type === 'function_call') {
        const outputIndex = typeof data.output_index === 'number' ? data.output_index : toolCounter
        const index = toolCounter++
        toolIndexByOutput.set(outputIndex, index)
        return encodeSseData({
          ...base,
          choices: [{
            index: 0,
            delta: {
              tool_calls: [{
                index,
                id: typeof item.call_id === 'string' ? item.call_id : typeof item.id === 'string' ? item.id : `call_${index}`,
                type: 'function',
                function: { name: typeof item.name === 'string' ? item.name : '', arguments: '' },
              }],
            },
            finish_reason: null,
          }],
        })
      }
    }
    if (type === 'response.function_call_arguments.delta' && typeof data.delta === 'string') {
      const outputIndex = typeof data.output_index === 'number' ? data.output_index : 0
      const index = toolIndexByOutput.get(outputIndex) ?? outputIndex
      return encodeSseData({
        ...base,
        choices: [{ index: 0, delta: { tool_calls: [{ index, function: { arguments: data.delta } }] }, finish_reason: null }],
      })
    }
    if (type === 'response.completed' || type === 'response.done' || type === 'response.incomplete') {
      doneSent = true
      const final = data.response && typeof data.response === 'object' ? data.response as Record<string, unknown> : data
      const normalized = responsesToChatCompletion(final, fallbackModel)
      const choice = (normalized.choices as Array<Record<string, unknown>>)[0]
      const message = choice.message as Record<string, unknown>
      const delta: Record<string, unknown> = {}
      if (!sawTextDelta && typeof message.content === 'string' && message.content) delta.content = message.content
      const finalOutput = Array.isArray(final.output) ? final.output : []
      const remainingReasoning = finalOutput.map((item, index) => {
        const finalText = readResponseReasoningItem(item)
        if (!finalText) return ''
        const row = item as Record<string, unknown>
        const prior = reasoningItemText.get(String(index)) ?? (typeof row.id === 'string' ? reasoningItemText.get(row.id) : undefined) ?? ''
        return finalText.startsWith(prior) ? finalText.slice(prior.length) : prior ? '' : finalText
      }).join('')
      if (remainingReasoning) delta.reasoning = remainingReasoning
      const finish = type === 'response.incomplete' || final.status === 'incomplete' ? 'length'
        : toolCounter > 0 || choice.finish_reason === 'tool_calls' ? 'tool_calls' : 'stop'
      return `${encodeSseData({ ...base, model: normalized.model, ...(normalized.service_tier ? { service_tier: normalized.service_tier } : {}), choices: [{ index: 0, delta, finish_reason: finish }], ...(normalized.usage ? { usage: normalized.usage } : {}) })}data: [DONE]\n\n`
    }
    if (type === 'response.failed' || type === 'error') {
      const error = data.error && typeof data.error === 'object'
        ? data.error as Record<string, unknown>
        : data
      const message = typeof error.message === 'string' ? error.message : 'Responses API 请求失败'
      return encodeSseData({ error: message })
    }
    return ''
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (true) {
          const separator = buffer.search(/\r?\n\r?\n/)
          if (separator >= 0) {
            const match = buffer.slice(separator).match(/^\r?\n\r?\n/)
            const separatorLength = match?.[0].length ?? 2
            const block = buffer.slice(0, separator)
            buffer = buffer.slice(separator + separatorLength)
            const transformed = transformEvent(block)
            if (transformed) {
              controller.enqueue(encoder.encode(transformed))
              return
            }
            continue
          }

          const { value, done } = await reader.read()
          if (done) {
            buffer += decoder.decode()
            if (buffer.trim()) {
              const transformed = transformEvent(buffer.trim())
              if (transformed) controller.enqueue(encoder.encode(transformed))
            }
            if (!doneSent) controller.enqueue(encoder.encode('data: [DONE]\n\n'))
            controller.close()
            return
          }
          buffer += decoder.decode(value, { stream: true })
        }
      } catch (error) {
        controller.error(error)
      }
    },
    cancel() {
      void reader.cancel()
    },
  })
}
