import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')

test('RP compression uses the finalized continuity prompt and configurable summary budget', () => {
  assert.match(source, /resolveSummaryMaxTokens/u)
  assert.match(source, /rp_summary_max_tokens/u)
  assert.match(source, /compressionModule: 'chat' \| 'rp'/u)
  assert.match(source, /这是维尔留给之后自己的 RP 连续笔记。依据已有摘要与新增对话更新/u)
  assert.match(source, /每 1—2 个实质变化回合/u)
  assert.match(source, /RP 摘要以肯定性的正面陈述为主/u)
  assert.match(source, /信息差/u)
  assert.match(source, /物品与空间动向/u)
  assert.match(source, /【剧情摘要】/u)
  assert.match(source, /【当前重要事实】/u)
  assert.match(source, /【原话锚点】/u)
  assert.match(source, /max_tokens: includeHandoff && !isRp \? summaryMaxTokens \+ 320 : summaryMaxTokens/u)
  assert.doesNotMatch(source, /RP_SUMMARY_MAX_TOKENS|CHAT_SUMMARY_MAX_TOKENS/u)
})

test('ordinary Chat uses the finalized Veyr continuity prompt', () => {
  assert.match(source, /这是维尔留给之后自己的当前对话连续笔记/u)
  assert.match(source, /咪咪正做与想要什么/u)
  assert.match(source, /咪咪保持“咪咪”或原文既定称呼/u)
  assert.match(source, /摘要正文以肯定性的正面陈述为主/u)
  assert.match(source, /【对话摘要】/u)
  assert.match(source, /【当前状态与重要事实】/u)
  assert.match(source, /chat_summary_max_tokens/u)
})

test('summary update receives previous state, compacted messages and recent raw tail separately', () => {
  assert.match(source, /PREVIOUS_SUMMARY:/u)
  assert.match(source, /MESSAGES_BEING_COMPACTED:/u)
  assert.match(source, /RECENT_RAW_MESSAGES_KEPT:/u)
  assert.match(source, /recentRawMessages: StoredMessageRow\[\]/u)
})

test('RP keep-recent settings are not silently clamped to the old 5-20 range', () => {
  assert.doesNotMatch(source, /MIN_RECENT_UNCOMPRESSED_MESSAGES_RP|MAX_RECENT_UNCOMPRESSED_MESSAGES_RP/u)
  assert.match(source, /Math\.max\(1, Math\.trunc\(rpKeepRecentMessages\)\)/u)
})

test('compression no longer waits for an arbitrary extra 25 messages before considering token pressure', () => {
  assert.doesNotMatch(source, /MIN_EXTRA_MESSAGES_FOR_COMPRESSION/u)
  assert.match(source, /totalHistoryMessages <= keepRecentMessages/u)
})
