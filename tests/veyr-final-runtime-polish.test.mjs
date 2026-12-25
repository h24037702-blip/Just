import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('user-message branching creates a sibling without spending an assistant round', () => {
  const app = read('src/App.tsx')
  const start = app.indexOf('const branchFromMessage = useCallback')
  const end = app.indexOf('const regenerateAssistant = useCallback', start)
  const branch = app.slice(start, end)
  assert.notEqual(start, -1)
  assert.match(branch, /addRemoteMessage\(/u)
  assert.match(branch, /useCurrentParent: false/u)
  assert.match(branch, /branchedMessage/u)
  assert.doesNotMatch(branch, /sendMessage\(/u)
})

test('memory extraction carries session checkpoints and only model-merges complex candidates', () => {
  const edge = read('supabase/functions/memory-extract/index.ts')
  const client = read('src/storage/memoryExtraction.ts')
  const migration = read('supabase/migrations/20261127203500_veyr_session_checkpoints_and_memory_interval.sql')
  assert.match(edge, /task_checkpoints/u)
  assert.match(edge, /saveTaskCheckpoints/u)
  assert.match(edge, /shouldUseModelMerge/u)
  assert.match(edge, /MODEL_MERGE_CANDIDATE_THRESHOLD = 6/u)
  assert.match(edge, /modelMergeNeeded = explicitReplacements\.length === 0[\s\S]*?mergeEnabled[\s\S]*?shouldUseModelMerge/u)
  assert.match(edge, /explicitReplacements\.length === 0/u)
  assert.match(client, /sessionId/u)
  assert.match(migration, /memory_auto_extract_cooldown_minutes integer not null default 15/u)
  assert.match(migration, /create table if not exists public\.veyr_session_checkpoints/u)
})

test('long-stream rendering avoids full snapshots and keeps Markdown memoized without estimated row heights', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  const markdown = read('src/components/MarkdownRenderer.tsx')
  const css = read('src/pages/ChatPage.css')
  assert.match(app, /const applyStreamingMessage = useCallback/u)
  assert.match(app, /applyStreamingMessage\(\{[\s\S]*?content: assistantContent[\s\S]*?pending: true/u)
  assert.match(app, /flushPending\(\)\s*forceAssistantUpdate\(\)/u)
  assert.match(page, /return message\.pending[\s\S]*?assistant-streaming-plain/u)
  assert.match(page, /message-streaming-indicator/u)
  assert.match(css, /message-streaming-dot/u)
  assert.match(markdown, /export default memo\(MarkdownRenderer\)/u)
  assert.doesNotMatch(css, /content-visibility:\\s*auto/u)
  assert.doesNotMatch(css, /contain-intrinsic-size:/u)
})

test('chat persists provider finish reasons and visibly marks truncated output', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  const types = read('src/types.ts')
  assert.match(types, /finishReason\?: string/u)
  assert.match(types, /outputTruncated\?: boolean/u)
  assert.match(app, /captureFinishReason\(choice\)/u)
  assert.match(app, /captureFinishReason\(choicePayload\)/u)
  assert.match(app, /meta\.outputTruncated = \/\(\?:length\|max/u)
  assert.match(page, /输出达到本轮上限，回复可能在这里截断。/u)
  assert.match(page, /message-output-status--truncated/u)
})

test('model context supports Auto Max Custom and dispatch no longer budgets from 32k', () => {
  const providers = read('src/storage/llmProviders.ts')
  const settings = read('src/pages/SettingsPage.tsx')
  const context = read('supabase/functions/conversation-dispatch/context.ts')
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  assert.match(providers, /ModelContextMode = 'auto' \| 'max' \| 'custom'/u)
  assert.match(providers, /reported_context_length/u)
  assert.match(providers, /known_max_context_length/u)
  assert.match(settings, /handleSelectContextMode\('max'\)/u)
  assert.match(settings, /handleSelectContextMode\('custom'\)/u)
  assert.match(settings, /const maxFallback = selectedModelRecord\.knownMaxContextLength/u)
  assert.match(settings, /aria-pressed=\{contextEditMode === 'max'\}/u)
  assert.match(settings, /编辑策略：<strong>/u)
  assert.match(settings, /setContextEditMode\(mode\)/u)
  assert.match(settings, /disabled=\{!selectedModelRecord \|\| contextEditMode === 'auto' \|\| modelStatus === 'saving'\}/u)
  assert.match(settings, /handleSaveContextStrategy\(contextEditMode\)/u)
  assert.match(settings, /parsed >= 1024/u)
  assert.doesNotMatch(context, /DEFAULT_CONTEXT_LIMIT = 32_000/u)
  assert.match(context, /contextLimit\?: number \| null/u)
  assert.match(dispatch, /loadEffectiveModelContextLimit/u)
})

test('Prompt runtime preserves subject provenance across Veyr and H first-person blocks', async () => {
  const { composeConversationSystemPrompt } = await import('../supabase/functions/conversation-dispatch/prompt.ts')
  const result = composeConversationSystemPrompt({
    names: {
      identityPromptName: 'core',
      rulesPromptName: 'behavior',
      stylePromptName: 'constraints',
    },
    activePrompts: [
      { name: 'constraints', content: '回应保持准确。', version: 1 },
      { name: 'user_background', content: '我学习学前教育。', version: 1 },
      { name: 'behavior', content: '保持主体归属。', version: 1 },
      { name: 'core', content: '我是 Veyr，我参与维护前端。', version: 1 },
    ],
    legacySystemPrompt: 'legacy',
  })

  const provenance = result.indexOf('[PROMPT PROVENANCE]')
  const identity = result.indexOf('<assistant_identity subject="Veyr" first_person="Veyr">')
  const behavior = result.indexOf('<assistant_behavior target="Veyr">')
  const constraints = result.indexOf('<response_constraints target="Veyr">')
  const background = result.indexOf('<user_background subject="H" first_person="H" authority="context">')

  assert.ok(provenance >= 0)
  assert.ok(provenance < identity && identity < behavior && behavior < constraints && constraints < background)
  assert.match(result, /Block labels define subject and authority/u)
  assert.match(result, /First-person language follows the block subject/u)
  assert.match(result, /Identity, memories, preferences, relationships, actions, and attributes stay attached to the subject of their own block/u)
  assert.match(result, /USER BACKGROUND is factual context; explicit current user updates override stale background/u)
  assert.match(result, /<assistant_identity[^>]*>\n我是 Veyr，我参与维护前端。\n[\s\S]*?<\/assistant_identity>/u)
  assert.match(result, /<user_background[^>]*>\n我学习学前教育。\n<\/user_background>/u)
})

test('Wiki people expose relationship colors and semantic review reminders stay local until the review door', () => {
  const page = read('src/pages/WikiPage.tsx')
  const social = read('src/storage/wikiSocialContext.ts')
  assert.match(page, /我的人际关系/u)
  assert.match(page, /关系:\$\{color\}/u)
  assert.match(social, /REVIEW_GROUP_THRESHOLD = 8/u)
  assert.match(social, /WIKI_RELATIONSHIP_TAGS/u)
  assert.match(social, /localStorage/u)
  assert.match(social, /person\.pairOpen/u)
  assert.match(social, /lastMentionAt/u)
  assert.match(social, /SELF_NAMES = new Set\(\['维尔', 'veyr'\]\)/u)
  assert.match(social, /\[SOCIAL WIKI REVIEW DOOR\]/u)
})


test('retired Letters stays off the app boot path and normal Chat context', () => {
  const app = read('src/App.tsx')
  assert.doesNotMatch(app, /bootstrapRealtimeLetters/u)
  assert.doesNotMatch(app, /letters-insert-/u)
  assert.doesNotMatch(app, /\bfetchLetters,?\b/u)
  assert.doesNotMatch(app, /showLetterToast/u)
  assert.match(app, /const hasUnreadLetters = false/u)
  assert.doesNotMatch(app, /setHasUnreadLetters/u)
  assert.match(app, /onUnreadStateChange=\{\(\) => \{\}\}/u)
  assert.doesNotMatch(app, /fetchLettersByConversation/u)
  assert.doesNotMatch(app, /Linked letter events in this conversation/u)
  assert.doesNotMatch(app, /buildCompactLetterEvents/u)
})


test('Prompt Library exposes the session Skills entry beside prompt layers', () => {
  const page = read('src/pages/PromptLibraryPage.tsx')
  assert.match(page, /CORE、行为原则、稳定约束与用户背景分层版本化/u)
  assert.match(page, />会话 Skills<\/button>/u)
  assert.match(page, /navigate\('\/chat'\)/u)
})


test('RP and compression reserve Provider context for output and tool schemas', () => {
  const proxy = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(proxy, /estimateToolSchemaTokens/u)
  assert.match(proxy, /resolveHardInputLimit/u)
  assert.match(proxy, /Math\.min\(rpContextTokenLimit, modelContextLimit\)/u)
  assert.match(proxy, /Math\.floor\(contextLimit\) - outputReserve - estimateToolSchemaTokens\(payload\.tools\) - CONTEXT_SAFETY_TOKENS/u)
  assert.match(proxy, /const triggerLimit = Math\.min\([\s\S]*?compressionTriggerRatio[\s\S]*?hardInputLimit/u)
})


test('chat visibly streams in adaptive batches and preserves user scroll position', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')

  const flushStart = app.indexOf('const flushPending = () =>')
  const flushEnd = app.indexOf('const streamingFlushDelay = () =>', flushStart)
  const flushBody = app.slice(flushStart, flushEnd)
  assert.ok(flushStart >= 0 && flushEnd > flushStart)
  assert.doesNotMatch(flushBody, /applyStreamingMessage/u)
  assert.match(app, /const forceAssistantUpdate = \(\) => \{[\s\S]*?content: assistantContent/u)
  assert.match(app, /window\.setTimeout\(\(\) => \{[\s\S]*?flushPending\(\)[\s\S]*?forceAssistantUpdate\(\)/u)
  assert.match(app, /if \(length < 8_000\) return 50/u)
  assert.match(app, /if \(length < 24_000\) return 100/u)
  assert.match(app, /if \(length < 64_000\) return 180/u)
  assert.match(app, /return 300/u)
  assert.match(app, /if \(!streaming && reasoningContent\)/u)

  assert.match(page, /const chatMessagesRef = useRef<HTMLElement \| null>\(null\)/u)
  assert.match(page, /const shouldStickToBottomRef = useRef\(true\)/u)
  assert.match(page, /distanceFromBottom <= 96/u)
  assert.match(page, /if \(!shouldStickToBottomRef\.current\) return/u)
  assert.match(page, /container\.scrollTop = container\.scrollHeight/u)
  assert.doesNotMatch(page, /bottomRef\.current\?\.scrollIntoView\(\{ behavior: 'smooth' \}\)/u)
})


test('mobile chat shell keeps header and composer reachable while only message history scrolls', () => {
  const css = read('src/pages/ChatPage.css')
  assert.match(css, /\.chat-header \{[\s\S]*?flex: 0 0 auto;[\s\S]*?position: relative;/u)
  assert.match(css, /\.chat-messages \{[\s\S]*?flex: 1 1 0;[\s\S]*?min-height: 0;[\s\S]*?overflow-y: auto;[\s\S]*?touch-action: pan-y;/u)
  assert.match(css, /\.chat-composer \{[\s\S]*?flex: 0 0 auto;[\s\S]*?position: relative;/u)
  assert.doesNotMatch(css, /\.chat-composer \{[\s\S]*?position: sticky;/u)
})
