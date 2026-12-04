import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Veyr utility copy does not regress to bow/hamster stationery language', () => {
  const exportPage = read('src/pages/ExportPage.tsx')
  const settings = read('src/pages/SettingsPage.tsx')
  const home = read('src/pages/HomePage.tsx')
  const layout = read('src/storage/homeLayout.ts')

  assert.match(exportPage, /数据归档/u)
  assert.match(exportPage, /VEYR · EXPORT ARCHIVE/u)
  assert.match(exportPage, /导出选中内容/u)
  assert.doesNotMatch(exportPage, /Pack My Hoard|我的数据仓库|🎀|🐹/u)

  assert.match(settings, /settings-ribbon-icon">✦/u)
  assert.doesNotMatch(settings, /settings-ribbon-icon">🎀/u)

  assert.match(home, /id: "stash", defaultEmoji: "🪶", label: "资料收藏"/u)
  assert.match(layout, /VEYR_HOME_LAYOUT_VERSION = 10/u)
  assert.match(layout, /stash\.emoji === '🌰'/u)
  assert.match(layout, /emoji: '🪶'/u)
})
