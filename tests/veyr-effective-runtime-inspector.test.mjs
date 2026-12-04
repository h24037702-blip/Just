import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('runtime prompt endpoint exposes ordered prompt layers and skill versions without a model call', () => {
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  const client = read('src/storage/conversationDispatch.ts')
  assert.match(dispatch, /prompt_layers: runtimePrompt\.promptLayers/u)
  assert.match(dispatch, /skill_prompt_names: runtimePrompt\.skillPromptNames/u)
  assert.match(dispatch, /optional_skill_prompt_names: runtimePrompt\.optionalSkillPromptNames/u)
  assert.match(dispatch, /skill_catalog: runtimePrompt\.skillCatalog/u)
  assert.match(dispatch, /slot: 'core'/u)
  assert.match(dispatch, /slot: 'behavior'/u)
  assert.match(dispatch, /slot: 'constraints'/u)
  assert.match(dispatch, /slot: 'user_background'/u)
  assert.match(dispatch, /slot: 'skill'/u)
  assert.match(client, /promptLayers: ConversationRuntimePromptLayer\[\]/u)
})

test('Context Inspector exposes requested and provider-resolved reasoning effort', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const client = read('src/storage/contextInspector.ts')
  const app = read('src/App.tsx')
  assert.match(edge, /requestedReasoningEffort/u)
  assert.match(edge, /resolvedReasoningEffort/u)
  assert.match(edge, /Auto 不发送固定 effort/u)
  assert.match(client, /requestedEffort/u)
  assert.match(client, /resolvedEffort/u)
  assert.match(app, /reasoning: reasoningEnabled \? \{ effort: activeSettings\.chatReasoningEffort \} : false/u)
})

test('visible inspector lists prompt layers, skills and reasoning diagnostics', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, />Prompt 层</u)
  assert.match(page, /Skills：/u)
  assert.match(page, /必用 Skills：/u)
  assert.match(page, /可选 Skills：/u)
  assert.match(page, /思考：/u)
  assert.match(page, /Provider 默认/u)
})


test('Context Inspector previews the same next-turn tool gates as visible Chat controls', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /onInspectContext\(\{[\s\S]*?searchEnabled: searchToggle[\s\S]*?specialSourceEnabled: specialSourceToggle[\s\S]*?externalMcpEnabled: externalMcpToggle[\s\S]*?dailyToolsEnabled: dailyToolsToggle[\s\S]*?archiveToolsEnabled: archiveToolsToggle/u)
  assert.match(page, /attachmentIds: pendingAssets\.map/u)
  assert.match(page, /referenceAssetIds: referenceAssets\.map/u)
  assert.match(page, /draftText: draft/u)
  assert.match(page, /historyComplete: hasOlderMessages === false/u)
  assert.match(app, /getRuntimeToolDiagnostics\(\)\.mcpDiscovery/u)
  assert.match(app, /Inspector 不主动重新扫描全部 MCP/u)
  const inspectorStart = app.indexOf('const inspectSessionContext')
  const inspectorEnd = app.indexOf('const handleSessionSkillsChange', inspectorStart)
  const inspectorBlock = app.slice(inspectorStart, inspectorEnd)
  assert.doesNotMatch(inspectorBlock, /await listMcpTools\(/u)
  assert.match(app, /isModelToolFused\(effectiveModel\)/u)
  assert.match(app, /fetchImageGenerationSettings\(user\.id\)/u)
  assert.match(app, /requestsChatArchiveRecall\(inspectionOptions\?\.draftText \?\? ''\)/u)
  assert.match(app, /resolveIntentGatedToolNames\(\s*inspectionOptions\?\.draftText \?\? '',\s*\{[\s\S]*?recentMessages:/u)
  assert.match(app, /Boolean\(inspectionOptions\?\.externalMcpEnabled\)[\s\S]*?requestsExternalMcpTool\(previewDraftText\)/u)
  assert.match(app, /toolSelection\.finalToolNames = toolNames/u)
  assert.match(app, /toolNames = Array\.from\(selectedTools\.keys\(\)\)/u)
  assert.doesNotMatch(app, /toolNames: \[\],[\s\S]*?toolsNote: '当前 Inspector 不触发工具目录读取/u)
})
