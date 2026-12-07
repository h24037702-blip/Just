import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Web Search settings are owner-scoped and provider expansion stays a thin selector', () => {
  const base = read('supabase/migrations/20261126092000_veyr_web_search.sql').toLowerCase()
  const expand = read('supabase/migrations/20261128090000_veyr_web_search_provider_expand.sql').toLowerCase()
  assert.match(base, /create table if not exists public\.veyr_web_search_settings/u)
  assert.match(base, /user_id = auth\.uid\(\)/u)
  assert.match(expand, /provider in \('brave', 'tavily', 'exa', 'duckduckgo'\)/u)
  assert.doesNotMatch(base + expand, /base_url/u)
  assert.doesNotMatch(base + expand, /secret_name/u)
})

test('Web Search adapter supports Brave, Tavily, Exa and keyless DuckDuckGo on fixed endpoints', () => {
  const source = read('supabase/functions/_shared/web-search-provider.ts')
  assert.match(source, /https:\/\/api\.search\.brave\.com\/res\/v1\/web\/search/u)
  assert.match(source, /https:\/\/api\.tavily\.com\/search/u)
  assert.match(source, /https:\/\/api\.exa\.ai\/search/u)
  assert.match(source, /https:\/\/html\.duckduckgo\.com\/html\//u)
  assert.match(source, /BRAVE_SEARCH_API_KEY/u)
  assert.match(source, /TAVILY_API_KEY/u)
  assert.match(source, /EXA_API_KEY/u)
  assert.match(source, /type:\s*'lite'/u)
  assert.match(source, /highlights/u)
  assert.match(source, /DuckDuckGo HTML Search/u)
  assert.match(source, /redirect:\s*'error'/u)
  assert.doesNotMatch(source, /baseUrl/u)
})

test('Web Search MCP gates ordinary Web while keeping keyless selected sources independently available', () => {
  const source = read('supabase/functions/veyr-web-search-mcp/index.ts')
  const academic = source.indexOf("server.registerTool('academic_search'")
  const rss = source.indexOf("server.registerTool('rss_read'")
  const podcast = source.indexOf("server.registerTool('podcast_transcript_read'")
  const disabledGate = source.indexOf('if (!settings.enabled) return')
  const web = source.indexOf("server.registerTool('web_search'")
  assert.ok(academic >= 0 && academic < rss && rss < podcast && podcast < disabledGate && disabledGate < web)
  assert.match(source, /registerTool\('web_search'/u)
  assert.match(source, /registerTool\('academic_search'/u)
  assert.match(source, /registerTool\('rss_read'/u)
  assert.match(source, /registerTool\('podcast_transcript_read'/u)
  assert.match(source, /searchOpenAlex/u)
  assert.match(source, /prepareWebSearchResults/u)
  assert.match(source, /untrusted_external_content/u)
  const config = read('supabase/config.toml')
  assert.match(config, /\[functions\.veyr-web-search-mcp\]/u)
})

test('Web Search quality cleanup is deterministic and does not add another provider call', () => {
  const source = read('supabase/functions/_shared/web-search-quality.ts')
  assert.match(source, /utm_/u)
  assert.match(source, /fbclid/u)
  assert.match(source, /sourceId/u)
  assert.match(source, /domains/u)
  assert.doesNotMatch(source, /fetch\(/u)
})

test('Academic selected source uses one fixed OpenAlex endpoint without ordinary Web provider fan-out', () => {
  const source = read('supabase/functions/_shared/academic-source.ts')
  assert.match(source, /https:\/\/api\.openalex\.org\/works/u)
  assert.match(source, /search\.title_abstract_keywords/u)
  assert.match(source, /per-page/u)
  assert.doesNotMatch(source, /searchWeb|Brave|Tavily|Exa|DuckDuckGo/u)
})

test('Chat MCP client aggregates and routes optional Web Search without replacing existing servers', () => {
  const source = read('src/lib/mcpTools.ts')
  assert.match(source, /functionName:\s*'hamster-mcp'/u)
  assert.match(source, /functionName:\s*'veyr-library-mcp'/u)
  assert.match(source, /functionName:\s*'veyr-web-search-mcp'/u)
  assert.match(source, /name === 'web_search' \|\| name === 'academic_search'/u)
  assert.match(source, /Promise\.allSettled/u)
})

test('Settings UI persists the Web source toggle immediately and exposes the required Edge secret name', () => {
  const component = read('src/components/WebSearchSettingsPanel.tsx')
  const storage = read('src/storage/webSearchSettings.ts')
  assert.match(component, /Web Search/u)
  assert.match(component, /Brave Search/u)
  assert.match(component, /Tavily/u)
  assert.match(component, /Exa/u)
  assert.match(component, /DuckDuckGo（免 Key）/u)
  assert.match(component, /handleEnabledChange/u)
  assert.match(component, /persistSettings/u)
  assert.match(component, /Web 是统一「搜索」中的外部网络来源/u)
  assert.match(storage, /BRAVE_SEARCH_API_KEY/u)
  assert.match(storage, /TAVILY_API_KEY/u)
  assert.match(storage, /EXA_API_KEY/u)
  assert.match(storage, /duckduckgo/u)
  assert.doesNotMatch(storage, /baseUrl/u)
})


test('RSS and podcast transcript reader is keyless, read-only and blocks unsafe URL shapes', () => {
  const source = read('supabase/functions/_shared/rss-source.ts')
  assert.match(source, /parseSafeProviderBaseUrl/u)
  assert.match(source, /redirect:\s*'error'/u)
  assert.match(source, /AbortSignal\.timeout\(20_000\)/u)
  assert.match(source, /podcast/u)
  assert.match(source, /transcriptUrl/u)
  assert.match(source, /WEBVTT/u)
  assert.doesNotMatch(source, /API_KEY|Authorization|Cookie/u)
})

test('Web provider reuses identical successful queries briefly to save quota', () => {
  const provider = read('supabase/functions/_shared/web-search-provider.ts')
  assert.match(provider, /SEARCH_CACHE_TTL_MS = 5 \* 60 \* 1000/u)
  assert.match(provider, /SEARCH_CACHE_MAX_ENTRIES = 64/u)
  assert.match(provider, /normalizedSearchCacheKey/u)
  assert.match(provider, /const cached = readSearchCache\(cacheKey\)/u)
  assert.match(provider, /writeSearchCache\(cacheKey, results\)/u)
})



test('Web Search marks explicit shutdown evidence instead of treating stale dead services as live candidates', () => {
  const quality = read('supabase/functions/_shared/web-search-quality.ts')
  const mcp = read('supabase/functions/veyr-web-search-mcp/index.ts')
  assert.match(quality, /INACTIVE_AVAILABILITY_RE/u)
  assert.match(quality, /availabilitySignal/u)
  assert.match(quality, /shut\\s\*down/u)
  assert.match(quality, /停运/u)
  assert.match(quality, /停止服务/u)
  assert.match(mcp, /availabilitySignal=inactive/u)
  assert.match(mcp, /当前推荐不要用模型记忆补齐名单/u)
  assert.match(mcp, /一个 web_search 本身会返回多条去重结果/u)
})
