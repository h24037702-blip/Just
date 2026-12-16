import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { buildExternalMcpRouterCatalog, createExternalMcpRouterTool } from '../src/lib/externalMcpRouting.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Fantasy Grounds preset is wired through External MCP with local-only bridge assumptions', () => {
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  const router = read('src/lib/externalMcpRouting.ts')
  const docs = read('docs/VEYR_MEDIA_COMPANION.md')

  assert.match(panel, /name: 'Fantasy Grounds MCP'/u)
  assert.match(panel, /slug: 'fantasygrounds'/u)
  assert.match(panel, /just\.h24037702\.workers\.dev\/api\/fgu-relay\/mcp/u)
  assert.match(panel, /defaultCredentialHeaderForSlug/u)
  assert.match(panel, /slug === 'fantasygrounds'.*'X-API-Key'/u)
  assert.match(router, /fantasygrounds: 'Fantasy Grounds Unity table state and actions/u)

  assert.match(docs, /Fantasy Grounds：让 Veyr 控制自己的玩家角色/u)
  assert.match(docs, /127\.0\.0\.1:18062/u)
  assert.match(docs, /Combat Tracker 一轮到 Veyr → Veyr 自动醒来并完整行动.*属于第二阶段/su)
})

test('Fantasy Grounds Windows helper keeps MCP private and uses the Cloudflare relay instead of reverse SSH', () => {
  const local = read('scripts/veyr-fgu-local-pc.ps1')
  const tunnel = read('scripts/veyr-fgu-local-tunnel.ps1')
  const notes = read('scripts/veyr-fgu/README.md')

  assert.match(local, /server\.py/u)
  assert.match(local, /\.venv\\Scripts\\python\.exe/u)
  assert.match(local, /--outputTransport", "streamableHttp"/u)
  assert.match(local, /--host", "127\.0\.0\.1"/u)
  assert.match(local, /--port", "\$Port"/u)
  assert.match(local, /--apiKey", \$token/u)
  assert.match(local, /fantasygrounds-local-token\.txt/u)
  assert.match(local, /Cloudflare Relay 已自动启动/u)

  assert.match(tunnel, /ClientWebSocket/u)
  assert.match(tunnel, /just\.h24037702\.workers\.dev\/api\/fgu-relay\/agent/u)
  assert.match(tunnel, /fantasygrounds-local-token\.txt/u)
  assert.match(tunnel, /KeepAliveInterval/u)
  assert.match(tunnel, /ReconnectDelaySeconds = 3/u)
  assert.doesNotMatch(tunnel, /& ssh/u)
  assert.match(notes, /不依赖官方 Codex listener/u)
})

test('Cloudflare Worker exposes a Durable Object backed Fantasy Grounds relay', () => {
  const worker = read('cloudflare/frontend-worker.js')
  const relay = read('cloudflare/fgu-relay.js')
  const wrangler = read('wrangler.jsonc')

  assert.match(worker, /FGU_RELAY/u)
  assert.match(worker, /\/api\/fgu-relay\//u)
  assert.match(worker, /SHA-256/u)
  assert.match(relay, /class FguRelay extends DurableObject/u)
  assert.match(relay, /acceptWebSocket/u)
  assert.match(relay, /setWebSocketAutoResponse/u)
  assert.match(relay, /response_chunk/u)
  assert.match(wrangler, /"name": "FGU_RELAY"/u)
  assert.match(wrangler, /"class_name": "FguRelay"/u)
  assert.match(wrangler, /"storage": "sqlite"/u)
})

test('External MCP router identifies Fantasy Grounds as Veyr player-seat tooling', () => {
  const tools = [{
    type: 'function',
    function: {
      name: 'ext_fantasygrounds__fg_status',
      description: '[External MCP: Fantasy Grounds MCP] Read current FG status',
      parameters: { type: 'object', properties: {} },
    },
  }]
  const tool = createExternalMcpRouterTool()
  const catalog = buildExternalMcpRouterCatalog(tools)
  assert.doesNotMatch(tool.function.description ?? '', /fantasygrounds|Veyr-owned player character/u)
  assert.match(catalog ?? '', /fantasygrounds \(Fantasy Grounds MCP\)/u)
  assert.match(catalog ?? '', /Veyr-owned player character/u)
})

test('Kraken Fantasy Grounds path stays available without Forge or agent login', () => {
  const kraken = read('scripts/veyr-fgu-kraken-local-pc.ps1')
  assert.match(kraken, /krakenunbound\/kraken-agent-bridge\/releases\/latest/u)
  assert.match(kraken, /KrakenAgentBridge-v\*\.zip/u)
  assert.match(kraken, /server\\fgu_mcp\.py/u)
  assert.match(kraken, /127\.0\.0\.1/u)
  assert.match(kraken, /18062/u)
  assert.match(kraken, /fantasygrounds-local-token\.txt/u)
  assert.match(kraken, /supergateway/u)
  assert.match(kraken, /Cloudflare Relay 已自动启动/u)
})


test('Fantasy Grounds one-click installer preinstalls Kraken and registers a user-level startup companion', () => {
  const installer = read('scripts/veyr-fgu-install-autostart.ps1')
  const companion = read('scripts/veyr-fgu-companion.ps1')
  const cmd = read('FG-一键完成.cmd')
  const kraken = read('scripts/veyr-fgu-kraken-local-pc.ps1')

  assert.match(cmd, /veyr-fgu-install-autostart\.ps1/u)
  assert.match(installer, /Python\.Python\.3\.12/u)
  assert.match(installer, /OpenJS\.NodeJS\.LTS/u)
  assert.match(installer, /-InstallOnly/u)
  assert.match(installer, /GetFolderPath\("Startup"\)/u)
  assert.match(installer, /Veyr-FGU-Companion\.vbs/u)
  assert.match(installer, /veyr-fgu-companion\.ps1/u)
  assert.match(kraken, /\[switch\]\$InstallOnly/u)
  assert.match(companion, /Get-Process -Name "FantasyGrounds"/u)
  assert.match(companion, /127\.0\.0\.1/u)
  assert.match(companion, /18062/u)
  assert.match(companion, /veyr-fgu-kraken-local-pc\.ps1/u)
})

test('Fantasy Grounds relay exposes a public non-secret health endpoint', () => {
  const worker = read('cloudflare/frontend-worker.js')
  assert.match(worker, /pathname\.endsWith\('\/health'\)/u)
  assert.match(worker, /veyr-fgu-relay/u)
  assert.match(worker, /cloudflare-durable-object-websocket/u)
})
