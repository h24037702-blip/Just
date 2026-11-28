import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Veyr Base settings reuse ai_overlays and preserve unrelated overlay keys', () => {
  const storage = read('src/storage/veyrBaseInheritance.ts')
  assert.match(storage, /select\('ai_overlays'\)/u)
  assert.match(storage, /const merged: Json = \{ \.\.\.current, veyr_base: veyrBaseJson \}/u)
  assert.match(storage, /lounge: \{ enabled: true, depth: 4 \}/u)
  assert.match(storage, /bubble: \{ enabled: true, depth: 4 \}/u)
})

test('Prompt Library exposes real Lounge and Game Bubble Base inheritance controls', () => {
  const page = read('src/pages/PromptLibraryPage.tsx')
  assert.match(page, />Veyr Base 继承</u)
  assert.match(page, /Lounge/u)
  assert.match(page, /Game Bubble/u)
  assert.match(page, /In-chat depth/u)
  assert.match(page, /saveVeyrBaseInheritance/u)
})

test('Lounge inherits Base without copying the full Chat personality', () => {
  const lounge = read('src/pages/LoungeRoomPage.tsx')
  const app = read('src/App.tsx')
  assert.doesNotMatch(lounge, /aiConfig\.systemPrompt/u)
  assert.match(lounge, /surface: 'lounge'/u)
  assert.match(app, /veyrBase: veyrBaseInheritance\.lounge/u)
})

test('Game Bubble sends its Base inheritance intent', () => {
  const game = read('src/game/GameModeShell.tsx')
  assert.match(game, /surface: 'bubble'/u)
  assert.match(game, /bubbleChatConfig\.veyrBase\.depth/u)
})

test('runtime preserves depth and translates Claude mid-chat system safely', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const visionRuntime = edge.lastIndexOf('attachVisionAssetsToMessages(')
  const baseRuntime = edge.lastIndexOf('const veyrBaseResult = await applyVeyrBaseInjection(')
  assert.ok(visionRuntime >= 0 && baseRuntime > visionRuntime)
  assert.match(edge, /resolveSafeDepthInsertionIndex/u)
  assert.match(edge, /messages\[index\]\?\.role === 'tool'/u)
  assert.match(edge, /providerName !== 'openrouter'/u)
  assert.match(edge, /APPLICATION CONTEXT: VEYR BASE/u)
  assert.match(edge, /requestedDepth/u)
  assert.match(edge, /resolvedDepth/u)
})


test('Prompt Library runtime preview resolves Base depth without a paid model call', () => {
  const page = read('src/pages/PromptLibraryPage.tsx')
  const inspector = read('src/storage/contextInspector.ts')
  assert.match(page, /运行时预览/u)
  assert.match(page, /inspectChatContext\(\{/u)
  assert.match(page, /module: `runtime-preview-\$\{surface\}`/u)
  assert.match(page, /veyrBase: \{/u)
  assert.match(page, /preferredRole: 'system'/u)
  assert.match(page, /Provider：/u)
  assert.match(page, /Depth：/u)
  assert.match(page, /Role：/u)
  assert.match(inspector, /veyrBase\?: \{/u)
  assert.match(inspector, /mode: 'context_inspector'/u)
})
