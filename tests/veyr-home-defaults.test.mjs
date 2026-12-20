import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Veyr home defaults prioritize the current high-frequency workspaces and retire old entries from defaults', () => {
  const storage = read('src/storage/homeLayout.ts')
  assert.match(storage, /iconOrder: \['chat', 'rp', 'watch', 'draw', 'library', 'memory', 'veyr-self', 'to-veyr', 'adult-play', 'cottage', 'improve', 'settings'\]/u)
  assert.match(storage, /iconOrder: \['search', 'prompts', 'memo', 'wiki', 'novels', 'maps', 'council', 'console', 'export'\]/u)
  assert.match(storage, /iconOrder: \['archive', 'events', 'diary', 'guide', 'voss-advice'\]/u)
  const currentDefaults = storage.slice(storage.indexOf('export const createDefaultHomePageLayouts'), storage.indexOf('const DEFAULT_PAGE_LAYOUTS'))
  for (const retired of ['forum', 'letters', 'lounge', 'hamster-wallet', 'syzygy-feed', 'snacks', 'knowledge', 'travel']) {
    assert.doesNotMatch(currentDefaults, new RegExp(`['\"]${retired}['\"]`), `${retired} should not be a new default home icon`)
  }
})

test('legacy homepage migration only replaces iconOrder and preserves widgets/icon configs', () => {
  const storage = read('src/storage/homeLayout.ts')
  assert.match(storage, /migrateLegacyPageOrders/u)
  assert.match(storage, /\{ \.\.\.pages\.page1, iconOrder:/u)
  assert.match(storage, /\{ \.\.\.pages\.page2, iconOrder:/u)
  assert.match(storage, /\{ \.\.\.pages\.page3, iconOrder:/u)
  assert.doesNotMatch(storage.slice(storage.indexOf('const migrateLegacyPageOrders'), storage.indexOf('let schemaUpgradeLogged')), /widgets:\s*\[\]/u)
})

test('new Search/Image/Draw/Prompt routes are real pages, while the retired Learning Library redirects to Library', () => {
  const app = read('src/App.tsx')
  const home = read('src/pages/HomePage.tsx')
  assert.match(app, /path="\/search"/u)
  assert.match(app, /path="\/images"/u)
  assert.match(app, /path="\/draw"/u)
  assert.match(app, /path="\/prompts"/u)
  assert.match(app, /path="\/watch"/u)
  assert.match(app, /path="\/guide"/u)
  assert.match(home, /id: "guide", defaultEmoji: "📖", label: "使用手册", route: "\/guide"/u)
  assert.match(home, /id: "watch"[^\n]+route: "\/watch"/u)
  assert.match(home, /id: "search"[^\n]+route: "\/search"/u)
  assert.match(home, /id: "images"[^\n]+route: "\/images"/u)
  assert.match(home, /id: "draw"[^\n]+route: "\/draw"/u)
  for (const route of ['/forum', '/letters', '/lounge', '/wallet']) assert.match(app, new RegExp(`path="${route.replace('/', '\\/')}"`))
  assert.ok(app.includes('<Route path="/knowledge" element={<Navigate to="/stash" replace />} />'))
})

test('Search page is tool-only and aggregates chat archive, Library and optional Web Search', () => {
  const page = read('src/pages/SearchPage.tsx')
  assert.match(page, /search_chat_archive/u)
  assert.match(page, /library_search/u)
  assert.match(page, /web_search/u)
  assert.doesNotMatch(page, /openrouter-chat|conversation-dispatch/u)
})

test('Image page reuses private chat asset lifecycle instead of creating another image store', () => {
  const page = read('src/pages/ImageLibraryPage.tsx')
  const storage = read('src/storage/chatAssets.ts')
  assert.match(page, /ChatAssetGallery/u)
  assert.match(storage, /listChatImageAssets/u)
  assert.match(storage, /\.eq\('kind', 'image'\)/u)
  assert.doesNotMatch(page, /storage\.from/u)
})


test('retired icon configs cannot crash full Veyr Home with undefined type reads', () => {
  const home = read('src/pages/HomePage.tsx')
  assert.doesNotMatch(home, /travel:\s*defaultAppIconConfigs\.travel/u)
  assert.match(home, /config\?\.type === "image"/u)
})
