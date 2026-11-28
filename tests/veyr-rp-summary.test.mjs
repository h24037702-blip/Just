import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')

test('RP compression uses the finalized continuity prompt and larger summary budget', () => {
  assert.match(source, /const RP_SUMMARY_MAX_TOKENS = 2800/u)
  assert.match(source, /compressionModule: 'chat' \| 'rp'/u)
  assert.match(source, /维护本段 RP 的连续摘要。依据已有摘要与新增对话更新/u)
  assert.match(source, /每 1—2 个实质变化回合/u)
  assert.match(source, /信息差/u)
  assert.match(source, /物品与空间动向/u)
  assert.match(source, /【剧情摘要】/u)
  assert.match(source, /【当前重要事实】/u)
  assert.match(source, /【原话锚点】/u)
  assert.match(source, /max_tokens: isRp \? RP_SUMMARY_MAX_TOKENS : CHAT_SUMMARY_MAX_TOKENS/u)
})

test('ordinary Chat uses the finalized Veyr continuity prompt', () => {
  assert.match(source, /为 Veyr 维护当前对话的连续摘要/u)
  assert.match(source, /咪咪正做与想要什么/u)
  assert.match(source, /保持 Veyr 与咪咪既有的称呼、关系与说话语境/u)
  assert.match(source, /【对话摘要】/u)
  assert.match(source, /【当前状态与重要事实】/u)
  assert.match(source, /const CHAT_SUMMARY_MAX_TOKENS = 1800/u)
})

test('summary update receives previous state, compacted messages and recent raw tail separately', () => {
  assert.match(source, /PREVIOUS_SUMMARY:/u)
  assert.match(source, /MESSAGES_BEING_COMPACTED:/u)
  assert.match(source, /RECENT_RAW_MESSAGES_KEPT:/u)
  assert.match(source, /recentRawMessages: StoredMessageRow\[\]/u)
})
