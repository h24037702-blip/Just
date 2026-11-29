import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('hybrid retrieval fuses lexical and current semantic vectors with text fallback', () => {
  const sql = read('supabase/migrations/20261126080000_veyr_hybrid_retrieval.sql')
  assert.match(sql, /create extension if not exists pg_trgm/i)
  assert.match(sql, /websearch_to_tsquery\('simple'/i)
  assert.match(sql, /c\.content ilike '%' \|\| query_text \|\| '%'/i)
  assert.match(sql, /operator\(public\.%\)/i)
  assert.match(sql, /gin \(content public\.gin_trgm_ops\)/i)
  assert.match(sql, /public\.similarity/i)
  assert.match(sql, /e\.content_hash = c\.content_hash/i)
  assert.match(sql, /p_query_embedding is not null/i)
  assert.match(sql, /0\.45\s*\/\s*\(60\.0\s*\+/i)
  assert.match(sql, /0\.55\s*\/\s*\(60\.0\s*\+/i)
  assert.match(sql, /create or replace function public\.veyr_library_chunk_neighbors/i)
})

test('Library MCP exposes list/search/read/neighbors and semantic failure falls back to text', () => {
  const source = read('supabase/functions/veyr-library-mcp/index.ts')
  for (const name of ['library_list', 'library_search', 'library_read', 'library_neighbors']) {
    assert.match(source, new RegExp(`registerTool\\('${name}'`))
  }
  assert.match(source, /callProviderEmbeddings/)
  assert.match(source, /veyr_library_search_hybrid/)
  assert.match(source, /veyr_library_chunk_neighbors/)
  assert.match(source, /text_fallback/)
  assert.match(source, /semantic_fallback_reason/)
})

test('chat MCP client aggregates main and Library servers and routes tools back to their source', () => {
  const client = read('src/lib/mcpTools.ts')
  assert.match(client, /functionName:\s*'hamster-mcp'/)
  assert.match(client, /functionName:\s*'veyr-library-mcp'/)
  assert.match(client, /Promise\.allSettled/)
  assert.match(client, /toolRouteByName/)
  assert.match(client, /kind: 'internal'; serverKey: McpServerKey/)
  assert.match(client, /name\.startsWith\('library_'\).*return 'library'/s)
  assert.match(client, /name === 'web_search'.*return 'web'/s)
  assert.match(client, /部分工具服务暂不可用/)
})

test('Library MCP and embedding worker are registered as Edge functions', () => {
  const config = read('supabase/config.toml')
  assert.equal((config.match(/\[functions\.veyr-library-mcp\]/g) ?? []).length, 1)
  assert.equal((config.match(/\[functions\.veyr-embedding-worker\]/g) ?? []).length, 1)
})
