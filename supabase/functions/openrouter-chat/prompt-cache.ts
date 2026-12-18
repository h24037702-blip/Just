const EPHEMERAL_CACHE_CONTROL = { type: 'ephemeral' } as const

const withCacheControlText = (text: string) => [
  { type: 'text', text, cache_control: EPHEMERAL_CACHE_CONTROL },
]

/**
 * Index of the message that carries the conversation-history breakpoint.
 *
 * Cache through the newest completed assistant reply. The incoming user turn and
 * turn-varying runtime notes stay outside the stable prefix, while long assistant
 * replies from the previous exchange are no longer paid as uncached input again.
 * Re-applying is idempotent: if the newest assistant is already wrapped, no new
 * breakpoint is added.
 */
export const findHistoryBreakpointIndex = (messages: unknown[]): number => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index] as Record<string, unknown> | null
    if (message?.role !== 'assistant') continue
    if (Array.isArray(message.content)) return -1
    if (typeof message.content === 'string' && message.content.length > 0) return index
  }
  return -1
}

// Anthropic prompt caching: mark the stable request prefix with `cache_control`
// so repeated rounds in a session reuse the cached tokens at a fraction of the
// input cost. Only Claude models honor this; other providers ignore the extra
// field. Three breakpoints (Anthropic allows four): the last tool covers the
// tools block, the system prompt covers the system text, and one user turn in
// the history covers the conversation so far.
export const applyAnthropicPromptCaching = (payload: Record<string, unknown>): void => {
  // 1) Tool definitions: a single breakpoint on the last tool caches the entire
  //    tools block. Idempotent — re-applying the same marker is harmless.
  const tools = payload.tools
  if (Array.isArray(tools) && tools.length > 0) {
    const lastTool = tools[tools.length - 1]
    if (lastTool && typeof lastTool === 'object') {
      ;(lastTool as Record<string, unknown>).cache_control = EPHEMERAL_CACHE_CONTROL
    }
  }

  // 2) Conversation history. Replace the message with a copy so the caller's
  //    canonical history objects keep their plain-string content.
  const messages = payload.messages
  if (Array.isArray(messages)) {
    const breakpointIndex = findHistoryBreakpointIndex(messages)
    if (breakpointIndex >= 0) {
      const message = messages[breakpointIndex] as Record<string, unknown>
      const nextMessages = [...messages]
      nextMessages[breakpointIndex] = {
        ...message,
        content: withCacheControlText(message.content as string),
      }
      payload.messages = nextMessages
    }
  }

  // 3) System prompt, two shapes depending on provider path:
  //    - top-level `system` string (Anthropic-native / AiHubMix hoist)
  //    - a `role: "system"` message (OpenRouter pass-through)
  //    The `typeof … === 'string'` guards keep this safe to call more than once
  //    (already-wrapped content is an array and is skipped).
  if (typeof payload.system === 'string' && payload.system.length > 0) {
    payload.system = withCacheControlText(payload.system)
    return
  }
  if (Array.isArray(payload.system) && payload.system.length > 0) {
    const first = payload.system[0]
    if (first && typeof first === 'object' && !Array.isArray(first)) {
      const row = first as Record<string, unknown>
      if (row.type === 'text' && typeof row.text === 'string' && row.text.length > 0) {
        payload.system = [
          { ...row, cache_control: EPHEMERAL_CACHE_CONTROL },
          ...payload.system.slice(1),
        ]
        return
      }
    }
  }
  const outgoingMessages = payload.messages
  if (Array.isArray(outgoingMessages)) {
    const systemMessage = outgoingMessages.find(
      (message) => (message as Record<string, unknown>)?.role === 'system',
    ) as Record<string, unknown> | undefined
    if (systemMessage && typeof systemMessage.content === 'string' && systemMessage.content.length > 0) {
      systemMessage.content = withCacheControlText(systemMessage.content)
    }
  }
}
