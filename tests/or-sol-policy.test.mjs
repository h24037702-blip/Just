import test from 'node:test'
import assert from 'node:assert/strict'
import {applyOrSolPolicy,isOrSolRoute} from '../supabase/functions/_shared/or-sol-policy.ts'
const messages=()=>[{role:'system',content:'x'.repeat(2500)},{role:'user',content:'old'},{role:'assistant',content:'reply'},{role:'user',content:'new'}]
test('strict Flex endpoint and mixed explicit cache TTLs leave dynamic tail intact',()=>{
 const p={messages:messages()}; const original=structuredClone(p.messages)
 const result=applyOrSolPolicy(p,{flex:true,longCache:true},3,false)
 assert.equal(p.service_tier,'flex');assert.deepEqual(p.provider.only,['openai/flex']);assert.equal(p.provider.allow_fallbacks,false)
 assert.equal(result.longCache,true);assert.equal(p.messages[0].content[0].prompt_cache_breakpoint.ttl,'12h')
 assert.equal(p.messages[1].content[0].prompt_cache_breakpoint.ttl,'30m');assert.deepEqual(p.messages[3],original[3])
})
test('dynamic tools and oversized prefixes do not receive long marks',()=>{
 const p={messages:messages(),tools:[{function:{name:'dynamic_tool'}}]}
 assert.equal(applyOrSolPolicy(p,{flex:true,longCache:true},3,false).longCache,false)
 const q={messages:[{role:'system',content:'x'.repeat(30000)}]}
 assert.equal(applyOrSolPolicy(q,{flex:true,longCache:true},1,false).longCache,false)
})
test('scope and Responses controls',()=>{
 assert.equal(isOrSolRoute('https://openrouter.ai/api/v1','openai/gpt-5.6-sol'),true)
 assert.equal(isOrSolRoute('https://zenmux.ai/api/v1','openai/gpt-5.6-sol'),false)
 const p={input:messages()}
 applyOrSolPolicy(p,{flex:true,longCache:true},3,true)
 assert.equal(p.input[0].content[0].type,'input_text')
})
