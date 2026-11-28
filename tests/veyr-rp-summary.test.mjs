import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')

test('RP compression uses a dedicated continuity prompt and larger summary budget', () => {
  assert.match(source, /const RP_SUMMARY_MAX_TOKENS = 2800/u)
  assert.match(source, /compressionModule: 'chat' \| 'rp'/u)
  assert.match(source, /维护本段 RP 的连续摘要/u)
  assert.match(source, /每 1—2 个包含实质行动/u)
  assert.match(source, /已知与隐藏信息边界/u)
  assert.match(source, /检定\/骰点及其结果/u)
  assert.match(source, /【事件脉络】【当前有效事实】【原话锚点】【检索线索】/u)
  assert.match(source, /max_tokens: isRp \? RP_SUMMARY_MAX_TOKENS : 550/u)
})

test('ordinary Chat keeps the existing compact summary policy', () => {
  assert.match(source, /摘要长度控制在 800 字以内/u)
  assert.match(source, /用户偏好、已做决定、承诺事项、未决问题/u)
  assert.match(source, /max_tokens: isRp \? RP_SUMMARY_MAX_TOKENS : 550/u)
})

test('RP summary update receives the current compression module explicitly', () => {
  assert.match(source, /summarizeCompressedWindow\(\s*summarizerProvider,\s*summarizerModel,\s*compressionModule,/su)
  assert.match(source, /已有摘要（作为可修订的连续状态/u)
  assert.match(source, /不要为了填模板制造信息/u)
})
