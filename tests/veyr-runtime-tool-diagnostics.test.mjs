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
