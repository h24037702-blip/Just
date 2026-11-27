import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Web Search settings are owner-scoped and remain a thin adapter selector', () => {
  const sql = read('supabase/migrations/20261126092000_veyr_web_search.sql').toLowerCase()
  assert.match(sql, /create table if not exists public\.veyr_web_search_settings/u)
  assert.match(sql, /provider in \('brave', 'tavily'\)/u)
  assert.match(sql, /user_id = auth\.uid\(\)/u)
  assert.doesNotMatch(sql, /base_url/u)
  assert.doesNotMatch(sql, /secret_name/u)
})

test('Web Search adapter uses fixed official endpoints and fixed environment secret names', () => {
  const source = read('supabase/functions/_shared/web-search-provider.ts')
  assert.match(source, /https:\/\/api\.search\.brave\.com\/res\/v1\/web\/search/u)
  assert.match(source, /https:\/\/api\.tavily\.com\/search/u)
  assert.match(source, /BRAVE_SEARCH_API_KEY/u)
  assert.match(source, /TAVILY_API_KEY/u)
  assert.match(source, /redirect:\s*'error'/u)
  assert.doesNotMatch(source, /baseUrl/u)
})

test('Web Search MCP registers the tool only when the owner enabled search', () => {
  const source = read('supabase/functions/veyr-web-search-mcp/index.ts')
  assert.match(source, /if \(!settings\.enabled\) return/u)
  assert.match(source, /registerTool\('web_search'/u)
  assert.match(source, /untrusted_external_content/u)
  const config = read('supabase/config.toml')
  assert.match(config, /\[functions\.veyr-web-search-mcp\]/u)
})

test('Chat MCP client aggregates and routes optional Web Search without replacing existing servers', () => {
  const source = read('src/lib/mcpTools.ts')
  assert.match(source, /functionName:\s*'hamster-mcp'/u)
  assert.match(source, /functionName:\s*'veyr-library-mcp'/u)
  assert.match(source, /functionName:\s*'veyr-web-search-mcp'/u)
  assert.match(source, /name === 'web_search'/u)
  assert.match(source, /Promise\.allSettled/u)
})

test('Settings UI persists the Web source toggle immediately and exposes the required Edge secret name', () => {
  const component = read('src/components/WebSearchSettingsPanel.tsx')
  const storage = read('src/storage/webSearchSettings.ts')
  assert.match(component, /Web Search/u)
  assert.match(component, /Brave Search/u)
  assert.match(component, /Tavily/u)
  assert.match(component, /handleEnabledChange/u)
  assert.match(component, /persistSettings/u)
  assert.match(component, /Web 是统一「搜索」中的外部网络来源/u)
  assert.match(storage, /BRAVE_SEARCH_API_KEY/u)
  assert.match(storage, /TAVILY_API_KEY/u)
  assert.doesNotMatch(storage, /baseUrl/u)
})
