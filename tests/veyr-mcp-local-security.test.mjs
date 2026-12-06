import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('local MCP launchers keep loopback binding and protect token ACLs', () => {
  const helper = read('scripts/veyr-mcp-local-security.ps1')
  assert.match(helper, /SetAccessRuleProtection\(\$true, \$false\)/u)
  assert.match(helper, /S-1-5-18/u)
  assert.match(helper, /S-1-5-32-544/u)
  assert.match(helper, /127\.0\.0\.1/u)
  assert.match(helper, /::1/u)

  for (const path of [
    'scripts/veyr-xhs-local-pc.ps1',
    'scripts/veyr-fgu-local-pc.ps1',
    'scripts/veyr-fgu-kraken-local-pc.ps1',
  ]) {
    const source = read(path)
    assert.match(source, /veyr-mcp-local-security\.ps1/u)
    assert.match(source, /Protect-VeyrSecretPath/u)
    assert.match(source, /--host[\s\S]*127\.0\.0\.1/u)
  }
})

test('reverse SSH MCP tunnels bind only the VPS loopback address', () => {
  for (const path of [
    'scripts/veyr-xhs-local-tunnel.ps1',
    'scripts/veyr-fgu-local-tunnel.ps1',
  ]) {
    const source = read(path)
    assert.match(source, /ExitOnForwardFailure=yes/u)
    assert.match(source, /ServerAliveInterval=30/u)
    assert.match(source, /ServerAliveCountMax=3/u)
    assert.match(source, /127\.0\.0\.1:\$RemotePort/u)
    assert.match(source, /127\.0\.0\.1:\$LocalPort/u)
  }
})

test('Windows MCP audit checks the two current local bridge ports', () => {
  const audit = read('scripts/veyr-mcp-local-audit.ps1')
  assert.match(audit, /18061/u)
  assert.match(audit, /18062/u)
  assert.match(audit, /Test-VeyrMcpListener/u)
  assert.match(audit, /No Windows inbound firewall port is opened/u)
})
