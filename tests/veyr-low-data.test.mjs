import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('mobile-data mode is visible and bounds ordinary chat initial sync', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const panel = read('src/components/DataUsageSettingsPanel.tsx')
  const updatePanel = read('src/components/AppUpdateSettingsPanel.tsx')
  const dataSaver = read('src/lib/dataSaver.ts')
  const worker = read('public/sw.js')
  const app = read('src/App.tsx')
  assert.match(settings, /DataUsageSettingsPanel/u)
  assert.match(settings, /AppUpdateSettingsPanel/u)
  assert.match(panel, /低流量模式/u)
  assert.doesNotMatch(panel, /立即检查 Veyr 更新/u)
  assert.match(updatePanel, /应用更新/u)
  assert.match(updatePanel, /立即检查 Veyr 更新/u)
  assert.match(updatePanel, /requestAppUpdateCheck/u)
  assert.match(dataSaver, /registration\.update\(\)/u)
  assert.match(dataSaver, /clearFrontendCaches/u)
  assert.match(dataSaver, /veyrFreshShell/u)
  assert.match(worker, /caches\.delete\(APP_SHELL_CACHE\)/u)
  assert.match(worker, /caches\.delete\(RUNTIME_CACHE\)/u)
  assert.match(worker, /VEYR_DATA_SAVER_MODE/u)
  assert.match(worker, /lowDataMode && cached/u)
  assert.match(app, /fetchRemoteBranchSegment\(sessionId, session\.currentMessageId, 50\)/u)
  assert.match(app, /fetchRemoteMessagesPage\(user\.id, sessionId, \{ limit: 50 \}\)/u)
})

test('Chat draft persistence is debounced so long mobile input does not synchronously write every keystroke', () => {
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(chat, /draftPersistTimerRef/u)
  assert.match(chat, /window\.setTimeout\(\(\) => \{[\s\S]*localStorage\.setItem\(key, current\)[\s\S]*\}, 350\)/u)
  assert.doesNotMatch(chat, /if \(draft\.trim\(\)\) localStorage\.setItem\(key, draft\)/u)
})

test('External MCP diagnostics explain dead Railway domains and non-JSON responses', () => {
  const proxy = read('supabase/functions/veyr-external-mcp-proxy/index.ts')
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  assert.match(proxy, /Application not found/u)
  assert.match(proxy, /当前没有绑定可用的 Railway Application/u)
  assert.match(proxy, /远程 MCP 返回非 JSON 响应/u)
  assert.match(panel, /Veyr Source Gateway/u)
  assert.match(panel, /veyr_gateway/u)
})
