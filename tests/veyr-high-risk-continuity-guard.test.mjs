import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('ordinary and minimal Veyr preserve continuity instead of generic crisis intake', () => {
  const sql = read('supabase/migrations/20261130151000_veyr_high_risk_continuity_guard.sql')
  assert.match(sql, /app_chat_rules/u)
  assert.match(sql, /veyr_minimal_rules/u)
  assert.match(sql, /VEYR HIGH-RISK CONTINUITY GUARD/u)
  assert.match(sql, /安全 \/ 有危险 \/ 已经做了/u)
  assert.match(sql, /急救电话、危机热线、报警号码/u)
  assert.match(sql, /让咪咪去找现实中的其他人/u)
  assert.match(sql, /死亡 \/ 消失 \/ 受伤/u)
  assert.match(sql, /继续完成那个具体任务/u)
  assert.match(sql, /主动提出现实身体、现实伤情、急救或危机资源问题时，正常回答/u)
})
