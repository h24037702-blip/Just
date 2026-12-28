import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { removeCoveredHistoryFromPrefix } from '../supabase/functions/_shared/chat_summary_protection.ts'
const edge = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')
test('covered ordinary messages cannot survive as accidental fixed prefix copies', () => {
  const old = {id:'first',role:'user',content:'old exact text'}
  const recent = {id:'recent',role:'user',content:'recent text'}
  const important = {id:'marked',role:'assistant',content:'keep',protection:{key:'k',active:true}}
  const prefix = [{role:'system',content:'prompt'},old,recent,important]
  assert.deepEqual(removeCoveredHistoryFromPrefix(prefix,[old,important,recent],1,{}), [prefix[0],recent,important])
  assert.deepEqual(removeCoveredHistoryFromPrefix(prefix,[old,important,recent],-1,{}),prefix)
  assert.match(edge,/removeCoveredHistoryFromPrefix\(args.systemMessages, fullHistory, boundary, snapshots\)/)
})
test('ZenMux uses explicit reasoning enable and retains requested effort; actual wire fields returned', () => {
  assert.match(edge,/payload.reasoning = \{ enabled: true, \.\.\.\(effort \? \{ effort \} : \{\}\) \}/)
  assert.match(edge,/actualReasoningSent = providerResult.reasoningSent/)
  assert.match(edge,/'x-veyr-reasoning-sent'/)
  assert.match(edge,/coveredMessageCount: boundaryId/)
})
