import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getOwnerUserId } from '../_shared/owner.ts'
import { verifyOwnerOrMachine } from '../_shared/auth.ts'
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim()
  if (!supabaseUrl) return json({ error: 'service_not_configured' }, 500)

  let body: { action?: string; session_id?: string | null } = {}
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  if (body.action !== 'read') return json({ error: 'unknown_action' }, 400)

  const ownerId = getOwnerUserId()
  if (!await verifyOwnerOrMachine(req, ownerId)) {
    return json({ error: 'unauthorized' }, 401)
  }

  const admin = createClient(supabaseUrl, getSupabaseAdminKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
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

  if (!selected) return json({ sessions: safeSessions, selected_session_id: null, messages: [] })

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
