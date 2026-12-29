import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { splitEmbeddedThinkTags } from '../supabase/functions/_shared/assistant-content.ts'
import { normalizeResponsesUsage, transformResponsesSseToChat } from '../supabase/functions/_shared/provider-protocol.ts'
const edge = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')
test('history uses explicit covered boundary, never text deduplication', () => {
  assert.doesNotMatch(edge, /removeCoveredHistoryFromPrefix/)
  assert.match(edge, /const systemMessages = args.systemMessages/)
  assert.match(edge, /fullHistory.slice\(compressedUpToIndex \+ 1\)/)
  assert.match(edge, /compressedUpToMessageId: refreshBoundaryId/)
})
test('thought tags separated without losing visible answer or quoted code', () => {
  assert.deepEqual(splitEmbeddedThinkTags('<think>private</think>answer'), {content:'answer',reasoning:'private'})
  assert.deepEqual(splitEmbeddedThinkTags('answer<think>unfinished'), {content:'answer',reasoning:'unfinished'})
  assert.deepEqual(splitEmbeddedThinkTags('`<think>example</think>`'), {content:'`<think>example</think>`',reasoning:''})
})
test('Responses completion preserves usage and final-only visible summary', async () => {
  assert.equal(normalizeResponsesUsage({input_tokens:99,output_tokens:8}).prompt_tokens,99)
  const event = {type:'response.completed',response:{model:'test',output:[{type:'reasoning',summary:[{text:'summary'}]},{type:'message',content:[{type:'output_text',text:'answer'}]}],usage:{input_tokens:99,output_tokens:8,output_tokens_details:{reasoning_tokens:3}}}}
  const source = new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\n\n'));c.close()}})
  const stream = await new Response(transformResponsesSseToChat(source,'test')).text()
  assert.match(stream, /"reasoning":"summary"/)
  assert.match(stream, /"content":"answer"/)
  assert.match(stream, /"prompt_tokens":99/)
  assert.match(stream, /"reasoning_tokens":3/)
})
test('ZenMux retains reasoning enable and records actual wire shape', () => {
  assert.match(edge,/payload.reasoning = \{ enabled: true, \.\.\.\(effort \? \{ effort \} : \{\}\) \}/)
  assert.match(edge,/actualReasoningSent = providerResult.reasoningSent/)
  assert.match(edge,/actualWireStats = providerResult.wireStats/)
  assert.match(edge,/stripIncompatibleReasoningSampling\(payload, provider, options\)/)
  assert.match(edge,/coveredMessageCount: boundaryId/)
})

test('Responses supports string summary arrays and provider-visible reasoning body parts', async () => {
  const { responsesToChatCompletion } = await import('../supabase/functions/_shared/provider-protocol.ts')
  assert.equal(responsesToChatCompletion({output:[{type:'reasoning',summary:['one',' two']}]},'test').choices[0].message.reasoning,'one two')
  assert.equal(responsesToChatCompletion({output:[{type:'reasoning',summary:[],content:[{type:'reasoning_text',text:'provided'}]}]},'test').choices[0].message.reasoning,'provided')
})
test('Responses done-only and delta-plus-done reasoning are emitted once', async () => {
  const events = [
    {type:'response.reasoning_summary_text.delta',output_index:0,summary_index:0,delta:'one'},
    {type:'response.reasoning_summary_text.done',output_index:0,summary_index:0,text:'one'},
    {type:'response.reasoning_summary_text.done',output_index:0,summary_index:1,text:' two'},
    {type:'response.output_item.done',output_index:0,item:{type:'reasoning',summary:['one',' two']}},
    {type:'response.completed',response:{output:[{type:'reasoning',summary:['one',' two']}]}}
  ]
  const source = new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join('')));c.close()}})
  const stream = await new Response(transformResponsesSseToChat(source,'test')).text()
  const text = stream.split('\n').filter(line=>line.startsWith('data: {')).map(line=>JSON.parse(line.slice(6)).choices[0].delta.reasoning??'').join('')
  assert.equal(text,'one two')
})
