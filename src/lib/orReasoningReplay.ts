// Keep only provider-supplied structured continuation records, never derive
// them from visible summaries. They are used within this generation only.
export const mergeOrReasoningDetails=(target:Record<string,unknown>[],value:unknown)=>{
  if(!Array.isArray(value))return
  for(const raw of value){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))continue
    const detail=raw as Record<string,unknown>
    const index=typeof detail.index==='number'?detail.index:target.length
    if(!Number.isInteger(index)||index<0||index>1024)continue
    const next=target[index]??{}
    for(const [key,part] of Object.entries(detail)){
      if(['text','summary','data','signature'].includes(key)&&typeof part==='string'){
        next[key]=String(next[key]??'')+part
      }else next[key]=part
    }
    target[index]=next
  }
}
export const readOrUsageDetails=(usage:Record<string,unknown>|null)=>{
 const p=usage?.prompt_tokens_details as Record<string,unknown>|undefined
 const c=usage?.completion_tokens_details as Record<string,unknown>|undefined
 const writes=p?.cache_write_tokens_details as Record<string,unknown>|undefined
 const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null
 return {reasoningTokens:number(c?.reasoning_tokens),cacheReadTokens:number(p?.cached_tokens),
   cacheWrite30mTokens:number(writes?.ttl_30m_tokens),cacheWrite12hTokens:number(writes?.ttl_12h_tokens)}
}
