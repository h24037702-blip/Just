import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Search source toggles keep the current three-source behavior by default and persist locally', () => {
  const page = read('src/pages/SearchPage.tsx')
  assert.match(page, /DEFAULT_SEARCH_SOURCES: SearchSources = \{ chat: true, library: true, web: true \}/u)
  assert.match(page, /veyr\.search\.sources\.v1/u)
  assert.match(page, /toggleSource\('chat'\)/u)
  assert.match(page, /toggleSource\('library'\)/u)
  assert.match(page, /toggleSource\('web'\)/u)
})

test('disabled sources skip their MCP call instead of issuing a hidden request', () => {
  const page = read('src/pages/SearchPage.tsx')
  assert.match(page, /sources\.chat\s*\?\s*callMcpTool\(auth, 'search_chat_archive'/u)
  assert.match(page, /sources\.library\s*\?\s*callMcpTool\(auth, 'library_search'/u)
  assert.match(page, /sources\.web\s*\?\s*callMcpTool\(auth, 'web_search'/u)
  assert.match(page, /disabledResults/u)
})
