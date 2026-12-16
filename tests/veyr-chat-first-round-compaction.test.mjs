import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')

test('ordinary Chat first round does not resend persisted branch history to openrouter-chat', () => {
  assert.match(app, /const runtimePinnedMessageRefs = new Set/u)
  assert.match(app, /const canRebuildFirstRoundHistory = Boolean\(savedUserMessageId\)/u)
  assert.match(
    app,
    /const firstRoundMessages = canRebuildFirstRoundHistory[\s\S]*?runtimePinnedMessageRefs\.has\(message\)[\s\S]*?index === latestUserMessageIndex/u,
  )
  assert.doesNotMatch(
    app,
    /const firstRoundMessages = canRebuildFirstRoundHistory[\s\S]*?message\.role === 'system'[\s\S]*?index === latestUserMessageIndex/u,
  )
  assert.match(app, /messages: firstRoundMessages/u)
  assert.match(app, /turnContextMessages,/u)
})

test('tool follow-up rounds retain full local history and restore the full-prefix count', () => {
  assert.match(app, /const loopMessages: Array<Record<string, unknown>> = \[\.\.\.messagesPayload\]/u)
  assert.match(app, /const roundMessages = toolRounds === 0 \? firstRoundMessages : loopMessages/u)
  assert.match(
    app,
    /if \(toolRounds > 0\)[\s\S]*?delete roundBody\.conversationId[\s\S]*?roundBody\.pinnedPrefixMessageCount = fullLoopPinnedPrefixMessageCount/u,
  )
})

test('toolless fallback stays turn-local and does not extend the stable pinned prefix', () => {
  assert.match(app, /fallbackBody\.turnContextMessages = \[[\s\S]*requiredSkillFallbackMessage/u)
  assert.doesNotMatch(app, /fallbackBody\.messages = \[requiredSkillFallbackMessage/u)
  assert.doesNotMatch(app, /fallbackBody\.pinnedPrefixMessageCount = firstRoundPinnedPrefixMessageCount \+ 1/u)
})
