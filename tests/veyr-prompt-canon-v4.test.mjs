import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Prompt Canon V4 republishes every built-in Veyr surface without touching custom names', () => {
  const sql = read('supabase/migrations/20261202002000_veyr_prompt_canon_v4.sql')
  for (const name of [
    'syzygy_base',
    'app_chat_reply_style',
    'app_chat_rules',
    'app_companion_reply_style',
    'checkin_day',
    'checkin_night',
    'codex_cli_reply_style',
    'claude_cli_reply_style',
    'cli_reply_style',
    'sofa_daily_rules',
    'sofa_work_rules',
    'wechat_reply_style',
  ]) {
    assert.match(sql, new RegExp(`'${name}'`, 'u'))
  }
  assert.match(sql, /\[VEYR CANON V4\]/u)
  assert.match(sql, /当前实际暴露的工具、连接器、动作与权限列表是能力边界的唯一依据/u)
  assert.match(sql, /旧 Prompt 中的 \[TIMELINE\]、\[TWEET\]/u)
  assert.match(sql, /update public\.prompt_templates[\s\S]*set active = false/u)
  assert.match(sql, /max\(version\)/u)
  assert.doesNotMatch(sql, /name like 'skill_%'/u)
})

test('legacy user-setting prompts migrate only through explicit legacy markers', () => {
  const sql = read('supabase/migrations/20261202002000_veyr_prompt_canon_v4.sql')
  assert.match(sql, /bubble_chat_system_prompt ~\* '\(Syzygy\|仓鼠小窝\|仓鼠伙伴\|仓鼠\|串串\)'/u)
  assert.match(sql, /system_prompt ~\* '\(Syzygy\|仓鼠伙伴\|仓鼠小窝\|仓鼠窝\|串串\)'/u)
  assert.match(sql, /snack_system_prompt ~\*/u)
  assert.match(sql, /syzygy_post_system_prompt ~\*/u)
  assert.match(sql, /syzygy_reply_system_prompt ~\*/u)
  assert.match(sql, /letter_reply_system_prompt ~\*/u)
  assert.match(sql, /lounge_scene_prompt ~\*/u)
})

test('prompt presentation does not reintroduce wrong gender or generic health reminder examples', () => {
  const source = read('src/lib/promptPresentation.ts')
  assert.doesNotMatch(source, /问她在做什么|想到她今天|屏幕时间|眼睛还好吗/u)
  assert.match(source, /问咪咪此刻在做什么/u)
  assert.match(source, /当前陪伴窗口/u)
})
