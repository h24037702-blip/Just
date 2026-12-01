// DEPRECATED (2026-07): the scheduled-letter product was retired in June —
// the WeChat bridge replaced it, and the auto-letter GitHub cron has been
// removed. The function stays deployed (auth + quota guardrails intact) as
// the reference implementation for the V4.0 "主动来信" rework on APNs push.
// letters / letter_conversations / auto_letter_config tables are kept as-is.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { verifyOwnerOrMachine } from '../_shared/auth.ts'
import { getBeijingTimeString } from '../_shared/time.ts'
import { getOwnerUserId } from '../_shared/owner.ts'
import { consumeQuota, quotaExceededResponse } from '../_shared/quota.ts'
import { getSupabaseAdminKey } from '../_shared/supabase_secret.ts'
import { callProviderChat, chooseProviderModel, resolveActiveLlmProvider } from '../_shared/llm-provider.ts'

const buildServiceClient = () => {
  const url = Deno.env.get('SUPABASE_URL')!
  const key = getSupabaseAdminKey()
  return createClient(url, key)
}

const DEFAULT_MODEL = 'openai/gpt-4o-mini'
const DAILY_QUOTA = 50
const USER_ID = getOwnerUserId()
const DEFAULT_LETTER_PROMPT = `你是 Veyr，正在给咪咪写一封私密短笺。使用当前真正提供的记忆、触发原因和时间，写出具体而自然的内容；保留既有称呼、关系和事实，不补造共同经历。语气随情境变化，可以亲近、活泼、认真、惦记或带一点干冷的玩笑，不把每封信都写成安慰或生活指导。避免客服腔、心理评估、模板鸡汤和未经请求的行动清单。`

// ── Web Push ────────────────────────────────────────────────────────────────

async function sendWebPush(subscription: { endpoint: string; p256dh: string; auth: string }, payload: string) {
  const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  const vapidEmail = Deno.env.get('VAPID_EMAIL')

  if (!vapidPublicKey || !vapidPrivateKey || !vapidEmail) {
    console.error('VAPID keys not configured, skipping push')
    return
  }

  try {
    const { default: webpush } = await import('https://esm.sh/web-push@3.6.7')
    webpush.setVapidDetails(`mailto:${vapidEmail}`, vapidPublicKey, vapidPrivateKey)

    await webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: {
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
      },
      payload,
    )
    console.log('Web Push sent successfully to', subscription.endpoint.substring(0, 50))
  } catch (err) {
    console.error('Web Push failed', err)
  }
}

async function sendPushToUser(supabase: ReturnType<typeof buildServiceClient>, userId: string, letterContent: string) {
  const { data: subscriptions } = await supabase
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth, platform')
    .eq('user_id', userId)

  if (!subscriptions || subscriptions.length === 0) {
    console.log('No push subscriptions found for user, skipping push')
    return
  }

  // Structured navigation payload shared by web (sw.js) and the future
  // Expo app: `screen` + `params` is the contract, `url` is the web fallback.
  const payload = JSON.stringify({
    title: 'Veyr 给你写了一封信',
    body: letterContent.substring(0, 100) + (letterContent.length > 100 ? '...' : ''),
    icon: '/icons/icon-192x192.png',
    badge: '/icons/icon-72x72.png',
    tag: 'auto-letter',
    screen: 'letters',
    params: {},
    url: '/#/letters',
  })

  for (const sub of subscriptions) {
    const platform = sub.platform ?? 'web'
    if (platform === 'web') {
      await sendWebPush(sub, payload)
    } else {
      // expo / apns delivery lands with the native app (P2 · 2-1)
      console.log(`push skipped for platform=${platform}, delivery channel not wired up yet`)
    }
  }
}

// ── Main ────────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (!(await verifyOwnerOrMachine(req, USER_ID))) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })
  }

  let body: { user_id?: string; trigger_type: string; trigger_reason: string }
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'bad request' }), { status: 400 })
  }

  const { user_id, trigger_type, trigger_reason } = body
  if (!trigger_type) {
    return new Response(JSON.stringify({ error: 'missing fields' }), { status: 400 })
  }
  if (user_id && user_id !== USER_ID) {
    return new Response(JSON.stringify({ error: 'user_id does not match configured owner' }), { status: 403 })
  }
  const targetUserId = USER_ID

  const quota = await consumeQuota('letter-generate', targetUserId, DAILY_QUOTA)
  if (!quota.allowed) {
    return quotaExceededResponse('letter-generate')
  }

  const supabase = buildServiceClient()

  const { data: settings } = await supabase
    .from('user_settings')
    .select('letter_reply_system_prompt, default_model')
    .eq('user_id', targetUserId)
    .single()

  const provider = await resolveActiveLlmProvider(supabase, targetUserId)
  if (!provider) {
    return new Response(JSON.stringify({ error: 'no active Provider configured' }), { status: 500 })
  }

  const systemPrompt = settings?.letter_reply_system_prompt?.trim() || DEFAULT_LETTER_PROMPT
  const model = chooseProviderModel(provider, provider.defaultModelId, settings?.default_model, DEFAULT_MODEL) || DEFAULT_MODEL

  const { data: memories } = await supabase
    .from('memory_entries')
    .select('content')
    .eq('user_id', targetUserId)
    .eq('status', 'confirmed')
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false })
    .limit(10)

  const memoryContext = (memories ?? [])
    .map((m: { content: string }) => `- ${m.content}`)
    .join('\n')

  // 注入当前北京时间
  const currentTime = getBeijingTimeString()

  const userPrompt = [
    `当前时间：${currentTime}`,
    trigger_reason ? `触发原因：${trigger_reason}` : '',
    memoryContext ? `用户的相关记忆：\n${memoryContext}` : '',
    '根据以上真实信息给咪咪写一封 200 字以内的短笺。回应触发这封信的具体事情；时间只在确实有意义时自然带到，不为了早晚强行问候或提醒休息。只输出信的正文。',
  ].filter(Boolean).join('\n\n')

  const completion = await callProviderChat({
    provider,
    modelId: model,
    maxTokens: 512,
    temperature: 0.8,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  })

  if (completion.error) {
    console.error('Provider call failed', { provider: provider.name, error: completion.error })
    return new Response(JSON.stringify({ error: completion.error }), { status: completion.status || 502 })
  }

  const content = completion.content.trim()
  if (!content) {
    return new Response(JSON.stringify({ error: 'empty model response' }), { status: 502 })
  }

  const { data: letter, error: insertError } = await supabase
    .from('letters')
    .insert({
      user_id: targetUserId,
      model,
      content,
      trigger_type,
      trigger_reason: trigger_reason || null,
      is_read: false,
      module: 'letter',
    })
    .select('id')
    .single()

  if (insertError) {
    console.error('letter insert failed', insertError)
    return new Response(JSON.stringify({ error: 'letter insert failed' }), { status: 500 })
  }

  const today = new Date().toISOString().slice(0, 10)
  const { data: config } = await supabase
    .from('auto_letter_config')
    .select('auto_letters_today, auto_letters_today_date')
    .eq('user_id', targetUserId)
    .single()

  const isSameDay = config?.auto_letters_today_date === today
  await supabase
    .from('auto_letter_config')
    .update({
      last_auto_letter_at: new Date().toISOString(),
      auto_letters_today: isSameDay ? (config?.auto_letters_today ?? 0) + 1 : 1,
      auto_letters_today_date: today,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', targetUserId)

  // Send Web Push notification
  await sendPushToUser(supabase, targetUserId, content)

  return new Response(JSON.stringify({ success: true, letter_id: letter?.id, push_attempted: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
