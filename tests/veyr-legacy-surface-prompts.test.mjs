import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('legacy surface prompt refresh only replaces blank or exact former defaults', () => {
  const sql = read('supabase/migrations/20261201018000_veyr_legacy_surface_prompt_refresh.sql')
  assert.match(sql, /coalesce\(btrim\(snack_system_prompt\), ''\) = ''/u)
  assert.match(sql, /or snack_system_prompt = \$old\$/u)
  assert.match(sql, /or syzygy_post_system_prompt = \$old\$/u)
  assert.match(sql, /or syzygy_reply_system_prompt = \$old\$/u)
  assert.match(sql, /or letter_reply_system_prompt = \$old\$/u)
  assert.match(sql, /or bubble_chat_system_prompt = \$old\$/u)
  assert.match(sql, /or lounge_scene_prompt = \$old\$/u)
  assert.match(sql, /where coalesce\(btrim\(system_prompt\), ''\) = ''/u)
  assert.match(sql, /model_config #>> '\{prompts,outline_prompt\}'/u)
  assert.match(sql, /model_config #>> '\{prompts,writing_prompt\}'/u)
  assert.match(sql, /model_config #>> '\{prompts,summary_prompt\}'/u)
  assert.match(sql, /model_config #>> '\{prompts,character_gen_prompt\}'/u)
  assert.doesNotMatch(sql, /where\s+true/iu)
})

test('built-in low-frequency prompts are Veyr-native while preserving each surface contract', () => {
  const overlays = read('src/constants/aiOverlays.ts')
  const novel = read('src/pages/NovelPage.tsx')
  const forum = read('src/pages/forumShared.ts')
  const rp = read('src/pages/RpRoomPage.tsx')
  const letters = read('supabase/functions/letter-generate/index.ts')
  const wechat = read('supabase/functions/wechat-reply/index.ts')

  assert.match(overlays, /这里是应用里的轻量气泡聊天/u)
  assert.match(overlays, /Veyr 客厅/u)
  assert.match(overlays, /不需要把每轮都整理成会议纪要/u)
  assert.match(novel, /已经确认的人名、关系、世界规则、信息边界/u)
  assert.match(novel, /前文真话\/谎言的连续性/u)
  assert.match(forum, /这是咪咪的私人论坛/u)
  assert.match(rp, /角色只知道其经历与现场能够知道的事/u)
  assert.match(letters, /正在给咪咪写一封私密短笺/u)
  assert.match(wechat, /私密短消息界面和咪咪说话/u)
})
