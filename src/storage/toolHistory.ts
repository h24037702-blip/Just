import { supabase } from '../supabase/client'
import type { ToolHistoryDraft } from '../../supabase/functions/_shared/tool-history-core'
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
