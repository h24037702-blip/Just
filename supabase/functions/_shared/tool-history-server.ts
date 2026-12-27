import { getSupabaseAdminKey } from './supabase_secret.ts'
import { normalizeToolHistory, attachToolHistoryReplyNotes, TOOL_HISTORY_MIN_TEXT, type ToolHistoryRound } from './tool-history-core.ts'
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(v)
// Load the Edge-only SDK only when a canonical reply actually needs checking.
// The API runner is also imported by the repository's Node regression tests.
const admin = async () => {
  const { createClient } = await import('jsr:@supabase/supabase-js@2')
  return createClient(Deno.env.get('SUPABASE_URL')!,getSupabaseAdminKey(),{auth:{persistSession:false,autoRefreshToken:false}})
}
export async function toolHistoryBridge(owner:string, body:Record<string,unknown>) {
  if (!uuid(owner)) throw new Error('invalid owner')
  const raw=Deno.env.get('VEYR_LIBRARY_R2_URL')?.trim()
  const secret=Deno.env.get('VEYR_LIBRARY_R2_SECRET')?.trim()
  if (!raw || !secret) throw new Error('tool history bridge unavailable')
  const url=new URL(raw)
  if (url.protocol!=='https:' || url.username || url.password) throw new Error('invalid bridge')
  url.pathname=url.pathname.replace(/\/+$/u,'')+'/v1/tool-history'
  url.search='';url.hash=''
  const response=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+secret,'x-veyr-owner':owner,'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(1800)})
  if (!response.ok) throw new Error('tool history unavailable '+response.status)
  return await response.json() as Record<string,unknown>
}
export async function commitOwnedToolHistory(owner:string,sessionId:string,messageId:string,raw:unknown) {
  if (!uuid(owner)||!uuid(sessionId)||!uuid(messageId)) throw new Error('invalid identity')
  const draft=normalizeToolHistory(raw)
  if (!draft.calls.length) return {ok:true,skipped:true}
  // Verify the durable canonical reply, rather than trusting client text or
  // provider success claims supplied as part of a cache request.
  const {data,error}=await (await admin()).from('messages').select('id,content,meta,created_at').eq('user_id',owner).eq('session_id',sessionId).eq('id',messageId).eq('role','assistant').maybeSingle()
  if (error||!data) return {ok:true,skipped:true}
  const meta=(data.meta??{}) as Record<string,unknown>
  const completed=meta.generationState==='completed'||meta.delivery_state==='completed'
  if (!completed||meta.streaming===true||meta.outputTruncated===true||meta.outputBlocked===true||Array.from(String(data.content??'').replace(/\s/gu,'')).length<TOOL_HISTORY_MIN_TEXT) return {ok:true,skipped:true}
  const finish=String(meta.finishReason||meta.nativeFinishReason||'')
  if (meta.delivery_state!=='completed' && !/^(?:stop|end_turn|eos|eos_token|stop_sequence|completed)$/iu.test(finish)) return {ok:true,skipped:true}
  const generationId=uuid(meta.generationId)?meta.generationId:messageId
  const createdAt=Date.parse(data.created_at)
  if (!Number.isFinite(createdAt)) return {ok:true,skipped:true}
  const round:ToolHistoryRound={...attachToolHistoryReplyNotes(draft,String(data.content??'')),messageId,generationId,createdAt}
  return await toolHistoryBridge(owner,{action:'append',sessionId,round})
}
