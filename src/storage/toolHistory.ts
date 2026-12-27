import { supabase } from '../supabase/client'
import { normalizeToolHistoryRounds, selectToolHistoryRounds, type ToolHistoryDraft } from '../../supabase/functions/_shared/tool-history-core'
import type { ChatMessage } from '../types'
type Auth={accessToken:string;anonKey:string}
export async function requestToolHistory(auth:Auth,body:Record<string,unknown>):Promise<Record<string,unknown>|null>{
  try{
    const root=(import.meta.env.VITE_SUPABASE_URL as string|undefined)?.replace(/\/+$/u,'')
    if(!root)return null
    const response=await fetch(root+'/functions/v1/veyr-tool-history',{method:'POST',headers:{Authorization:'Bearer '+auth.accessToken,apikey:auth.anonKey,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(2200)})
    return response.ok?await response.json() as Record<string,unknown>:null
  }catch{return null}
}
export const saveToolHistory=(auth:Auth,sessionId:string,messageId:string,draft:ToolHistoryDraft)=>requestToolHistory(auth,{action:'append',sessionId,messageId,draft})
export async function deleteToolHistory(sessionId:string){
  try{
    const {data}=await supabase!.auth.getSession()
    const accessToken=data.session?.access_token
    const anonKey=import.meta.env.VITE_SUPABASE_ANON_KEY as string|undefined
    if(accessToken&&anonKey)await requestToolHistory({accessToken,anonKey},{action:'delete',sessionId})
  }catch{/* Deleting chat must not fail due to an optional cache. */}
}

/** Only query the canonical ancestor chain when the current device has not
 * loaded the whole branch. The existing RPC returns only matching cached IDs
 * and meta; never download a second full transcript to resolve six records. */
export async function selectBranchToolHistory(raw:unknown,sessionId:string,tipId:string|null,local:ChatMessage[]){
  const entries=normalizeToolHistoryRounds(raw)
  if(!entries.length||!tipId)return selectToolHistoryRounds([],[])
  const byId=new Map(local.map(message=>[message.id,message]))
  const ids=new Set<string>()
  const seen=new Set<string>()
  let cursor:string|null=tipId
  let complete=false
  while(cursor&&!seen.has(cursor)){
    seen.add(cursor)
    const message=byId.get(cursor)
    if(!message||message.sessionId!==sessionId)break
    if(!message.meta?.contextExcluded)ids.add(message.id)
    cursor=message.parentMessageId??null
    if(!cursor){complete=true;break}
  }
  if(complete||entries.every(row=>seen.has(row.messageId)))return selectToolHistoryRounds(entries,ids)
  try{
    if(!supabase)return selectToolHistoryRounds(entries,ids)
    const {data,error}=await supabase.rpc('veyr_chat_branch_path',{p_session_id:sessionId,p_tip_message_id:tipId})
      .select('id,meta').in('id',entries.map(row=>row.messageId)).abortSignal(AbortSignal.timeout(1800))
    if(error)return selectToolHistoryRounds(entries,ids)
    const allowed=(data??[]).filter(row=>{
      const meta=row.meta
      return !meta||typeof meta!=='object'||Array.isArray(meta)||meta.contextExcluded!==true
    }).map(row=>row.id)
    return selectToolHistoryRounds(entries,allowed)
  }catch{return selectToolHistoryRounds(entries,ids)}
}
