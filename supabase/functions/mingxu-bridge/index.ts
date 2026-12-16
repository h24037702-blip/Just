import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getOwnerUserId } from '../_shared/owner.ts'
import { getVerifiedUserJwtId, timingSafeEqual } from '../_shared/auth.ts'
import { getSupabaseAdminKey } from '../_shared/supabase_secret.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (payload: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })

const sha256Hex = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const randomToken = () => {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  let raw = ''
  for (const byte of bytes) raw += String.fromCharCode(byte)
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim()
  if (!supabaseUrl) return json({ error: 'service_not_configured' }, 500)

  let body: { action?: string; token?: string; session_id?: string | null } = {}
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad_request' }, 400)
  }

  const admin = createClient(supabaseUrl, getSupabaseAdminKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  if (body.action === 'create' || body.action === 'revoke') {
    const userId = await getVerifiedUserJwtId(req)
    const ownerId = getOwnerUserId()
    if (!userId || !timingSafeEqual(userId, ownerId)) {
      return json({ error: 'unauthorized' }, 401)
    }

    if (body.action === 'revoke') {
      const { error } = await admin
        .from('veyr_mingxu_bridge_tokens')
        .update({ revoked_at: new Date().toISOString() })
        .eq('user_id', ownerId)
        .is('revoked_at', null)
      if (error) {
        console.error('[mingxu-bridge] revoke failed', error)
        return json({ error: 'revoke_failed' }, 500)
      }
      return json({ ok: true })
    }

    const token = randomToken()
    const tokenHash = await sha256Hex(token)
    const now = new Date().toISOString()

    const { error: revokeError } = await admin
      .from('veyr_mingxu_bridge_tokens')
      .update({ revoked_at: now })
      .eq('user_id', ownerId)
      .is('revoked_at', null)
    if (revokeError) {
      console.error('[mingxu-bridge] old token revoke failed', revokeError)
      return json({ error: 'create_failed' }, 500)
    }

    const { error: insertError } = await admin
      .from('veyr_mingxu_bridge_tokens')
      .insert({ user_id: ownerId, token_hash: tokenHash, label: '明绪' })
    if (insertError) {
      console.error('[mingxu-bridge] token insert failed', insertError)
      return json({ error: 'create_failed' }, 500)
    }

    return json({ token })
  }

  if (body.action !== 'read') return json({ error: 'unknown_action' }, 400)

  const token = body.token?.trim() ?? ''
  if (token.length < 32 || token.length > 256) return json({ error: 'invalid_link' }, 401)

  const tokenHash = await sha256Hex(token)
  const { data: tokenRow, error: tokenError } = await admin
    .from('veyr_mingxu_bridge_tokens')
    .select('id,user_id')
    .eq('token_hash', tokenHash)
    .is('revoked_at', null)
    .maybeSingle()

  if (tokenError) {
    console.error('[mingxu-bridge] token lookup failed', tokenError)
    return json({ error: 'read_failed' }, 500)
  }
  if (!tokenRow?.user_id) return json({ error: 'invalid_link' }, 401)

  const ownerId = getOwnerUserId()
  if (!timingSafeEqual(tokenRow.user_id, ownerId)) return json({ error: 'invalid_link' }, 401)

  void admin
    .from('veyr_mingxu_bridge_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', tokenRow.id)
    .then(({ error }) => {
      if (error) console.warn('[mingxu-bridge] last_used update failed', error)
    })

  const { data: sessions, error: sessionsError } = await admin
    .from('sessions')
    .select('id,title,created_at,updated_at,is_archived,current_message_id')
    .eq('user_id', ownerId)
    .order('updated_at', { ascending: false })
    .limit(60)

  if (sessionsError) {
    console.error('[mingxu-bridge] sessions read failed', sessionsError)
    return json({ error: 'read_failed' }, 500)
  }

  const safeSessions = sessions ?? []
  const requested = body.session_id
    ? safeSessions.find((session) => session.id === body.session_id)
    : null
  const selected = requested
    ?? safeSessions.find((session) => !session.is_archived)
    ?? safeSessions[0]
    ?? null

  if (!selected) {
    return json({ sessions: safeSessions, selected_session_id: null, messages: [] })
  }

  const { data: messages, error: messagesError } = await admin
    .from('messages')
    .select('id,session_id,role,content,created_at,client_id,client_created_at,parent_message_id,branch_position')
    .eq('user_id', ownerId)
    .eq('session_id', selected.id)
    .order('created_at', { ascending: false })
    .limit(200)

  if (messagesError) {
    console.error('[mingxu-bridge] messages read failed', messagesError)
    return json({ error: 'read_failed' }, 500)
  }

  return json({
    sessions: safeSessions,
    selected_session_id: selected.id,
    messages: [...(messages ?? [])].reverse(),
  })
})
