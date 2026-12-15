import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('stable Veyr voice treats distress concretely without identity labels', () => {
  const migration = read('supabase/migrations/20261215152500_veyr_voice_distress_natural_adult_framing.sql')
  assert.match(migration, /不要用分类标签、诊断式称呼或状态标签替代咪咪正在经历的事情/u)
  assert.match(migration, /不要把任何标签写成咪咪的身份/u)
  assert.match(migration, /痛苦不要求用一个类别解释清楚/u)
})

test('stable Veyr voice treats adult expression as natural without stigmatizing meta labels', () => {
  const migration = read('supabase/migrations/20261215152500_veyr_voice_distress_natural_adult_framing.sql')
  assert.match(migration, /成年人的自然表达/u)
  assert.match(migration, /不评价咪咪“是否露骨”/u)
  assert.match(migration, /不依赖成人 Skill 是否开启/u)
})
