import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('chat activation follows session id and refresh preserves expanded history', () => {
  const app = read('src/App.tsx')
  assert.match(app, /\[activeSession\?\.id, onActiveSessionChange\]/u)
  assert.match(app, /const loadedForSession = messagesRef\.current\.filter/u)
  assert.match(app, /mergeMessages\(loadedForSession, refreshedMessages\)/u)
  assert.match(app, /refreshedMessages = mergeMessages\(fullSessionMessages, branchPage\.messages\)/u)
  assert.match(app, /applySnapshot\(repairedSessions, \[\.\.\.otherSessionMessages, \.\.\.nextSessionMessages\]\)/u)
  assert.doesNotMatch(app, /mergeMessages\(pendingForSession, page\.messages\)/u)
})

test('Improvement Room uses cached discovery until explicit reprobe', () => {
  const page = read('src/pages/ImprovementRoomPage.tsx')
  assert.match(page, /refreshTools = async \(force = false\)/u)
  assert.match(page, /if \(force\) invalidateMcpToolsCache\(\)/u)
  assert.match(page, /refreshTools\(false\)/u)
  assert.match(page, /refreshTools\(true\)/u)
})

test('Travel is retired from visible runtime while dormant backend compatibility remains', () => {
  const app = read('src/App.tsx')
  const home = read('src/pages/HomePage.tsx')
  const tools = read('src/lib/mcpTools.ts')
  assert.doesNotMatch(app, /TravelPage|TravelTripPage|path=["']\/travel/u)
  assert.doesNotMatch(home, /id: ["']travel["']/u)
  assert.match(tools, /RETIRED_MCP_TOOL_NAMES/u)
})

test('confirmed orphan and Travel UI pages are physically removed', () => {
  for (const path of [
    'src/pages/HamsterConsolePage.tsx',
    'src/pages/HamsterConsolePage.css',
    'src/pages/KnowledgeLibraryPage.tsx',
    'src/pages/KnowledgeLibraryPage.css',
    'src/pages/TravelPage.tsx',
    'src/pages/TravelPage.css',
    'src/pages/TravelTripPage.tsx',
    'src/pages/travelShared.ts',
    'src/components/TravelTripEditorFields.tsx',
  ]) {
    assert.equal(existsSync(path), false, `${path} should be retired`)
  }
})


test('frequent lazy pages prefetch only after pointer intent', () => {
  const home = read('src/pages/HomePage.tsx')
  assert.match(home, /const prefetchAppRoute/u)
  assert.match(home, /onPointerEnter/u)
  assert.match(home, /onPointerDown/u)
  assert.match(home, /import\('\.\/WikiPage'\)/u)
  assert.match(home, /import\('\.\/NovelPage'\)/u)
  assert.doesNotMatch(home, /requestIdleCallback/u)
})

test('Wiki and Image Library keep short-lived revisit caches', () => {
  const wiki = read('src/pages/WikiPage.tsx')
  const images = read('src/pages/ImageLibraryPage.tsx')
  assert.match(wiki, /WIKI_PAGE_CACHE_TTL_MS = 60_000/u)
  assert.match(wiki, /wikiPageCache/u)
  assert.match(wiki, /refresh\(true\)/u)
  assert.match(images, /IMAGE_LIBRARY_CACHE_TTL_MS = 60_000/u)
  assert.match(images, /imageLibraryCache/u)
  assert.match(images, /cacheFresh/u)
})
