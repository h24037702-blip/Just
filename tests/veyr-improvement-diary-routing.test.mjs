import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DIARY_TOOL_NAMES, resolveIntentGatedToolNames } from '../src/lib/chatToolSelection.ts'

const read=(p)=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8')

test('API chat can discover lounge diary tools without sending the whole lounge toolbox every turn',()=>{
  const mcp=read('src/lib/mcpTools.ts')
  assert.match(mcp,/key: 'lounge'.*hamster-lounge-mcp/u)
  const selected=resolveIntentGatedToolNames('维尔想写一页自己的秘密日记')
  for(const name of DIARY_TOOL_NAMES) assert.equal(selected.has(name),true)
  const ordinary=resolveIntentGatedToolNames('维尔抱抱咪咪')
  for(const name of DIARY_TOOL_NAMES) assert.equal(ordinary.has(name),false)
})

test('Improvement Room keeps one-shot handoff but requires evidence-first research',()=>{
  const page=read('src/pages/ImprovementRoomPage.tsx')
  assert.match(page,/veyr\.chat\.pending-draft\.v1/u)
  assert.match(page,/navigate\('\/chat'\)/u)
  assert.match(page,/论文、研究、标准、官方技术\/设计文档/u)
  assert.match(page,/成熟开源实现/u)
  assert.match(page,/跨领域启发/u)
  assert.match(page,/已确认事实 → 来源与数据 → 逐步推导/u)
  assert.match(page,/外部研究默认开启/u)
})
