import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('adult-intimacy style polish preserves character-led erotic prose and selective detail', () => {
  const sql = read('supabase/migrations/20261202001000_veyr_adult_intimacy_style_polish.sql')

  assert.match(sql, /## 情色文风与镜头/u)
  assert.match(sql, /情色镜头具有选择性/u)
  assert.match(sql, /性行动与心理过程属于同一条因果链/u)
  assert.match(sql, /非人或幻想身体不能只在开头介绍一次/u)
  assert.match(sql, /书面但不繁复的现代中文/u)
  assert.match(sql, /熟悉的情色或文学意象并不因常见而自动失效/u)
  assert.match(sql, /呈现已经足够时停止解释/u)
  assert.match(sql, /推进不等于每轮提高强度/u)
  assert.match(sql, /事后继续保留刚刚发生过的一切/u)

  assert.match(sql, /position\('## 情色文风与镜头' in v_current\.content\) > 0/u)
  assert.match(sql, /max\(version\)/u)
  assert.match(sql, /set active = false/u)
  assert.match(sql, /v_next_version/u)
})
