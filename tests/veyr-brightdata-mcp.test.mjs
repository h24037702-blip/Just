import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { buildExternalMcpRouterCatalog, createExternalMcpRouterTool } from '../src/lib/externalMcpRouting.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Bright Data preset keeps the API token out of the public endpoint', () => {
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  const storage = read('src/storage/externalMcpServers.ts')

  assert.match(panel, /name: 'Bright Data MCP'/u)
  assert.match(panel, /slug: 'brightdata'/u)
  assert.match(panel, /https:\/\/mcp\.brightdata\.com\/mcp\?tools=/u)
  assert.doesNotMatch(panel, /mcp\.brightdata\.com\/mcp\?token=/u)
  assert.match(panel, /Bright Data API Token/u)
  assert.match(panel, /不要把 \?token=\.\.\. 写进 Endpoint/u)

  assert.match(storage, /slug === 'brightdata'/u)
  assert.match(storage, /endpoint\.hostname\.toLowerCase\(\) !== 'mcp\.brightdata\.com'/u)
  assert.match(storage, /endpoint\.searchParams\.has\('token'\)/u)
  assert.match(storage, /p_header_name: slug === 'brightdata' \? 'X-Auth-Token'/u)
})

test('Edge proxy injects Bright Data token only for the official host and redacts secret query params', () => {
  const proxy = read('supabase/functions/veyr-external-mcp-proxy/index.ts')

  assert.match(proxy, /BRIGHT_DATA_SLUG = 'brightdata'/u)
  assert.match(proxy, /BRIGHT_DATA_HOST = 'mcp\.brightdata\.com'/u)
  assert.match(proxy, /hostname !== BRIGHT_DATA_HOST \|\| endpoint\.pathname !== '\/mcp'/u)
  assert.match(proxy, /endpoint\.searchParams\.has\('token'\)/u)
  assert.match(proxy, /resolved\.searchParams\.set\('token', token\)/u)
  assert.match(proxy, /return \{ endpoint: resolved, credential: null \}/u)
  assert.match(proxy, /safeEndpointLabel/u)
  assert.match(proxy, /safe\.searchParams\.set\(key, '\*\*\*'\)/u)
  assert.match(proxy, /Bright Data MCP .*API Token/u)
})

test('Bright Data default tool surface stays compact and read-oriented', () => {
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  for (const tool of [
    'search_engine',
    'search_engine_batch',
    'web_fetch',
    'scrape_batch',
    'scraping_browser_navigate',
    'scraping_browser_snapshot',
    'scraping_browser_get_text',
    'scraping_browser_get_html',
    'scraping_browser_scroll',
    'scraping_browser_screenshot',
  ]) {
    assert.match(panel, new RegExp(tool, 'u'))
  }
  assert.doesNotMatch(panel, /scraping_browser_type_ref/u)
  assert.doesNotMatch(panel, /scraping_browser_fill_form/u)
})

test('External MCP router tells the model when Bright Data is useful without exposing all schemas up front', () => {
  const tools = [{
    type: 'function',
    function: {
      name: 'ext_brightdata__web_fetch',
      description: '[External MCP: Bright Data MCP] Fetch a public page',
      parameters: { type: 'object', properties: {} },
    },
  }]
  const router = createExternalMcpRouterTool()
  const catalog = buildExternalMcpRouterCatalog(tools)
  assert.equal(router.function.name, 'external_mcp_router')
  assert.doesNotMatch(router.function.description ?? '', /brightdata|JS-heavy|Scrapling failures/u)
  assert.match(catalog ?? '', /brightdata \(Bright Data MCP\)/u)
  assert.match(catalog ?? '', /JS-heavy/u)
  assert.match(catalog ?? '', /Scrapling failures/u)
})
