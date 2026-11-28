import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('legacy High Thinking storage migrates once and is not kept as a second source of truth', () => {
  const settings = read('src/storage/userSettings.ts')
  const types = read('src/types.ts')

  assert.match(settings, /hamster-high-thinking:/u)
  assert.match(settings, /localStorage\.removeItem/u)
  assert.match(settings, /migrateLegacyHighThinkingSettings/u)
  assert.doesNotMatch(settings, /writeHighThinkingLocalSettings/u)
  assert.doesNotMatch(types, /chatHighThinkingEnabled|rpHighThinkingEnabled/u)
})

test('retired Lounge follows the shared reasoning effort intent instead of legacy model guessing', () => {
  const app = read('src/App.tsx')
  const lounge = read('src/pages/LoungeRoomPage.tsx')

  assert.match(app, /reasoningEffort: activeSettings\.chatReasoningEffort/u)
  assert.match(lounge, /requestBody\.reasoning = \{ effort: aiConfig\.reasoningEffort \}/u)
  assert.doesNotMatch(lounge, /highThinkingEnabled|isGpt5Auto|requestBody\.thinking/u)
})
