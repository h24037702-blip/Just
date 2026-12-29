import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  buildExternalMcpRouterCatalog,
  createExternalMcpRouterTool,
  parseExternalMcpRouterArguments,
  selectExternalMcpServerTools,
} from '../src/lib/externalMcpRouting.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('external MCP credentials stay in private schema behind owner RPCs', () => {
  const sql = read('supabase/migrations/20261129160000_veyr_external_mcp_registry.sql')
  assert.match(sql, /create table if not exists private\.veyr_external_mcp_credentials/u)
  assert.match(sql, /revoke all on table private\.veyr_external_mcp_credentials from public, anon, authenticated/u)
  assert.match(sql, /security definer/u)
  assert.match(sql, /where id = v_id and user_id = v_owner/u)
  assert.match(sql, /p_clear_credential/u)
  assert.doesNotMatch(sql, /grant select on table private\.veyr_external_mcp_credentials to authenticated/u)
})

test('proxy validates owner, public HTTPS endpoints, redirects, and credential headers', () => {
  const proxy = read('supabase/functions/veyr-external-mcp-proxy/index.ts')
  assert.match(proxy, /ownerId = getOwnerUserId\(\)/u)
  assert.match(proxy, /owner UUID secret invalid; recovered the unique Auth user/u)
  assert.match(proxy, /auth\.admin\.listUsers\(\{ page: 1, perPage: 2 \}\)/u)
  assert.match(proxy, /unhandled request failure/u)
  assert.match(proxy, /authorization, x-client-info, apikey, content-type/u)
  assert.match(proxy, /parseSafeProviderBaseUrl\(server\.endpoint_url\)/u)
  assert.match(proxy, /redirect: 'error'/u)
  assert.match(proxy, /ALLOWED_CREDENTIAL_HEADERS/u)
  assert.match(proxy, /AbortSignal\.timeout\(timeoutMs \?\? REQUEST_TIMEOUT_MS\)/u)
  assert.match(proxy, /TOOL_CALL_TIMEOUT_MS = 90_000/u)
  assert.match(proxy, /SESSION_REUSE_TTL_MS = 60_000/u)
  assert.match(proxy, /remoteSessionCache/u)
  assert.match(proxy, /acquireRemoteMcpSession/u)
  assert.match(proxy, /Promise\.all\(targets\.map/u)
  assert.match(proxy, /action !== 'call_slug'/u)
  assert.match(proxy, /registered\.filter\(server => server.slug !== 'veyr_gateway'\)/u)
  assert.match(proxy, /gateway: gateway \? \{ id: gateway.id, name: gateway.name \}/u)
  assert.match(proxy, /call_slug 仅用于 Veyr Source Gateway/u)
  assert.match(proxy, /status: 'error'/u)
  assert.match(proxy, /method: 'initialize'/u)
  assert.match(proxy, /MCP_LEGACY_PROTOCOL_VERSION = '2025-11-25'/u)
  assert.match(proxy, /Mcp-Session-Id/u)
  assert.match(proxy, /MCP-Protocol-Version/u)
  assert.match(proxy, /resolveRemoteTarget/u)
  assert.match(proxy, /BRIGHT_DATA_HOST/u)
  assert.match(proxy, /safeEndpointLabel/u)
  assert.match(proxy, /notifications\/initialized/u)
  assert.match(proxy, /veyr_external_mcp_credentials_for_edge/u)
  assert.doesNotMatch(proxy, /\.schema\('private'\)/u)
  assert.match(proxy, /method: 'DELETE'/u)
})

test('external tools are namespaced and opened only after the tiny server router', () => {
  const tools = [
    { type: 'function', function: { name: 'ext_notes__search', description: '[External MCP: Notes] Search', parameters: {} } },
    { type: 'function', function: { name: 'ext_notes__read', description: '[External MCP: Notes] Read', parameters: {} } },
    { type: 'function', function: { name: 'ext_music__find', description: '[External MCP: Music] Find', parameters: {} } },
    { type: 'function', function: { name: 'ext_veyr_gateway__gateway_search', description: '[External MCP: Veyr Source Gateway] Search', parameters: {} } },
  ]
  const router = createExternalMcpRouterTool()
  const catalog = buildExternalMcpRouterCatalog(tools)
  assert.equal(router.function.name, 'external_mcp_router')
  assert.equal(Object.hasOwn(router.function.parameters.properties.server_slug, 'enum'), false)
  assert.doesNotMatch(router.function.description ?? '', /notes|music|veyr_gateway/u)
  assert.match(catalog ?? '', /music \(Music\)/u)
  assert.match(catalog ?? '', /notes \(Notes\)/u)
  assert.doesNotMatch(catalog ?? '', /veyr_gateway/u)
  assert.deepEqual(parseExternalMcpRouterArguments('{"server_slug":"NOTES"}'), { serverSlug: 'notes', reason: '' })
  assert.deepEqual(
    selectExternalMcpServerTools(tools, 'notes').map((tool) => tool.function.name),
    ['ext_notes__search', 'ext_notes__read'],
  )
})

test('Chat keeps external schemas deferred and proxy routes real calls', () => {
  const app = read('src/App.tsx')
  const client = read('src/lib/mcpTools.ts')
  assert.match(app, /availableExternalMcpTools = eligibleTools\.filter/u)
  assert.match(app, /externalMcpRouterTool, \.\.\.dailyTools/u)
  assert.match(app, /call\.name === EXTERNAL_MCP_ROUTER_TOOL_NAME/u)
  assert.match(client, /kind: 'external'/u)
  assert.match(client, /server_id: route\.serverId/u)
  assert.match(client, /tool_name: route\.originalName/u)
  assert.match(client, /EXTERNAL_TOOL_TIMEOUT_MS = 100 \* 1000/u)
  assert.match(client, /action: 'call_slug'/u)
  assert.match(client, /server_slug: FREE_GATEWAY_SLUG/u)
  assert.match(client, /duplicate external tool name ignored/u)
})

test('Settings UI manages registry without reading stored credential values', () => {
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  const storage = read('src/storage/externalMcpServers.ts')
  const client = read('src/lib/mcpTools.ts')
  assert.match(panel, /测试连接/u)
  assert.match(panel, /GitHub MCP/u)
  assert.match(panel, /Scrapling MCP/u)
  assert.match(panel, /Bright Data MCP/u)
  assert.match(panel, /Veyr Source Gateway/u)
  assert.match(panel, /Fantasy Grounds MCP/u)
  assert.match(panel, /清除已保存凭据/u)
  assert.match(panel, /凭据不会从服务端回显/u)
  assert.match(storage, /veyr_external_mcp_upsert/u)
  assert.match(storage, /veyr_external_mcp_delete/u)
  assert.match(storage, /buildEdgeAuthHeaders/u)
  assert.match(storage, /externalMcpEndpoint/u)
  assert.match(storage, /application not found/iu)
  assert.match(storage, /Settings → Networking/u)
  assert.match(storage, /GATEWAY_TOKEN/u)
  assert.doesNotMatch(storage, /functions\.invoke\('veyr-external-mcp-proxy'/u)
  assert.match(client, /\/api\/external-mcp-proxy/u)
  assert.doesNotMatch(storage, /header_value.*select/u)
})


test('Cloudflare frontend worker keeps External MCP browser traffic same-origin', () => {
  const wrangler = read('wrangler.jsonc')
  const worker = read('cloudflare/frontend-worker.js')
  assert.match(wrangler, /"main": "cloudflare\/frontend-worker\.js"/u)
  assert.match(wrangler, /"binding": "ASSETS"/u)
  assert.match(wrangler, /"run_worker_first": \[\s*"\/api\/\*"\s*\]/u)
  assert.match(worker, /gcefvygjwbgsghleifnk\.supabase\.co\/functions\/v1\/veyr-external-mcp-proxy/u)
  assert.match(worker, /url\.pathname === '\/api\/external-mcp-proxy'/u)
  assert.match(worker, /env\.ASSETS\.fetch\(request\)/u)
})


test('External MCP credentials stay private while Edge reads them through a service-role-only RPC', () => {
  const migration = read('supabase/migrations/20261130011000_veyr_external_mcp_edge_credentials.sql')
  assert.match(migration, /security definer/u)
  assert.match(migration, /from private\.veyr_external_mcp_credentials/u)
  assert.match(migration, /revoke all on function public\.veyr_external_mcp_credentials_for_edge\(uuid, uuid\[\]\)\s+from public, anon, authenticated/u)
  assert.match(migration, /grant execute on function public\.veyr_external_mcp_credentials_for_edge\(uuid, uuid\[\]\)\s+to service_role/u)
  assert.doesNotMatch(migration, /grant .* private\.veyr_external_mcp_credentials .* authenticated/u)
})


test('changing an External MCP endpoint invalidates the old private credential unless replaced in the same upsert', () => {
  const migration = read('supabase/migrations/20261204094000_veyr_external_mcp_credential_endpoint_binding.sql')
  assert.match(migration, /v_old_endpoint/u)
  assert.match(migration, /v_endpoint_changed := v_old_endpoint is distinct from v_endpoint/u)
  assert.match(migration, /p_clear_credential or \(v_endpoint_changed and v_header_value is null\)/u)
  assert.match(migration, /delete from private\.veyr_external_mcp_credentials/u)
  assert.match(migration, /elsif v_header_value is not null/u)
})


test('external_mcp_router cannot finalize before one real external tool succeeds', () => {
  const app = read('src/App.tsx')
  const routing = read('src/lib/externalMcpRouting.ts')
  assert.match(app, /queueRoutedToolGroups\([\s\S]*?EXTERNAL_MCP_ROUTER_TOOL_NAME[\s\S]*?new Set\(serverTools\.map/u)
  assert.match(app, /pendingRoutedToolGroups = pendingRoutedToolGroups\.filter/u)
  assert.match(routing, /this user turn/u)
  assert.match(routing, /next internal tool round/u)
})


test('External MCP failure cooldown isolates one server and keeps manual retry available', () => {
  const proxy = read('supabase/functions/veyr-external-mcp-proxy/index.ts')
  const client = read('src/lib/mcpTools.ts')
  const diagnostics = read('src/lib/runtimeToolDiagnostics.ts')
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  const chat = read('src/pages/ChatPage.tsx')
  const chatCss = read('src/pages/ChatPage.css')

  assert.match(proxy, /REMOTE_CIRCUIT_FAILURE_THRESHOLD = 2/u)
  assert.match(proxy, /REMOTE_CIRCUIT_COOLDOWN_MS = 3 \* 60_000/u)
  assert.match(proxy, /REMOTE_CIRCUIT_SLOW_FAILURE_MS = 4_000/u)
  assert.match(proxy, /REQUEST_TIMEOUT_MS = 4_000/u)
  assert.match(proxy, /remoteCircuitByServer/u)
  assert.match(proxy, /activeRemoteCircuit/u)
  assert.match(proxy, /recordRemoteFailure/u)
  assert.match(proxy, /resetRemoteCircuit\(server\.id\)/u)
  assert.match(proxy, /bypassCircuit: action === 'probe'/u)
  assert.match(proxy, /status: 'offline_degraded'/u)
  assert.match(proxy, /retry_at: error\.retryAt/u)
  assert.match(proxy, /Promise\.all\(targets\.map/u)

  assert.match(client, /status: 'ok' \| 'error' \| 'offline_degraded'/u)
  assert.match(client, /server\.status === 'offline_degraded'/u)
  assert.match(client, /previousDiscovery\?\.servers \?\? \[\]/u)
  assert.match(client, /externalMcpCooldownHints/u)
  assert.match(client, /activeExternalMcpCooldownHints/u)
  assert.match(client, /clearExternalMcpCircuitHint/u)
  assert.match(client, /cooldowns\.length > 0/u)
  assert.match(client, /class ExternalMcpRequestError/u)
  assert.match(client, /externalMcpCooldownHints\.set\(route\.serverId/u)
  assert.match(proxy, /clientCooldownByServer/u)
  assert.match(proxy, /credentialServerIds/u)
  assert.match(proxy, /普通聊天本轮未重新连接/u)
  assert.match(diagnostics, /'offline_degraded'/u)

  const storage = read('src/storage/externalMcpServers.ts')
  assert.match(storage, /clearExternalMcpCircuitHint\(id\)/u)

  assert.match(panel, /测试连接 \/ 手动重试/u)
  assert.match(panel, /失败计数已清零/u)
  assert.match(panel, /3 分钟静默熔断/u)

  assert.match(chat, /getRuntimeToolDiagnostics/u)
  assert.match(chat, /server\.status === 'offline_degraded'/u)
  assert.match(chat, /injection-menu__item--degraded/u)
  assert.match(chat, /injection-menu__degraded-dot/u)
  assert.match(chatCss, /\.injection-menu__item--degraded/u)
  assert.match(chatCss, /\.injection-menu__degraded-dot/u)
})

test('GitHub preset points at the official Remote MCP and repository work can trigger external discovery', () => {
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  const app = read('src/App.tsx')
  assert.match(panel, /slug: 'github'[\s\S]*?https:\/\/api\.githubcopilot\.com\/mcp\//u)
  assert.match(panel, /fine-grained PAT/u)
  assert.match(app, /requestsExternalMcpTool[\s\S]*?GitHub/u)
  assert.match(app, /requestsExternalMcpTool[\s\S]*?改前端/u)
})
