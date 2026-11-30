import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('remote session refresh merges into the loaded window instead of shrinking it to the newest page', () => {
  const app = read('src/App.tsx')
  assert.match(app, /existingSessionMessages = messagesRef\.current\.filter/u)
  assert.match(app, /otherMessages = messagesRef\.current\.filter/u)
  assert.match(app, /mergeMessages\(existingSessionMessages, page\.messages\)/u)
  assert.doesNotMatch(app, /mergeMessages\(pendingForSession, page\.messages\)/u)
})

test('Improvement Room uses cached MCP discovery unless the user explicitly reprobes', () => {
  const page = read('src/pages/ImprovementRoomPage.tsx')
  assert.match(page, /refreshTools = async \(force = false\)/u)
  assert.match(page, /if \(force\) invalidateMcpToolsCache\(\)/u)
  assert.match(page, /refreshTools\(true\).*重新探测 MCP/u)
})

test('Travel is retired from runtime and confirmed orphan pages are removed', () => {
  const app = read('src/App.tsx')
  const home = read('src/storage/homeLayout.ts')
  const tools = read('src/lib/mcpTools.ts')
  assert.match(app, /path="\/travel\/\*" element=\{<Navigate to="\/" replace \/>\}/u)
  assert.doesNotMatch(home.slice(home.indexOf('export const createDefaultHomePageLayouts'), home.indexOf('const DEFAULT_PAGE_LAYOUTS')), /'travel'/u)
  assert.match(tools, /RETIRED_TOOL_NAMES/u)
  for (const path of [
    'src/pages/TravelPage.tsx',
    'src/pages/TravelTripPage.tsx',
    'src/pages/TravelPage.css',
    'src/pages/travelShared.ts',
    'src/components/TravelTripEditorFields.tsx',
    'src/pages/HamsterConsolePage.tsx',
    'src/pages/HamsterConsolePage.css',
    'src/pages/KnowledgeLibraryPage.tsx',
    'src/pages/KnowledgeLibraryPage.css',
  ]) assert.equal(existsSync(new URL(`../${path}`, import.meta.url)), false, path)
})
