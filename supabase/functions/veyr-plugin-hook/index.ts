/// <reference types="npm:@supabase/functions-js@2.110.8/src/edge-runtime.d.ts" />
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { isAllowedBrowserOrigin } from '../_shared/cors.ts'
import { getSupabaseAdminKey } from '../_shared/supabase_secret.ts'
import {
  invokePluginHooks,
  loadPluginRuntimeContext,
} from '../_shared/plugin-host-runtime.ts'

const ALLOWED_EVENTS = new Set([
  'PreToolUse',
  'PostToolUse',
  'PostModelRequest',
  'SessionStart',
  'Stop',
  'SessionEnd',
])

const corsHeadersForOrigin = (origin: string): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
})

const jsonResponse = (
  payload: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
) => new Response(JSON.stringify(payload), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
})

const verifyUser = async (supabaseUrl: string, apiKey: string, authorization: string) => {
  const response = await fetch(new URL('/auth/v1/user', supabaseUrl), {
    headers: { apikey: apiKey, Authorization: authorization },
    redirect: 'error',
  })
  if (!response.ok) return ''
  const payload = await response.json().catch(() => null) as { id?: unknown } | null
  return typeof payload?.id === 'string' ? payload.id : ''
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? ''
  const corsHeaders = corsHeadersForOrigin(origin)
  if (!isAllowedBrowserOrigin(origin)) return jsonResponse({ error: '来源不允许' }, 403, corsHeaders)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: '只支持 POST' }, 405, corsHeaders)

  const authorization = request.headers.get('authorization') ?? ''
  const apiKey = request.headers.get('apikey') ?? ''
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  if (!authorization || !apiKey || !supabaseUrl) {
    return jsonResponse({ error: '缺少身份或服务配置' }, 401, corsHeaders)
  }

  const userId = await verifyUser(supabaseUrl, apiKey, authorization).catch(() => '')
  if (!userId) return jsonResponse({ error: '身份令牌无效' }, 401, corsHeaders)

  const body = await request.json().catch(() => null) as {
    event?: unknown
    turn_text?: unknown
    model_id?: unknown
    subject?: unknown
    payload?: unknown
    plugin_safe_mode?: unknown
  } | null
  const event = typeof body?.event === 'string' ? body.event : ''
  if (!ALLOWED_EVENTS.has(event)) return jsonResponse({ error: '不支持的 hook event' }, 400, corsHeaders)

  const turnText = typeof body?.turn_text === 'string' ? body.turn_text.slice(0, 40_000) : ''
  const modelId = typeof body?.model_id === 'string' ? body.model_id.slice(0, 240) : ''
  const subject = typeof body?.subject === 'string' ? body.subject.slice(0, 512) : ''
  const hookPayload = body?.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
    ? body.payload as Record<string, unknown>
    : {}
  if (JSON.stringify(hookPayload).length > 128_000) {
    return jsonResponse({ error: 'hook payload 过大' }, 413, corsHeaders)
  }

  let admin
  try {
    admin = createClient(supabaseUrl, getSupabaseAdminKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  } catch (error) {
    console.error('[veyr-plugin-hook] admin client unavailable', error)
    return jsonResponse({ error: '服务凭据不可用' }, 500, corsHeaders)
  }

  try {
    const context = await loadPluginRuntimeContext(admin, userId, {
      messages: [{ role: 'user', content: turnText }],
      model: modelId,
      modelId,
      pluginSafeMode: body?.plugin_safe_mode === true,
    })
    if (context.active.length === 0) {
      return jsonResponse({ ok: true, active: false, effects: [], warnings: context.warnings }, 200, corsHeaders)
    }
    const result = await invokePluginHooks(admin, context, event, hookPayload, subject)
    return jsonResponse({
      ok: true,
      active: true,
      effects: result.effects,
      warnings: [...context.warnings, ...result.warnings],
    }, 200, corsHeaders)
  } catch (error) {
    console.warn('[veyr-plugin-hook] hook runtime degraded', error)
    return jsonResponse({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      effects: [],
      warnings: ['plugin hook runtime degraded'],
    }, 200, corsHeaders)
  }
})
