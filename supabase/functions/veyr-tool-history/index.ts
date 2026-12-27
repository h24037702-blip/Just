import { getVerifiedUserJwtId } from '../_shared/auth.ts'
import { isApprovedSupabaseSecretKey } from '../_shared/supabase_secret.ts'
import { getOwnerUserId } from '../_shared/owner.ts'
import { isAllowedBrowserOrigin } from '../_shared/cors.ts'
import { commitOwnedToolHistory, toolHistoryBridge } from '../_shared/tool-history-server.ts'
const uuid = (v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(v)
Deno.serve(async req=>{
  const origin=req.headers.get('origin')
  const cors={'Access-Control-Allow-Origin':origin??'*','Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'}
  const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json'}})
  if(origin&&!isAllowedBrowserOrigin(origin)) return json({error:'origin'},403)
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:cors})
  if(req.method!=='POST') return json({error:'method'},405)
  try{
    const machine=isApprovedSupabaseSecretKey(req.headers.get('apikey')??'')
    const owner=machine?getOwnerUserId():await getVerifiedUserJwtId(req)
    if(!owner)return json({error:'unauthorized'},401)
    const raw=await req.text()
    if(new TextEncoder().encode(raw).byteLength>16384)return json({error:'too large'},413)
    const body=JSON.parse(raw)
    if(!uuid(body.sessionId))return json({error:'session'},400)
    if(body.action==='append'){
      if(!uuid(body.messageId))return json({error:'message'},400)
      return json(await commitOwnedToolHistory(owner,body.sessionId,body.messageId,body.draft))
    }
    if(!['read','touch','delete'].includes(body.action))return json({error:'action'},400)
    return json(await toolHistoryBridge(owner,{action:body.action,sessionId:body.sessionId}))
  }catch{
    // No raw tool output, credentials, or record contents in logs.
    return json({error:'tool history unavailable'},503)
  }
})
