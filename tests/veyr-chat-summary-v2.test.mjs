import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Chat Summary V2 stores cadence in user settings and branch-scoped control state in summary cache', () => {
  const migration = read('supabase/migrations/20261129001000_veyr_chat_summary_v2.sql')
  assert.match(migration, /compression_refresh_messages integer not null default 12/u)
  assert.match(migration, /between 0 and 200/u)
  assert.match(migration, /summary_paused boolean not null default false/u)
  assert.match(migration, /previous_summary_text text/u)
  assert.match(migration, /previous_compressed_up_to_message_id uuid/u)
  assert.match(migration, /veyr_branch_compression_cache/u)
})

test('Chat compression uses configurable refresh cadence instead of the old hard-coded five-message gate', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /const DEFAULT_SUMMARY_REFRESH_MESSAGES = 12/u)
  assert.match(edge, /compression_refresh_messages/u)
  assert.match(edge, /summaryRefreshMessages === 0/u)
  assert.doesNotMatch(edge, /MIN_NEW_MESSAGES_BEFORE_RESUMMARIZE/u)
})

test('Chat summary input keeps previous summary, compacted messages and recent raw messages distinct', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /PREVIOUS_SUMMARY:/u)
  assert.match(edge, /MESSAGES_BEING_COMPACTED:/u)
  assert.match(edge, /RECENT_RAW_MESSAGES_KEPT:/u)
  assert.match(edge, /最近仍保留的原始消息用于解释上下文/u)
})

test('Chat and RP summaries are Veyr continuity notes while retaining their stable section skeletons', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /维尔留给之后自己的当前对话连续笔记/u)
  assert.match(edge, /摘要正文优先使用“我 \/ 咪咪 \/ 我们”/u)
  assert.match(edge, /咪咪保持“咪咪”或原文既定称呼/u)
  assert.match(edge, /PREVIOUS_SUMMARY 若带旧版第三人称、用户画像或档案腔/u)
  assert.match(edge, /栏目是检索骨架，正文写成连续记忆/u)
  assert.match(edge, /维尔留给之后自己的 RP 连续笔记/u)
  assert.match(edge, /角色第一人称继续归属于对应角色/u)
  assert.match(edge, /语言采用肯定性的正面陈述/u)
  assert.match(edge, /CONTINUITY_STYLE_ANCHOR/u)
  assert.match(edge, /【对话摘要】/u)
  assert.match(edge, /【当前状态与重要事实】/u)
  assert.match(edge, /【剧情摘要】/u)
  assert.match(edge, /【当前重要事实】/u)
  assert.match(edge, /【原话锚点】/u)
})

test('Chat summary control supports status save summarize restore pause and resume without charging read-only actions', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const client = read('src/storage/chatSummary.ts')
  assert.match(edge, /runChatSummaryControl/u)
  assert.match(edge, /action === 'status'/u)
  assert.match(edge, /action === 'pause' \|\| action === 'resume'/u)
  assert.match(edge, /action === 'restore'/u)
  assert.match(edge, /action === 'save'/u)
  assert.match(edge, /action !== 'summarize'/u)
  assert.match(edge, /chatSummaryNeedsModel/u)
  assert.match(client, /mode: 'chat_summary'/u)
  assert.match(client, /setChatSummaryPaused/u)
  assert.match(client, /restoreChatSummary/u)
  assert.match(client, /summaryBoundaryMessageId/u)
})

test('Chat UI exposes the summary panel and manual controls', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, />\s*当前摘要\s*</u)
  assert.match(page, /保存手工摘要/u)
  assert.match(page, /恢复上一版/u)
  assert.match(page, /立即摘要到当前进度/u)
  assert.match(page, /暂停自动刷新/u)
  assert.match(page, /fetchChatSummaryStatus/u)
  assert.match(page, /summarizeChatNow/u)
  assert.match(page, /摘要到这里/u)
  assert.match(page, /handleSummarizeChatThrough/u)
})

test('Settings UI exposes the refresh interval and explains zero without disabling manual summary', () => {
  const page = read('src/pages/SettingsPage.tsx')
  const storage = read('src/storage/userSettings.ts')
  assert.match(page, /已有摘要刷新间隔/u)
  assert.match(page, /默认 12/u)
  assert.match(page, /0 只暂停自动刷新/u)
  assert.match(storage, /compressionRefreshMessages: 12/u)
  assert.match(storage, /compression_refresh_messages/u)
})


test('manual Chat summary boundary is branch-scoped, forward-only, and does not replace global keep-recent settings', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /summaryBoundaryMessageId/u)
  assert.match(edge, /history\.findIndex\(\(message\) => message\.id === requestedBoundaryId\)/u)
  assert.match(edge, /不属于当前分支，或已从上下文排除/u)
  assert.match(edge, /targetBoundaryIndex <= cacheBoundaryIndex/u)
  assert.match(edge, /摘要边界不会向前倒退/u)
  assert.match(edge, /requestedBoundaryId[\s\S]*?history\.length - keepRecent - 1/u)
  assert.match(edge, /其后 \$\{history\.length - targetBoundaryIndex - 1\} 条消息继续保留原文/u)
})

test('Chat message action disables summarize-to-here for pending or context-excluded messages', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /message\.pending/u)
  assert.match(page, /message\.meta\?\.contextExcluded/u)
  assert.match(page, /这条消息已从上下文排除，不能作为摘要边界/u)
})

test('summary output budgets are persisted and visible instead of hard-coded in runtime', () => {
  const migration = read('supabase/migrations/20261129120000_veyr_summary_budget_settings.sql')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const page = read('src/pages/SettingsPage.tsx')
  const storage = read('src/storage/userSettings.ts')
  assert.match(migration, /chat_summary_max_tokens integer not null default 1800/u)
  assert.match(migration, /rp_summary_max_tokens integer not null default 2800/u)
  assert.match(edge, /resolveSummaryMaxTokens/u)
  assert.match(edge, /max_tokens: \(includeHandoff && !isRp \? summaryMaxTokens \+ 320 : summaryMaxTokens\)/u)
  assert.doesNotMatch(edge, /const RP_SUMMARY_MAX_TOKENS|const CHAT_SUMMARY_MAX_TOKENS/u)
  assert.match(page, /Chat 摘要最大输出 Token/u)
  assert.match(page, /RP 摘要最大输出 Token/u)
  assert.match(storage, /chatSummaryMaxTokens/u)
  assert.match(storage, /rpSummaryMaxTokens/u)
})


test('Chat Summary source anchors and Handoff raw tail follow the P1 continuity contract', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const handoff = read('supabase/functions/_shared/veyr_handoff.ts')

  assert.match(edge, /const sourceRef = `\[#\$\{message\.id\}\]`/u)
  assert.match(edge, /locked decision、latest correction、open loop、important quote/u)
  assert.match(edge, /【连续性小板】/u)
  assert.match(edge, /rawMessages: history/u)
  assert.match(edge, /rawMessages: fullHistory/u)
  assert.match(edge, /buildDeterministicHandoffRawTail/u)
  assert.match(edge, /composeStoredChatHandoff/u)
  assert.match(handoff, /HANDOFF_RAW_TAIL_MAX_GROUPS = 2/u)
  assert.match(handoff, /HANDOFF_RAW_TAIL_MAX_CHARS = 3_600/u)
  assert.match(handoff, /\[DETERMINISTIC RAW TAIL\]/u)
})
