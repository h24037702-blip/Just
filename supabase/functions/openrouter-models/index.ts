import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getSupabaseAdminKey } from '../_shared/supabase_secret.ts'
import { getProviderApiRoot } from '../_shared/provider-protocol.ts'
import { assertProviderCredentialBinding, assertSafeProviderBaseUrl, resolveProviderApiKey } from '../_shared/provider-security.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Max-Age': '86400',
}

type UpstreamModel = {
  id?: string
  model?: string
  model_id?: string
  name?: string
  display_name?: string
  context_length?: number | null
  context_window?: number | null
  max_context_length?: number | null
  capabilities?: Record<string, unknown> | null
  supported_parameters?: unknown
  input_modalities?: unknown
  architecture?: {
    modality?: unknown
    input_modalities?: unknown
    output_modalities?: unknown
  } | null
}

const stringList = (value: unknown): string[] => Array.isArray(value)
  ? value.filter((item): item is string => typeof item === 'string').map((item) => item.toLowerCase())
  : []

const normalizeCatalogModel = (raw: unknown): UpstreamModel | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const idCandidates = [row.id, row.model, row.model_id, row.name]
  const id = idCandidates.find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.trim()
  if (!id) return null
  return {
    ...(row as UpstreamModel),
    id,
    name: typeof row.display_name === 'string'
      ? row.display_name
      : typeof row.name === 'string' ? row.name : id,
  }
}

const catalogRows = (payload: unknown): unknown[] => {
  if (Array.isArray(payload)) return payload
  if (!payload || typeof payload !== 'object') return []
  const row = payload as Record<string, unknown>
  for (const key of ['data', 'models', 'items', 'results']) {
    if (Array.isArray(row[key])) return row[key] as unknown[]
  }
  return []
}

const inferModelCapabilities = (model: UpstreamModel): Record<string, boolean> => {
  const result: Record<string, boolean> = { text: true }
  if (model.capabilities && typeof model.capabilities === 'object') {
    for (const [key, value] of Object.entries(model.capabilities)) {
      if (typeof value === 'boolean') result[key] = value
    }
  }
  const inputs = new Set([
    ...stringList(model.input_modalities),
    ...stringList(model.architecture?.input_modalities),
  ])
  const modality = typeof model.architecture?.modality === 'string'
    ? model.architecture.modality.toLowerCase()
    : ''
  if (inputs.has('image') || modality.includes('image')) {
    result.vision = true
    result.image_input = true
  }
  if (inputs.has('audio') || modality.includes('audio')) result.audio_input = true
  if (inputs.has('video') || modality.includes('video')) result.video_input = true
  const outputs = new Set(stringList(model.architecture?.output_modalities))
  if (outputs.has('image')) result.image_output = true

  const supportedParameters = new Set(stringList(model.supported_parameters))
  // If the upstream model catalog explicitly supplies supported_parameters,
  // treat it as authoritative for request fields that commonly cause 400s.
  // When metadata is absent we leave the keys undefined so legacy/manual
  // models can keep their existing behavior and the user can override it.
  if (Array.isArray(model.supported_parameters)) {
    result.temperature = supportedParameters.has('temperature')
    result.top_p = supportedParameters.has('top_p')
    result.frequency_penalty = supportedParameters.has('frequency_penalty')
  }
  if (
    supportedParameters.has('reasoning')
    || supportedParameters.has('reasoning_effort')
    || supportedParameters.has('thinking')
    || supportedParameters.has('thinking_budget')
  ) {
    result.reasoning = true
  }
  if (supportedParameters.has('reasoning_effort')) result.reasoning_effort = true
  if (supportedParameters.has('thinking') || supportedParameters.has('thinking_budget')) result.thinking = true

  return result
}

type ProviderConfig = {
  id: string
  name: string | null
  base_url: string | null
  secret_name: string | null
  api_key: string | null
  active?: boolean | null
}

const resolveProvider = (value: ProviderConfig | null) => {
  if (!value) {
    return null
  }
  const rawBaseUrl = value.base_url?.trim() ?? ''
  const secretName = value.secret_name?.trim() ?? ''
  const visibleApiKey = value.api_key?.trim() ?? ''
  let baseUrl = ''
  try {
    baseUrl = visibleApiKey
      ? assertSafeProviderBaseUrl(rawBaseUrl)
      : assertProviderCredentialBinding(rawBaseUrl, secretName)
  } catch { return null }
  const modelsUrl = `${getProviderApiRoot(baseUrl)}/models`
  const apiKey = visibleApiKey || resolveProviderApiKey(secretName)
  if (!apiKey) return null
  return {
    name: value.name?.trim() || 'custom',
    modelsUrl,
    apiKey,
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders,
    })
  }

  const authHeader = req.headers.get('authorization')
  const apiKeyHeader = req.headers.get('apikey')
  if (!authHeader || !apiKeyHeader) {
    return new Response(JSON.stringify({ error: '缺少身份令牌' }), {
      status: 401,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
      },
    })
  }

  let userId = ''
  try {
    const authUrl = new URL('/auth/v1/user', new URL(req.url).origin)
    const authResponse = await fetch(authUrl, {
      headers: {
        apikey: apiKeyHeader,
        Authorization: authHeader,
      },
    })
    if (!authResponse.ok) {
      return new Response(JSON.stringify({ error: '身份令牌无效' }), {
        status: 401,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      })
    }
    const authData = await authResponse.json() as { id?: string }
    userId = authData.id ?? ''
  } catch {
    return new Response(JSON.stringify({ error: '身份令牌无效' }), {
      status: 401,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
      },
    })
  }

  let providerId: string | null = new URL(req.url).searchParams.get('provider_id')
  if (req.method === 'POST') {
    try {
      const payload = await req.json() as { provider_id?: string }
      providerId = typeof payload.provider_id === 'string' ? payload.provider_id : null
    } catch {
      providerId = null
    }
  }

  let providerRow: ProviderConfig | null = null
  let hasCanonicalProviders = false
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    if (supabaseUrl && userId) {
      const admin = createClient(supabaseUrl, getSupabaseAdminKey())
      const { count, error: countError } = await admin
        .from('llm_providers')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
      if (countError) throw countError
      hasCanonicalProviders = (count ?? 0) > 0

      let query = admin
        .from('llm_providers')
        .select('id,name,base_url,secret_name,api_key,active')
        .eq('user_id', userId)
      if (providerId) {
        query = query.eq('id', providerId)
      } else {
        query = query.eq('active', true).order('priority', { ascending: true })
      }
      const { data, error: providerError } = await query.limit(1).maybeSingle<ProviderConfig>()
      if (providerError) throw providerError
      providerRow = data ?? null
    }
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Provider 配置读取失败' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (providerId && !providerRow) {
    return new Response(JSON.stringify({ error: 'Provider 不存在或不属于当前用户' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
  if (!providerId && hasCanonicalProviders && !providerRow) {
    return new Response(JSON.stringify({ error: '已配置 Provider，但当前没有 active Provider' }), {
      status: 409,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const customProvider = resolveProvider(providerRow)
  if (providerRow && !customProvider) {
    return new Response(JSON.stringify({ error: 'Provider API 地址或 Key 配置无效' }), {
      status: 409,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
  const apiKey = customProvider?.apiKey || (!hasCanonicalProviders ? Deno.env.get('OPENROUTER_API_KEY') : null)
  if (!apiKey) {
    return new Response(JSON.stringify({ error: '服务未配置' }), {
      status: 500,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
      },
    })
  }

  try {
    const modelsUrl = customProvider?.modelsUrl ?? 'https://openrouter.ai/api/v1/models'
    const upstream = await fetch(modelsUrl, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      redirect: 'error',
    })

    if (!upstream.ok) {
      const errorText = await upstream.text()
      return new Response(JSON.stringify({ error: errorText || '上游服务错误' }), {
        status: upstream.status,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      })
    }

    const payload = await upstream.json()
    const models = catalogRows(payload)
      .map(normalizeCatalogModel)
      .filter((model): model is UpstreamModel & { id: string } => Boolean(model?.id))
      .map((model) => ({
        id: model.id,
        name: model.name ?? model.id,
        context_length: model.context_length
          ?? model.context_window
          ?? model.max_context_length
          ?? null,
        capabilities: inferModelCapabilities(model),
      }))

    return new Response(JSON.stringify({ models }), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return new Response(JSON.stringify({
      error: '模型目录请求失败',
      details: message,
      provider: customProvider?.name ?? 'openrouter',
    }), {
      status: 500,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
      },
    })
  }
})
