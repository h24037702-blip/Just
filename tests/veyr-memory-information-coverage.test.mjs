import assert from 'node:assert/strict'
import test from 'node:test'

import {
  informationCoverageScore,
  pickInformationRepresentative,
} from '../supabase/functions/memory-extract/representative.ts'

test('similar memories keep provenance, causality, qualifications and attribution', () => {
  const short = '咪咪喜欢长回复。'
  const rich = '咪咪多次说明自己阅读长文很快；因为短回复会丢失推理与上下文，维尔之后应默认给高密度长回复，除非咪咪明确要求简短。'
  assert.ok(informationCoverageScore(rich) > informationCoverageScore(short))
  assert.equal(pickInformationRepresentative([short, rich]), rich)
})
test('a corrected fact wins over a terse stale wording', () => {
  const stale = 'Veyr工程使用固定工具轮数。'
  const corrected = '我前面判断错了；后来确认 Veyr 工程应按任务复杂度与上下文成本分配工具轮数，简单任务通常只需一到两轮。'
  assert.equal(pickInformationRepresentative([stale, corrected]), corrected)
})

test('information coverage does not blindly select the longest filler', () => {
  const precise = 'K确认这项判断属于K，不应改写成咪咪的偏好。'
  const filler = `这是一段很长的重复文字，${'内容重复，'.repeat(30)}`
  assert.equal(pickInformationRepresentative([filler, precise]), precise)
})
