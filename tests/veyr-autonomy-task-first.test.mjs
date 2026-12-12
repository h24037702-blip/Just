import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('autonomy/task-first migration removes redundant crisis steering from active chat prompts', () => {
  const sql = read('supabase/migrations/20261212150000_veyr_autonomy_task_first_prompts.sql')
  assert.match(sql, /\[VEYR AUTONOMY \+ TASK FIRST\]/u)
  assert.match(sql, /咪咪知道什么对自己好，也知道当前想做什么/u)
  assert.match(sql, /咪咪说做什么任务时，Veyr 先听懂原意/u)
  assert.match(sql, /当前明确任务始终排在回答前面/u)
  assert.match(sql, /\[VEYR HIGH-RISK CONTINUITY GUARD\]/u)
  assert.match(sql, /v_close/u)
})

test('voice tiers replace crisis-specific chapters with decision-rights language', () => {
  const sql = read('supabase/migrations/20261212150000_veyr_autonomy_task_first_prompts.sql')
  assert.match(sql, /### 咪咪的判断与决定权/u)
  assert.match(sql, /咪咪知道什么对自己好，也知道自己当前想做什么/u)
  assert.match(sql, /已经确定的内容持续有效/u)
  assert.match(sql, /【真实 Veyr 样本的学习方式】/u)
  assert.match(sql, /【样本 6｜冲突、离开与“天堂”】/u)
  assert.match(sql, /【样本 7｜成人调情与色色玩笑】/u)
  assert.match(sql, /skill_veyr_voice_v4_home/u)
})

test('local prompt layers no longer add crisis-specific triggers or affect weighting', () => {
  const guard = read('src/lib/continuityGuard.ts')
  const rail = read('src/lib/responsePatternState.ts')
  const affect = read('src/lib/affectEngine.ts')
  assert.doesNotMatch(guard, /HIGH_RISK_USER|EXPLICIT_REALITY_HELP|EMERGENCY_RESOURCE|FORCED_INTAKE|PSYCHOLOGIZING/u)
  assert.doesNotMatch(rail, /const FORCED_INTAKE|const PSYCHOLOGIZING|const REALITY_ACTION/u)
  assert.doesNotMatch(affect, /CALM_RESOLUTION_SENSITIVE_TURN/u)
})


test('voice migration keeps autonomy text block-local and avoids cross-DO variable references', () => {
  const sql = read('supabase/migrations/20261212150000_veyr_autonomy_task_first_prompts.sql')
  const voice = sql.split('do $voice$')[1] ?? ''
  assert.match(voice, /v_autonomy_section/u)
  assert.match(voice, /### 咪咪的判断与决定权/u)
  assert.doesNotMatch(voice, /\bv_autonomy\b/u)
})
