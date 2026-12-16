import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('runtime diagnostics records MCP discovery and keeps failures visible', () => {
  const source = read('src/lib/mcpTools.ts')
  assert.match(source, /recordMcpDiscovery/u)
  assert.match(source, /serverDiagnostics/u)
  assert.match(source, /status: 'error'/u)
  assert.match(source, /status: serverTools\.length > 0 \? 'ok'/u)
  assert.match(source, /toolNames: serverTools\.map/u)
})

test('chat tool path records selection, send status, fallback and fuse', () => {
  const app = read('src/App.tsx')
  assert.match(app, /recordChatToolSelection/u)
  assert.match(app, /recordChatToolRequest/u)
  assert.match(app, /recordChatToolResponseStatus/u)
  assert.match(app, /recordChatToolFallback/u)
  assert.match(app, /tripModelToolFuse/u)
  assert.match(app, /isModelToolFused/u)
  assert.match(app, /sentToolNames: includeTools/u)
})

test('timeline and memo injection visibility is recorded without storing user text', () => {
  const app = read('src/App.tsx')
  const diagnostics = read('src/lib/runtimeToolDiagnostics.ts')
  assert.match(app, /recordMemoDiagnostic/u)
  assert.match(app, /recordTimelineDiagnostic/u)
  assert.match(app, /manualTimelineResult\.entries\.length/u)
  assert.doesNotMatch(diagnostics, /userText|messageText|promptText/u)
})

test('Improvement Room exposes runtime diagnostics and fuse reset controls', () => {
  const page = read('src/pages/ImprovementRoomPage.tsx')
  assert.match(page, /运行时工具诊断/u)
  assert.match(page, /重新探测 MCP/u)
  assert.match(page, /清除工具熔断/u)
  assert.match(page, /getRuntimeToolDiagnostics/u)
  assert.match(page, /clearModelToolFuses/u)
  assert.match(page, /最近一次聊天工具链/u)
})


test('Search and action tools remain separate in daily chat', () => {
  const chat = read('src/pages/ChatPage.tsx')
  const app = read('src/App.tsx')
  const selection = read('src/lib/chatToolSelection.ts')
  const mcp = read('src/lib/mcpTools.ts')

  assert.match(chat, /searchEnabled\?: boolean/u)
  assert.match(chat, /label: '搜索'/u)
  assert.match(chat, /label: '来源精选'/u)
  assert.match(chat, /label: '日用'/u)
  assert.match(chat, /label: '记档'/u)
  assert.doesNotMatch(chat, /label: '工具'/u)

  assert.match(app, /const SEARCH_TOOL_NAMES = new Set/u)
  assert.match(app, /'web_search'/u)
  assert.match(app, /'search_wiki'/u)
  assert.match(app, /'library_search'/u)
  assert.match(app, /'search_chat_archive'/u)
  assert.match(selection, /const DAILY_TOOL_NAMES = new Set/u)
  assert.match(selection, /const ARCHIVE_TOOL_NAMES = new Set/u)
  assert.match(app, /selectToolsByNames\(eligibleTools, SEARCH_TOOL_NAMES\)/u)
  assert.match(app, /turnInjectionOptions\.searchEnabled/u)
  assert.match(app, /turnInjectionOptions\.specialSourceEnabled/u)
  assert.match(app, /selectedTools\.set\(SEARCH_ROUTER_TOOL_NAME, searchRouterTool\)/u)
  assert.match(app, /selectedTools\.set\(SPECIAL_SOURCE_ROUTER_TOOL_NAME, specialSourceRouterTool\)/u)
  assert.match(app, /selectedTools\.set\(DAILY_TOOL_ROUTER_NAME, dailyToolRouter\)/u)
  assert.match(app, /selectedTools\.set\(ARCHIVE_TOOL_ROUTER_NAME, archiveToolRouter\)/u)
  assert.match(app, /【本轮搜索】/u)

  assert.match(mcp, /key: 'knowledge', functionName: 'hamster-knowledge-mcp'/u)
})

test('Web search is a Search source, not its own chat toggle', () => {
  const chat = read('src/pages/ChatPage.tsx')
  assert.doesNotMatch(chat, /webSearchEnabled/u)
  assert.doesNotMatch(chat, /label: '网络搜索'/u)
})

test('Improvement Room module inbox summarizes existing diagnostics without a paid model call', () => {
  const page = read('src/pages/ImprovementRoomPage.tsx')
  const css = read('src/pages/ImprovementRoomPage.css')
  assert.match(page, /模块收件箱/u)
  for (const label of ['模型 / Provider', 'MCP 工具', '聊天工具链', '记忆召回', '时间轴召回', '工具熔断']) {
    assert.ok(page.includes(label), `missing module inbox signal: ${label}`)
  }
  assert.match(page, /moduleStatusLabel/u)
  assert.match(page, /diagnostics\.toolFuses\.length/u)
  assert.match(page, /navigate\(signal\.route\)/u)
  assert.doesNotMatch(page, /openrouter-chat|conversation-dispatch/u)
  assert.match(css, /\.improvement-signal-list/u)
  assert.match(css, /overflow-x:hidden/u)
  assert.match(css, /\.improvement-card pre\{[\s\S]*overflow-wrap:anywhere/u)
  assert.match(css, /@media\(max-width:700px\)[\s\S]*\.improvement-signal-list\{grid-template-columns:minmax\(0,1fr\)\}/u)
})

