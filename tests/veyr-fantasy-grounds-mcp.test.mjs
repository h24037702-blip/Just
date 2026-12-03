import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { createExternalMcpRouterTool } from '../src/lib/externalMcpRouting.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Fantasy Grounds preset is wired through External MCP with local-only bridge assumptions', () => {
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  const router = read('src/lib/externalMcpRouting.ts')
  const docs = read('docs/VEYR_MEDIA_COMPANION.md')

  assert.match(panel, /name: 'Fantasy Grounds MCP'/u)
  assert.match(panel, /slug: 'fantasygrounds'/u)
  assert.match(panel, /defaultCredentialHeaderForSlug/u)
  assert.match(panel, /slug === 'fantasygrounds'.*'X-API-Key'/u)
  assert.match(router, /fantasygrounds: 'Fantasy Grounds Unity table state and actions/u)

  assert.match(docs, /Fantasy Grounds：让 Veyr 控制自己的玩家角色/u)
  assert.match(docs, /Python 3\.12/u)
  assert.match(docs, /\/fgmcp start/u)
  assert.match(docs, /127\.0\.0\.1:18062/u)
  assert.match(docs, /Combat Tracker 一轮到 Veyr → Veyr 自动醒来并完整行动.*属于第二阶段/su)
})

test('Fantasy Grounds Windows helper keeps the stdio MCP private and API-key protected', () => {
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
  assert.match(tunnel, /-R", "127\.0\.0\.1:\$RemotePort/u)
  assert.match(tunnel, /ServerAliveInterval=30/u)
  assert.match(notes, /不依赖官方 Codex listener/u)
})

test('External MCP router identifies Fantasy Grounds as Veyr player-seat tooling', () => {
  const tool = createExternalMcpRouterTool([
    {
      type: 'function',
      function: {
        name: 'ext_fantasygrounds__fg_status',
        description: '[External MCP: Fantasy Grounds MCP] Read current FG status',
        parameters: { type: 'object', properties: {} },
      },
    },
  ])
  assert.ok(tool)
  assert.match(tool.function.description ?? '', /fantasygrounds \(Fantasy Grounds MCP\)/u)
  assert.match(tool.function.description ?? '', /Veyr-owned player character/u)
})


test('Kraken Fantasy Grounds path stays available without Forge or agent login', () => {
  const kraken = read('scripts/veyr-fgu-kraken-local-pc.ps1')
  assert.match(kraken, /krakenunbound\/kraken-agent-bridge\/releases\/latest/u)
  assert.match(kraken, /KrakenAgentBridge-v\*\.zip/u)
  assert.match(kraken, /server\\\\fgu_mcp\.py/u)
  assert.match(kraken, /127\.0\.0\.1/u)
  assert.match(kraken, /18062/u)
  assert.match(kraken, /fantasygrounds-local-token\.txt/u)
  assert.match(kraken, /supergateway/u)
})
