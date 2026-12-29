import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { normalizeWebSearchKeys, selectWebSearchProvider, searchWeb } from '../supabase/functions/_shared/web-search-provider.ts'
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
test('source preference chooses one eligible provider before a request', () => {
  assert.equal(selectWebSearchProvider('exa', false, p => p === 'exa'), 'exa')
  assert.equal(selectWebSearchProvider('brave', false, () => false), 'keenable')
  assert.equal(selectWebSearchProvider('keenable', true, p => p === 'serpapi'), 'serpapi')
  assert.equal(selectWebSearchProvider('exa', true, p => p === 'brave'), 'brave')
  assert.equal(selectWebSearchProvider('tavily', true, p => ['exa','tavily'].includes(p)), 'duckduckgo')
  assert.deepEqual(normalizeWebSearchKeys({keenable:' k ',serpapi:'s',duckduckgo:'never',unknown:'no'}), {keenable:'k',serpapi:'s'})
})
test('new adapters normalize results and isolate public and keyed cache entries', async () => {
  const originalFetch = globalThis.fetch, originalDeno = globalThis.Deno
  const calls = []
  globalThis.Deno = { env: { get: () => undefined } }
  globalThis.fetch = async (url, options) => {
    const endpoint = new URL(String(url))
    calls.push({ endpoint, options })
    if (endpoint.hostname === 'api.keenable.ai') return Response.json({ results: [{ title:'A',url:'https://example.org/a',snippet:'Text',published_at:'2026-01-01' }] })
    if (endpoint.hostname === 'serpapi.com') return Response.json({ organic_results: [{title:'B',link:'https://example.org/b',snippet:'Text'}] })
    throw Error('Unexpected provider')
  }
  try {
    assert.equal((await searchWeb('keenable','cache query',{count:3}))[0].url,'https://example.org/a')
    assert.equal(calls[0].endpoint.pathname,'/v1/search/public')
    assert.equal(calls[0].options.headers['X-API-Key'],undefined)
    assert.equal(JSON.parse(calls[0].options.body).mode,'pro')
    await searchWeb('keenable','cache query',{count:3})
    assert.equal(calls.length,1)
    await searchWeb('keenable','cache query',{count:3,apiKey:'private-key'})
    assert.equal(calls.length,2)
    assert.equal(calls[1].endpoint.pathname,'/v1/search')
    assert.equal(calls[1].options.headers['X-API-Key'],'private-key')
    const results = await searchWeb('serpapi','another query',{count:3,apiKey:'only-serpapi',freshness:'week',searchLang:'zh-cn'})
    assert.equal(results[0].url,'https://example.org/b')
    assert.equal(calls[2].endpoint.searchParams.get('api_key'),'only-serpapi')
    assert.equal(calls[2].endpoint.searchParams.get('tbs'),'qdr:w')
    assert.equal(calls[2].endpoint.searchParams.get('hl'),'zh-cn')
    assert.equal(calls[2].endpoint.searchParams.has('safe'),false)
  } finally {
    globalThis.fetch=originalFetch
    if(originalDeno===undefined) delete globalThis.Deno
    else globalThis.Deno=originalDeno
  }
})
test('source preference leaves model tool schema untouched', () => {
  const mcp=read('supabase/functions/veyr-web-search-mcp/index.ts')
  const schema=mcp.slice(mcp.indexOf("server.registerTool('web_search'"),mcp.indexOf('async ({ query, count, freshness, search_lang })'))
  assert.doesNotMatch(schema,/research_sources_only|sourcePreference|apiKey|serpapi/u)
  assert.match(mcp,/selectWebSearchProvider\(settings.provider, settings.research_sources_only/u)
  assert.match(read('supabase/migrations/20261229233000_veyr_web_search_sources.sql'),/jsonb_set\(api_keys, array\[provider\]/u)
})
