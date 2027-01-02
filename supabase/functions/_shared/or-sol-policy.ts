// Wire-level policy scoped to the documented OpenRouter Sol endpoint.
export const isOrSolRoute = (base: string,id: string) => {
  try { return new URL(base).hostname.toLowerCase()==='openrouter.ai' && /^openai\/gpt-5\.6-sol(?:$|:)/i.test(id.trim()) }
  catch { return false }
}
export type OrSolPolicy={flex:boolean;longCache:boolean}
// Only resident tool families are eligible. The entire serialized tool schema
// precedes the message cache on some upstreams; never mark dynamic router groups.
const resident=new Set(['web_search','search_wiki','read_wiki','library_search','library_read','roll_dice','search_memory','read_skill','consult_voss','leave_voss_question','read_veyr_self','search_image_assets','present_asset','generate_image','home_mcp','ext_veyr_gateway__gateway_fetch','ext_veyr_gateway__gateway_resolve'])
export const hasOnlyResidentTools=(tools:unknown)=>!Array.isArray(tools)||tools.every(t=>{
  if(!t||typeof t!=='object')return false
  const row=t as Record<string,unknown>
  const fn=row.function as Record<string,unknown>|undefined
  return resident.has(String(fn?.name??row.name??''))
})
const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v??null)).length
type WireRow={role?:string;content?:unknown;tool_calls?:unknown}
const asRow=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as WireRow:null
const isMarkable=(v:unknown)=>{
  const row=asRow(v)
  return !!row&&['system','developer','user'].includes(row.role??'')&&typeof row.content==='string'&&!!row.content.trim()&&!row.tool_calls
}
export const applyOrSolPolicy=(payload:Record<string,unknown>,policy:OrSolPolicy,stableWireCount:number,responses:boolean)=>{
  if(policy.flex){
    payload.service_tier='flex'
    // An exact tier slug is required: service_tier alone can admit alternatives.
    payload.provider={only:['openai/flex'],allow_fallbacks:false,require_parameters:true}
  }
  if(!policy.flex)return {longCache:false,estimatedLongBytes:0,shortCache:false}
  payload.prompt_cache_options={mode:'explicit',ttl:'30m'}
  const key=responses?'input':'messages'
  const original=payload[key]
  if(!Array.isArray(original))return {longCache:false,estimatedLongBytes:0,shortCache:false}
  const rows=[...original]
  const limit=Math.min(rows.length,Math.max(0,stableWireCount))
  let core=-1
  for(let i=0;i<limit;i++){
    const row=asRow(rows[i])
    if(!row||!['system','developer'].includes(row.role??''))break
    if(isMarkable(row))core=i
  }
  // Conservative byte bound including tools and margin for provider framing.
  // This is an estimate, not an upstream token-count guarantee.
  const estimatedLongBytes=core<0?0:bytes(rows.slice(0,core+1))+bytes(payload.tools)
  const longCache=policy.longCache&&core>=0&&hasOnlyResidentTools(payload.tools)&&estimatedLongBytes>=1024&&estimatedLongBytes<=28000
  const mark=(i:number,ttl:'30m'|'12h')=>{
    const row=asRow(rows[i])!
    rows[i]={...row,content:[{type:responses?'input_text':'text',text:row.content,prompt_cache_breakpoint:{mode:'explicit',ttl}}]}
  }
  let short=-1
  for(let i=limit-1;i>=0;i--)if(isMarkable(rows[i])){short=i;break}
  if(short>=0&&(!longCache||short!==core))mark(short,'30m')
  if(longCache)mark(core,'12h')
  payload[key]=rows
  return {longCache,estimatedLongBytes,shortCache:short>=0&&(!longCache||short!==core)}
}
