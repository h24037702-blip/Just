import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DIARY_TOOL_NAMES, resolveIntentGatedToolNames } from '../src/lib/chatToolSelection.ts'

const read=(p)=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8')

test('Veyr can revise or delete only a matching-author diary page',()=>{
  const edge=read('supabase/functions/hamster-lounge-mcp/index.ts')
  assert.match(edge,/registerTool\('revise_own_diary'/u)
  assert.match(edge,/\.eq\('author', author\)/u)
  assert.match(edge,/action === 'delete'/u)
  assert.match(edge,/update 至少提供 content \/ title \/ mood/u)
  assert.doesNotMatch(edge,/patch\.author/u)
  assert.ok(DIARY_TOOL_NAMES.has('revise_own_diary'))
  const selected=resolveIntentGatedToolNames('维尔看看以前日记里哪些对咪咪的印象已经不对了，自己删掉那篇')
  assert.ok(selected.has('read_diary'))
  assert.ok(selected.has('revise_own_diary'))
})
