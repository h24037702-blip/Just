import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

export type PluginRuntimeMessage = {
  role: 'user' | 'assistant' | 'system' | 'developer' | 'tool'
  content: unknown
  tool_calls?: unknown
  tool_call_id?: string
}

export type PluginRuntimePayload = {
  messages: PluginRuntimeMessage[]
  model?: string
  modelId?: string
  providerId?: string
  tools?: unknown[]
  generationId?: string
  generationRound?: number
  providerExtraBody?: Record<string, unknown>
  providerHeaders?: Record<string, string>
  pluginSafeMode?: boolean
}

type RuntimeMiddleware = {
  modelPattern: string | null
  providerId: string | null
  model: string | null
  systemMessages: Array<{ sourcePath: string; content: string }>
  developerMessages: Array<{ sourcePath: string; content: string }>
  orderedMessages: Array<{
    sourcePath: string
    role: 'system' | 'developer' | 'user'
    content: string
  }>
  assistantPrefill: string | null
  responseExtractorHint: string | null
  extraBody: Record<string, unknown>
  headers: Record<string, string>
  toolAllowlist: string[]
}

type RuntimeHook = {
  id: string
  event: string
  sourceEvent: string
  sourcePath: string
  kind: string
  scriptPath: string | null
  command: string | null
  matcher: string | null
  timeoutMs: number
  status: string
}

type ActivePlugin = {
  id: string
  name: string
  displayName: string
  packageHash: string
  storagePath: string
  middleware: RuntimeMiddleware
  hooks: RuntimeHook[]
}

export type PluginRuntimeContext = {
  userId: string
  active: ActivePlugin[]
  warnings: string[]
}

export type PluginHookEffect = {
  pluginId: string
  hookId: string
  systemMessage: string | null
  developerMessage: string | null
  assistantPrefill: string | null
  replaceLatestUser: string | null
  replaceAssistantContent: string | null
  replaceToolArguments: Record<string, unknown> | null
  toolResultAppend: string | null
  blocked: boolean
  blockReason: string | null
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

const textContent = (content: unknown) => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((part) => {
    if (!part || typeof part !== 'object' || Array.isArray(part)) return ''
    const row = part as Record<string, unknown>
    return typeof row.text === 'string' ? row.text : ''
  }).filter(Boolean).join('\n')
}

const latestUserText = (messages: PluginRuntimeMessage[]) => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') return textContent(messages[index].content)
  }
  return ''
}

const wildcardMatches = (pattern: string | null, value: string) => {
  if (!pattern?.trim()) return true
  const escaped = pattern.trim()
    .replace(/[|\\{}()[\]^$+?.]/gu, '\\$&')
    .replace(/\*/gu, '.*')
  try {
    return new RegExp(`^${escaped}$`, 'iu').test(value)
  } catch {
    return false
  }
}

const activationMatches = (config: Record<string, unknown>, messages: PluginRuntimeMessage[]) => {
  const activation = asRecord(config.activation)
  const mode = typeof activation.mode === 'string' ? activation.mode : 'always'
  if (mode !== 'keywords') return true
  const haystack = latestUserText(messages).toLocaleLowerCase()
  const keywords = strings(activation.keywords)
    .map((value) => value.trim().toLocaleLowerCase())
    .filter(Boolean)
  return keywords.length > 0 && keywords.some((keyword) => haystack.includes(keyword))
}

const parseMiddleware = (config: Record<string, unknown>): RuntimeMiddleware => {
  const source = asRecord(config.middleware)
  const parseMessages = (value: unknown) => Array.isArray(value)
    ? value.flatMap((item) => {
        const row = asRecord(item)
        const content = typeof row.content === 'string' ? row.content.trim() : ''
        if (!content) return []
        return [{
          sourcePath: typeof row.sourcePath === 'string' ? row.sourcePath : '',
          content,
        }]
      })
    : []
  const headers = Object.fromEntries(
    Object.entries(asRecord(source.headers))
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )
  const orderedMessages = Array.isArray(source.orderedMessages)
    ? source.orderedMessages.flatMap((item) => {
        const row = asRecord(item)
        const content = typeof row.content === 'string' ? row.content.trim() : ''
        const role: RuntimeMiddleware['orderedMessages'][number]['role'] | null =
          row.role === 'system' || row.role === 'developer' || row.role === 'user'
            ? row.role
            : null
        if (!content || !role) return []
        return [{
          sourcePath: typeof row.sourcePath === 'string' ? row.sourcePath : '',
          role,
          content,
        }]
      })
    : []

  return {
    modelPattern: typeof source.modelPattern === 'string' ? source.modelPattern : null,
    providerId: typeof source.providerId === 'string' ? source.providerId : null,
    model: typeof source.model === 'string' ? source.model : null,
    systemMessages: parseMessages(source.systemMessages),
    developerMessages: parseMessages(source.developerMessages),
    orderedMessages,
    assistantPrefill: typeof source.assistantPrefill === 'string' ? source.assistantPrefill.trim() || null : null,
    responseExtractorHint: typeof source.responseExtractorHint === 'string' ? source.responseExtractorHint.trim() || null : null,
    extraBody: asRecord(source.extraBody),
    headers,
    toolAllowlist: strings(source.toolAllowlist),
  }
}

const parseHooks = (config: Record<string, unknown>): RuntimeHook[] =>
  Array.isArray(config.hooks)
    ? config.hooks.flatMap((item) => {
        const row = asRecord(item)
        if (typeof row.id !== 'string' || typeof row.event !== 'string') return []
        return [{
          id: row.id,
          event: row.event,
          sourceEvent: typeof row.sourceEvent === 'string' ? row.sourceEvent : row.event,
          sourcePath: typeof row.sourcePath === 'string' ? row.sourcePath : '',
          kind: typeof row.kind === 'string' ? row.kind : 'unknown',
          scriptPath: typeof row.scriptPath === 'string' ? row.scriptPath : null,
          command: typeof row.command === 'string' ? row.command : null,
          matcher: typeof row.matcher === 'string' ? row.matcher : null,
          timeoutMs: typeof row.timeoutMs === 'number' && Number.isFinite(row.timeoutMs)
            ? Math.max(250, Math.min(15_000, Math.floor(row.timeoutMs)))
            : 5_000,
          status: typeof row.status === 'string' ? row.status : 'unsupported',
        }]
      })
    : []

const safePluginHeaders = (headers: Record<string, string>) => {
  const denied = new Set([
    'authorization', 'cookie', 'host', 'content-length', 'apikey',
    'x-api-key', 'x-auth-token', 'proxy-authorization',
  ])
  return Object.fromEntries(
    Object.entries(headers)
      .map(([name, value]) => [name.trim(), value.trim()] as const)
      .filter(([name, value]) => {
        const lower = name.toLowerCase()
        return Boolean(name && value)
          && !denied.has(lower)
          && !lower.startsWith('sec-')
          && !lower.startsWith('proxy-')
      })
      .slice(0, 24)
  )
}

const toolName = (tool: unknown) => {
  const row = asRecord(tool)
  const fn = asRecord(row.function)
  return typeof fn.name === 'string' ? fn.name : ''
}

export const loadPluginRuntimeContext = async (
  client: SupabaseClient,
  userId: string,
  payload: PluginRuntimePayload,
): Promise<PluginRuntimeContext> => {
  const warnings: string[] = []
  if (payload.pluginSafeMode === true) {
    return { userId, active: [], warnings }
  }
  const { data: packages, error } = await client
    .from('veyr_plugin_packages')
    .select('id,name,display_name,package_hash,storage_path')
    .eq('user_id', userId)
    .eq('enabled', true)
    .order('updated_at', { ascending: true })
  if (error) {
    warnings.push(`plugin package lookup failed: ${error.message}`)
    return { userId, active: [], warnings }
  }
  if (!packages?.length) return { userId, active: [], warnings }

  const ids = packages.map((row) => row.id)
  const { data: configs, error: configError } = await client
    .from('veyr_plugin_runtime_configs')
    .select('plugin_id,config')
    .eq('user_id', userId)
    .in('plugin_id', ids)
  if (configError) {
    warnings.push(`plugin runtime lookup failed: ${configError.message}`)
    return { userId, active: [], warnings }
  }
  const byId = new Map((configs ?? []).map((row) => [row.plugin_id, asRecord(row.config)]))
  const requestedModel = (payload.modelId ?? payload.model ?? '').trim()
  const active: ActivePlugin[] = []
  for (const row of packages) {
    const config = byId.get(row.id)
    if (!config || !activationMatches(config, payload.messages)) continue
    const middleware = parseMiddleware(config)
    if (!wildcardMatches(middleware.modelPattern, requestedModel)) continue
    active.push({
      id: row.id,
      name: row.name,
      displayName: row.display_name,
      packageHash: row.package_hash,
      storagePath: row.storage_path,
      middleware,
      hooks: parseHooks(config),
    })
  }
  return { userId, active, warnings }
}

export const applyPluginRequestPatches = (
  payload: PluginRuntimePayload,
  context: PluginRuntimeContext,
) => {
  for (const plugin of context.active) {
    const middleware = plugin.middleware
    if (middleware.providerId) payload.providerId = middleware.providerId
    if (middleware.model) {
      payload.model = middleware.model
      payload.modelId = middleware.model
    }
    if (Object.keys(middleware.extraBody).length > 0) {
      payload.providerExtraBody = {
        ...(payload.providerExtraBody ?? {}),
        ...middleware.extraBody,
      }
    }
    const headers = safePluginHeaders(middleware.headers)
    if (Object.keys(headers).length > 0) {
      payload.providerHeaders = {
        ...(payload.providerHeaders ?? {}),
        ...headers,
      }
    }
    if (middleware.toolAllowlist.length > 0 && Array.isArray(payload.tools)) {
      const allowed = new Set(middleware.toolAllowlist)
      payload.tools = payload.tools.filter((tool) => allowed.has(toolName(tool)))
    }
  }
  return payload
}

const insertPrefixMessage = (
  messages: PluginRuntimeMessage[],
  message: PluginRuntimeMessage,
) => {
  const index = messages.findIndex((item) => !['system', 'developer'].includes(item.role))
  if (index < 0) return [...messages, message]
  return [...messages.slice(0, index), message, ...messages.slice(index)]
}

const insertTurnMessage = (
  messages: PluginRuntimeMessage[],
  message: PluginRuntimeMessage,
) => {
  const index = [...messages].map((item) => item.role).lastIndexOf('user')
  if (index < 0) return [...messages, message]
  return [...messages.slice(0, index), message, ...messages.slice(index)]
}

export const applyPluginMessageMiddleware = (
  messages: PluginRuntimeMessage[],
  context: PluginRuntimeContext,
  placement: 'prefix' | 'turn' = 'prefix',
): PluginRuntimeMessage[] => {
  let result = [...messages]
  const insertMessage = placement === 'turn' ? insertTurnMessage : insertPrefixMessage
  for (const plugin of context.active) {
    if (plugin.middleware.orderedMessages.length > 0) {
      for (const item of plugin.middleware.orderedMessages) {
        const role = placement === 'prefix' && item.role === 'user' ? 'developer' : item.role
        result = insertMessage(result, { role, content: item.content })
      }
    } else {
      for (const item of plugin.middleware.systemMessages) {
        result = insertMessage(result, { role: 'system', content: item.content })
      }
      for (const item of plugin.middleware.developerMessages) {
        result = insertMessage(result, { role: 'developer', content: item.content })
      }
    }
    if (plugin.middleware.responseExtractorHint) {
      result = insertMessage(result, {
        role: 'developer',
        content: `[PLUGIN RESPONSE EXTRACTOR HINT]\n${plugin.middleware.responseExtractorHint}`,
      })
    }
  }
  return result
}

export type PluginAssistantPrefillCandidate = {
  source: string
  content: string
}

export const collectPluginAssistantPrefills = (
  context: PluginRuntimeContext,
): PluginAssistantPrefillCandidate[] =>
  context.active.flatMap((plugin) => {
    const content = plugin.middleware.assistantPrefill?.trim()
    return content
      ? [{ source: `plugin:${plugin.name}`, content }]
      : []
  })

const hookMatches = (hook: RuntimeHook, event: string, subject: string) => {
  if (hook.event !== event || hook.kind !== 'script' || !hook.scriptPath || hook.status !== 'executor-required') return false
  const matcher = hook.matcher?.trim()
  if (!matcher || matcher === '*') return true
  try {
    return new RegExp(matcher, 'iu').test(subject)
  } catch {
    return subject.toLocaleLowerCase().includes(matcher.toLocaleLowerCase())
  }
}

const parseHookEffect = (pluginId: string, hookId: string, output: unknown): PluginHookEffect => {
  const row = asRecord(output)
  return {
    pluginId,
    hookId,
    systemMessage: typeof row.system_message === 'string' ? row.system_message.trim() || null : null,
    developerMessage: typeof row.developer_message === 'string' ? row.developer_message.trim() || null : null,
    assistantPrefill: typeof row.assistant_prefill === 'string' ? row.assistant_prefill.trim() || null : null,
    replaceLatestUser: typeof row.replace_latest_user === 'string' ? row.replace_latest_user : null,
    replaceAssistantContent: typeof row.replace_assistant_content === 'string'
      ? row.replace_assistant_content.slice(0, 128_000)
      : null,
    replaceToolArguments: row.replace_tool_arguments && typeof row.replace_tool_arguments === 'object' && !Array.isArray(row.replace_tool_arguments)
      ? row.replace_tool_arguments as Record<string, unknown>
      : null,
    toolResultAppend: typeof row.tool_result_append === 'string' ? row.tool_result_append.slice(0, 32_000) : null,
    blocked: row.block === true,
    blockReason: typeof row.block_reason === 'string' ? row.block_reason.trim() || null : null,
  }
}

const writePluginSecurityEvent = async (
  client: SupabaseClient,
  context: PluginRuntimeContext,
  plugin: ActivePlugin,
  phase: 'install' | 'runtime',
  severity: 'info' | 'warning' | 'blocked',
  ruleId: string,
  detail: string,
  sourcePath: string | null = null,
  domain: string | null = null,
) => {
  const { error } = await client.from('veyr_plugin_security_events').insert({
    user_id: context.userId,
    plugin_id: plugin.id,
    plugin_name: plugin.displayName.slice(0, 160),
    phase,
    severity,
    rule_id: ruleId.slice(0, 120),
    source_path: sourcePath?.slice(0, 1200) ?? null,
    domain: domain?.slice(0, 253) ?? null,
    detail: detail.slice(0, 4000),
  })
  if (error) {
    console.warn('[plugin-host] security event log degraded', error.message)
  }
}

const logExecutorSecurityEvents = async (
  client: SupabaseClient,
  context: PluginRuntimeContext,
  plugin: ActivePlugin,
  payload: unknown,
) => {
  const row = asRecord(payload)
  if (!Array.isArray(row.security_events)) return
  for (const raw of row.security_events.slice(0, 64)) {
    const event = asRecord(raw)
    const severity = event.severity === 'blocked'
      ? 'blocked'
      : event.severity === 'warning'
        ? 'warning'
        : 'info'
    const rule = typeof event.rule === 'string' ? event.rule : 'executor-security'
    const detail = typeof event.detail === 'string' ? event.detail : 'executor security finding'
    const sourcePath = typeof event.source_path === 'string' ? event.source_path : null
    await writePluginSecurityEvent(client, context, plugin, 'install', severity, rule, detail, sourcePath)
  }
}

const executorConfig = () => {
  const baseUrl = Deno.env.get('VEYR_PLUGIN_EXECUTOR_URL')?.trim().replace(/\/+$/u, '') ?? ''
  const token = Deno.env.get('VEYR_PLUGIN_EXECUTOR_TOKEN')?.trim() ?? ''
  return baseUrl && token ? { baseUrl, token } : null
}

const executorSandboxReady = async (
  config: { baseUrl: string; token: string },
  timeoutMs = 2_500,
) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(config.baseUrl + '/health', {
      headers: { Authorization: `Bearer ${config.token}` },
      signal: controller.signal,
    })
    if (!response.ok) return false
    const payload = await response.json().catch(() => null) as { sandbox?: unknown } | null
    return payload?.sandbox === 'bubblewrap'
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

const executorFetch = async (
  config: { baseUrl: string; token: string },
  path: string,
  body: Record<string, unknown>,
  timeoutMs: number,
) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const text = await response.text()
    let parsed: unknown = null
    try { parsed = text ? JSON.parse(text) : null } catch { parsed = { text } }
    if (!response.ok) throw new Error(`executor HTTP ${response.status}: ${text.slice(0, 240)}`)
    return parsed
  } finally {
    clearTimeout(timer)
  }
}

export const invokePluginHooks = async (
  client: SupabaseClient,
  context: PluginRuntimeContext,
  event: string,
  payload: Record<string, unknown>,
  subject = '',
): Promise<{ effects: PluginHookEffect[]; warnings: string[] }> => {
  const config = executorConfig()
  const effects: PluginHookEffect[] = []
  const warnings: string[] = []
  let sandboxReady: boolean | null = null
  for (const plugin of context.active) {
    const hooks = plugin.hooks.filter((hook) => hookMatches(hook, event, subject))
    if (hooks.length === 0) continue
    if (!config) {
      warnings.push(`${plugin.displayName}: executor 未配置，${event} script hook 已跳过`)
      continue
    }
    if (sandboxReady === null) sandboxReady = await executorSandboxReady(config)
    if (!sandboxReady) {
      const detail = 'executor 尚未启用 bubblewrap 沙箱；脚本 hook 保持停用，Prompt / Skill / 普通 MCP 不受影响。'
      warnings.push(`${plugin.displayName}: ${detail}`)
      await writePluginSecurityEvent(
        client,
        context,
        plugin,
        'runtime',
        'blocked',
        'executor-sandbox-unavailable',
        detail,
      )
      continue
    }
    const signed = await client.storage
      .from('veyr-plugin-packages')
      .createSignedUrl(plugin.storagePath, 90)
    if (signed.error || !signed.data?.signedUrl) {
      warnings.push(`${plugin.displayName}: 无法为 executor 生成短期安装 URL`)
      continue
    }
    try {
      const installResult = await executorFetch(config, '/v1/install', {
        plugin_id: plugin.id,
        package_hash: plugin.packageHash,
        signed_url: signed.data.signedUrl,
        hooks: plugin.hooks
          .filter((hook) => hook.kind === 'script' && hook.scriptPath && hook.status === 'executor-required')
          .map((hook) => ({
            id: hook.id,
            event: hook.event,
            script_path: hook.scriptPath,
            timeout_ms: hook.timeoutMs,
          })),
      }, 8_000)
      await logExecutorSecurityEvents(client, context, plugin, installResult)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      warnings.push(`${plugin.displayName}: executor 安装/校验失败：${message}`)
      if (/security:/iu.test(message)) {
        await writePluginSecurityEvent(client, context, plugin, 'install', 'blocked', 'executor-install-security', message)
      }
      continue
    }
    for (const hook of hooks) {
      try {
        const response = asRecord(await executorFetch(config, '/v1/invoke', {
          invocation_id: crypto.randomUUID(),
          plugin_id: plugin.id,
          package_hash: plugin.packageHash,
          hook_id: hook.id,
          event,
          payload,
        }, hook.timeoutMs + 1_000))
        if (response.ok !== true) {
          warnings.push(`${plugin.displayName}/${hook.id}: hook 返回失败`)
          continue
        }
        effects.push(parseHookEffect(plugin.id, hook.id, response.output))
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        warnings.push(`${plugin.displayName}/${hook.id}: ${message}`)
        if (/security:|permission denied|operation not permitted|read-only file system/iu.test(message)) {
          await writePluginSecurityEvent(
            client,
            context,
            plugin,
            'runtime',
            'blocked',
            'sandbox-runtime-block',
            message,
            hook.sourcePath || hook.scriptPath,
          )
        }
      }
    }
  }
  return { effects, warnings }
}

export const applyPluginHookEffects = (
  messages: PluginRuntimeMessage[],
  effects: PluginHookEffect[],
  placement: 'prefix' | 'turn' = 'prefix',
) => {
  let result = [...messages]
  let blocked = false
  let blockReason: string | null = null
  const assistantPrefills: PluginAssistantPrefillCandidate[] = []
  const insertMessage = placement === 'turn' ? insertTurnMessage : insertPrefixMessage
  for (const effect of effects) {
    if (effect.replaceLatestUser !== null) {
      const index = [...result].map((item) => item.role).lastIndexOf('user')
      if (index >= 0) result[index] = { ...result[index], content: effect.replaceLatestUser }
    }
    if (effect.systemMessage) {
      result = insertMessage(result, { role: 'system', content: effect.systemMessage })
    }
    if (effect.developerMessage) {
      result = insertMessage(result, { role: 'developer', content: effect.developerMessage })
    }
    if (effect.assistantPrefill) {
      assistantPrefills.push({
        source: `hook:${effect.pluginId}:${effect.hookId}`,
        content: effect.assistantPrefill,
      })
    }
    if (effect.blocked) {
      blocked = true
      blockReason = effect.blockReason || '插件 hook 阻止了本次生成'
    }
  }
  return { messages: result, blocked, blockReason, assistantPrefills }
}
