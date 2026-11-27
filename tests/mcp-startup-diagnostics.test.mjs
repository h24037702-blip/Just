import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../supabase/functions/_shared/mcp_common.ts', import.meta.url), 'utf8')

test('MCP shared runtime keeps startup configuration failures observable through CORS', () => {
  assert.match(source, /const startupErrors: string\[\] = \[\]/u)
  assert.match(source, /readOwnerUserId/u)
  assert.match(source, /readAdminKey/u)
  assert.match(source, /startupConfigurationError/u)
  assert.match(source, /MCP startup configuration error/u)
  assert.match(source, /status: 503/u)
  assert.match(source, /headers: \{ \.\.\.\(corsHeaders \?\? \{\}\), 'Content-Type': 'application\/json' \}/u)

  const optionsIndex = source.indexOf("if (c.req.method === 'OPTIONS')")
  const configIndex = source.indexOf('const configurationError = startupConfigurationError()')
  assert.ok(optionsIndex >= 0 && configIndex > optionsIndex, 'CORS preflight must succeed before startup config is checked')
})

test('MCP shared runtime no longer evaluates owner/admin helpers as throwing top-level constants', () => {
  assert.doesNotMatch(source, /export const USER_ID = getOwnerUserId\(\)/u)
  assert.doesNotMatch(source, /createClient\([\s\S]*?getSupabaseAdminKey\(\)/u)
})


test('MCP can recover the single Auth owner when the legacy owner UUID secret is invalid', () => {
  assert.match(source, /supabase\.auth\.admin\.listUsers\(\{ page: 1, perPage: 2 \}\)/u)
  assert.match(source, /users\.length === 1/u)
  assert.match(source, /automatic owner recovery requires exactly one Auth user/u)
  assert.match(source, /export const USER_ID = await readOwnerUserId\(\)/u)
})
