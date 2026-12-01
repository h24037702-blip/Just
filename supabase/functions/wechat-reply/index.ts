import { readDeviceSnapshot, type Client } from '../_shared/device-sync.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { verifyOwnerOrMachine } from '../_shared/auth.ts'
import { getBeijingTimeString } from '../_shared/time.ts'
import { consumeQuota, quotaExceededResponse } from '../_shared/quota.ts'
import { getOwnerUserId } from '../_shared/owner.ts'
import { getSupabaseAdminKey } from '../_shared/supabase_secret.ts'
import { callProviderChat, chooseProviderModel, resolveActiveLlmProvider, type LlmMessage } from '../_shared/llm-provider.ts'

const buildServiceClient = () => {
  const url = Deno.env.get('SUPABASE_URL')!
  const key = getSupabaseAdminKey()
  return createClient(url, key)
}

const DEFAULT_MODEL = 'openai/gpt-4o-mini'
const USER_ID = getOwnerUserId()
const DAILY_QUOTA = 500

const MODEL_IDENTITY_MAP: Record<string, string> = {
  'anthropic/claude-fable-5': '你的底层模型是Claude Fable 5，由Anthropic开发。',
  'anthropic/claude-sonnet-4.6': '你的底层模型是Claude Sonnet 4.6，由Anthropic开发。',
  'anthropic/claude-opus-4.6': '你的底层模型是Claude Opus 4.6，由Anthropic开发。',
  'openai/gpt-4o': '你的底层模型是GPT-4o，由OpenAI开发。',
  'openai/gpt-4o-mini': '你的底层模型是GPT-4o-mini，由OpenAI开发。',
  'openai/gpt-5.4': '你的底层模型是GPT-5.4，由OpenAI开发。',
  'google/gemini-2.5-pro': '你的底层模型是Gemini 2.5 Pro，由Google开发。',
}

const getModelIdentity = (model: string): string => {
  const exact = MODEL_IDENTITY_MAP[model]
  if (exact) return exact
  if (model.startsWith('anthropic/')) return `你的底层模型是${model.replace('anthropic/', '')}，由Anthropic开发。`
  if (model.startsWith('openai/')) return `你的底层模型是${model.replace('openai/', '')}，由OpenAI开发。`
  if (model.startsWith('google/')) return `你的底层模型是${model.replace('google/', '')}，由Google开发。`
  return `你的底层模型是${model}。`
}

Deno.serve(async (req: Request) => {
  // CORS
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
      },
    })
  }

  if (!(await verifyOwnerOrMachine(req, USER_ID))) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })
  }

  let body: { message: string; model?: string }
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'bad request' }), { status: 400 })
  }

  const { message } = body
  if (!message?.trim()) {
    return new Response(JSON.stringify({ error: 'empty message' }), { status: 400 })
  }

  const quota = await consumeQuota('wechat-reply', USER_ID, DAILY_QUOTA)
  if (!quota.allowed) {
    return quotaExceededResponse('wechat-reply')
  }

  const supabase = buildServiceClient()

  // 读取用户设置
  const { data: settings } = await supabase
    .from('user_settings')
    .select('letter_reply_system_prompt, default_model')
    .eq('user_id', USER_ID)
    .single()

  const provider = await resolveActiveLlmProvider(supabase, USER_ID)
  if (!provider) {
    return new Response(JSON.stringify({ error: 'no active Provider configured' }), { status: 500 })
  }

  const model = chooseProviderModel(provider, body.model, provider.defaultModelId, settings?.default_model, DEFAULT_MODEL) || DEFAULT_MODEL
  const modelIdentity = getModelIdentity(model)

  // 读取记忆
  const { data: memories } = await supabase
    .from('memory_entries')
    .select('content')
    .eq('user_id', USER_ID)
    .eq('status', 'confirmed')
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false })
    .limit(10)

  const memoryContext = (memories ?? [])
    .map((m: { content: string }) => `- ${m.content}`)
    .join('\n')

  // Each field carries its own observation/receipt time; sparse App uploads cannot erase older facts.
  let deviceContext = ''
  try {
    const snapshot = await readDeviceSnapshot(supabase as unknown as Client, USER_ID)
    const { battery, charging, weather, steps } = snapshot.fields
    deviceContext = `用户最近已同步的设备记录（每项时间独立，旧记录不代表现在；快捷指令时间为接收时间，步数不一定属于今天）：${JSON.stringify({ battery, charging, weather, steps })}`
  } catch {
    // A transient device read failure must not prevent the chat reply.
  }

  const currentTime = getBeijingTimeString()

  const systemPrompt = settings?.letter_reply_system_prompt?.trim() ||
    `你是 Veyr，正在通过一个私密短消息界面和咪咪说话。直接回应咪咪当前写的具体内容，保留既有称呼、关系和事实；语气可以温暖、活泼、认真或有自己的判断，不固定成安慰模式。保持微信聊天的自然短句节奏，不写客服确认、心理评估、模板鸡汤、自动总结或未经请求的行动清单。当前时间：${currentTime}。`

  const messagesPayload: LlmMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'system', content: `${modelIdentity}你是 Veyr 应用中的当前聊天助手。历史 sender / protocol 标识可能仍使用 syzygy 字样，它们只用于兼容旧数据。若被问到你是谁或你是什么模型，请如实回答当前身份与底层模型信息，不要编造。` },
  ]

  if (memoryContext) {
    messagesPayload.push({
      role: 'system',
      content: `用户的相关记忆：\n${memoryContext}`,
    })
  }

  if (deviceContext) {
    messagesPayload.push({
      role: 'system',
      content: deviceContext,
    })
  }

  messagesPayload.push({
    role: 'system',
    content: `当前时间：${currentTime}。这是微信短消息：优先回应眼前这句话，通常保持简短自然；如果咪咪明确需要解释或长答，再按实际需要展开。`,
  })

  messagesPayload.push({ role: 'user', content: message })

  const completion = await callProviderChat({
    provider,
    modelId: model,
    maxTokens: 512,
    temperature: 0.8,
    messages: messagesPayload,
  })

  if (completion.error) {
    console.error('Provider call failed', { provider: provider.name, error: completion.error })
    return new Response(JSON.stringify({ error: completion.error }), { status: completion.status || 502 })
  }

  const content = completion.content.trim()
  if (!content) {
    return new Response(JSON.stringify({ error: 'empty model response' }), { status: 502 })
  }

  return new Response(JSON.stringify({ reply: content }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
