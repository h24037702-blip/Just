import { supabasePublicConfig } from '../supabase/client'
import type { McpAuth } from './mcpTools'
import { isPluginSafeModeLocallyEnabled } from '../storage/pluginSecurityEvents'
import { emitPluginRuntimeWarnings } from './pluginRuntimeWarnings'

export type ClientPluginHookEvent =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'PostModelRequest'
  | 'SessionStart'
  | 'Stop'
  | 'SessionEnd'

export type ClientPluginHookEffect = {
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

export type ClientPluginHookResult = {
  ok: boolean
  active: boolean
  effects: ClientPluginHookEffect[]
  warnings: string[]
}

export const callPluginHookEvent = async ({
  auth,
  event,
  turnText,
  modelId,
  subject,
  payload,
  signal,
}: {
  auth: McpAuth
  event: ClientPluginHookEvent
  turnText: string
  modelId: string
  subject?: string
  payload?: Record<string, unknown>
  signal?: AbortSignal
}): Promise<ClientPluginHookResult> => {
  if (isPluginSafeModeLocallyEnabled()) {
    return { ok: true, active: false, effects: [], warnings: [] }
  }
  if (!supabasePublicConfig) {
    const warnings = ['Supabase 未配置，插件 hook 无法运行']
    emitPluginRuntimeWarnings(warnings)
    return { ok: false, active: false, effects: [], warnings }
  }
  const response = await fetch(`${supabasePublicConfig.url}/functions/v1/veyr-plugin-hook`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      apikey: auth.anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      event,
      turn_text: turnText,
      model_id: modelId,
      subject: subject ?? '',
      payload: payload ?? {},
      plugin_safe_mode: isPluginSafeModeLocallyEnabled(),
    }),
    signal,
  })
  const body = await response.json().catch(() => null) as {
    ok?: unknown
    active?: unknown
    effects?: unknown
    warnings?: unknown
    error?: unknown
  } | null
  if (!response.ok) {
    const message = typeof body?.error === 'string' ? body.error : `Plugin hook HTTP ${response.status}`
    emitPluginRuntimeWarnings([message])
    throw new Error(message)
  }
  const effects = Array.isArray(body?.effects)
    ? body.effects.filter((item): item is ClientPluginHookEffect => Boolean(
        item && typeof item === 'object' && typeof (item as ClientPluginHookEffect).hookId === 'string',
      ))
    : []
  const warnings = Array.isArray(body?.warnings)
    ? body.warnings.filter((item): item is string => typeof item === 'string')
    : []
  emitPluginRuntimeWarnings(warnings)
  return {
    ok: body?.ok === true,
    active: body?.active === true,
    effects,
    warnings,
  }
}
