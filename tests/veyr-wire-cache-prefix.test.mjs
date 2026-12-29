import assert from 'node:assert/strict'
import test from 'node:test'
import { buildResponsesInput, stableHistoryPrefixCount, leadingStableInstructionCount, keepClaudeTurnInstructionsInPlace } from '../supabase/functions/_shared/provider-protocol.ts'
import { applyAnthropicPromptCaching } from '../supabase/functions/openrouter-chat/prompt-cache.ts'
const m=(role,content)=>({role,content})
const history=[m('system','fixed persona'),m('system','fixed summary'),m('user','past question'),m('assistant','past answer')]
const canonical=[...history,m('user','current question')]
const makeTurn=(n)=>[...history,m('system','memory '+n),m('user','search note '+n),canonical.at(-1),{role:'assistant',content:'',tool_calls:[{id:'call_1',function:{name:'read',arguments:'{}'}}]}, {role:'tool',content:'tool '+n,tool_call_id:'call_1'},m('developer','style '+n)]
test('Chat and Responses retain the same serialized history when dynamic injections change',()=>{
  const a=makeTurn(1), b=makeTurn(2)
  assert.equal(stableHistoryPrefixCount(canonical,a),history.length)
  assert.equal(stableHistoryPrefixCount(canonical,b),history.length)
  assert.deepEqual(a.slice(0,history.length),b.slice(0,history.length))
  assert.deepEqual(buildResponsesInput(a).slice(0,history.length),buildResponsesInput(b).slice(0,history.length))
  assert.equal(buildResponsesInput(a).at(-1).content,'style 1')
  assert.equal(buildResponsesInput(a).find(x=>x.type==='function_call_output').output,'tool 1')
})
test('Claude compatibility does not hoist turn memory or developer notes into stable system blocks',()=>{
  const a=keepClaudeTurnInstructionsInPlace(makeTurn(1),history.length)
  const b=keepClaudeTurnInstructionsInPlace(makeTurn(2),history.length)
  assert.equal(leadingStableInstructionCount(a,history.length),2)
  assert.deepEqual(a.slice(0,history.length),b.slice(0,history.length))
  assert.equal(a[4].role,'user')
  assert.match(a[4].content,/memory 1/)
  assert.match(a.at(-1).content,/style 1/)
  assert.equal(a.at(-1).role,'user')
  assert.equal(a.filter(x=>x.role==='system').length,2)
})
test('explicit Anthropic cache breakpoints never move into dynamic tool rounds',()=>{
  const messages=keepClaudeTurnInstructionsInPlace(makeTurn(1),history.length)
  const tools=[{type:'function',function:{name:'read'}}]
  const payload={messages,tools}
  const original=JSON.stringify(payload)
  applyAnthropicPromptCaching(payload,history.length)
  assert.equal(payload.messages[3].content[0].cache_control.type,'ephemeral')
  assert.equal(typeof payload.messages[4].content,'string')
  assert.equal(typeof payload.messages[6].content,'string')
  assert.equal(typeof payload.messages[7].content,'string')
  assert.equal(JSON.stringify({messages,tools}),original)
  const zero={messages:[m('system','dynamic only')]}
  applyAnthropicPromptCaching(zero,0)
  assert.equal(zero.messages[0].content,'dynamic only')
})
test('explicit depth changes honestly shorten the reusable prefix instead of deleting or moving messages',()=>{
  const changed=[canonical[0],m('system','deep context'),...canonical.slice(1)]
  assert.equal(stableHistoryPrefixCount(canonical,changed),1)
  assert.equal(changed.length,canonical.length+1)
})
