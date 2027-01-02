import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeOrReasoningDetails,readOrUsageDetails} from '../src/lib/orReasoningReplay.ts'
test('provider continuation fragments remain separate from normal answer',()=>{
 const details=[]
 mergeOrReasoningDetails(details,[{index:0,type:'reasoning.encrypted',data:'a'}])
 mergeOrReasoningDetails(details,[{index:0,data:'b',signature:'sig'}])
 assert.deepEqual(details,[{index:0,type:'reasoning.encrypted',data:'ab',signature:'sig'}])
 assert.equal(readOrUsageDetails({completion_tokens_details:{reasoning_tokens:0}}).reasoningTokens,0)
 assert.equal(readOrUsageDetails(null).reasoningTokens,null)
})
