import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const repairUrl = new URL(
  '../supabase/migrations/20261128034000_veyr_app_chat_prompt_repair.sql',
  import.meta.url,
)
const releaseUrl = new URL('../scripts/veyr-remote-release.sh', import.meta.url)

test('app_chat repair uses canonical provider/model state without reviving legacy surfaces', async () => {
  const sql = await readFile(repairUrl, 'utf8')

  assert.match(sql, /from public\.llm_providers/iu)
  assert.match(sql, /join public\.enabled_models/iu)
  assert.match(sql, /lp\.active = true/iu)
  assert.match(sql, /order by em\.is_default desc/iu)
  assert.match(sql, /'app_chat'/u)

  for (const requiredPrompt of [
    'syzygy_base',
    'app_chat_reply_style',
    'app_chat_rules',
  ]) {
    assert.match(sql, new RegExp(`'${requiredPrompt}'`, 'u'))
  }

  assert.doesNotMatch(sql, /'app_companion'/u)
  assert.doesNotMatch(sql, /'codex_cli'/u)
  assert.doesNotMatch(sql, /'claude_cli'/u)
  assert.doesNotMatch(sql, /'sofa_daily'/u)
  assert.doesNotMatch(sql, /'sofa_work'/u)
  assert.doesNotMatch(sql, /channel_name\s*=\s*'wechat'/iu)
})

test('app_chat repair fails closed when required active runtime rows are absent', async () => {
  const sql = await readFile(repairUrl, 'utf8')

  assert.match(sql, /Expected exactly one app_chat channel/iu)
  assert.match(sql, /Expected exactly one active app_chat generation port/iu)
  assert.match(sql, /Expected exactly one active app_chat conversation profile/iu)
  assert.match(sql, /Expected all three active ordinary Chat Prompt layers/iu)
  assert.match(sql, /unexpected routing contract/iu)
})

test('remote release allowlist includes the app_chat repair migration', async () => {
  const script = await readFile(releaseUrl, 'utf8')
  assert.match(script, /20261128034000_veyr_app_chat_prompt_repair\.sql/u)
})
