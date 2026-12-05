import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Settings keeps lazy section reads while restoring the last section and exposing a direct directory', () => {
  const page = read('src/pages/SettingsPage.tsx')
  const css = read('src/pages/SettingsPage.css')

  assert.match(page, /SETTINGS_LAST_SECTION_STORAGE_KEY/u)
  assert.match(page, /settings-directory/u)
  assert.match(page, /openSettingsSection\('models'\)/u)
  assert.match(page, /openSettingsSection\('function-media'\)/u)
  assert.match(page, /lastSettingsSection === 'models'/u)
  assert.match(page, /lastSettingsSection === 'function-media'/u)
  assert.match(page, /if \(\(!modelSectionExpanded && !functionModelSectionExpanded\) \|\| !user\)/u)
  assert.match(page, /if \(!autoLetterSectionExpanded\)/u)
  assert.match(css, /\.settings-directory/u)
  assert.match(css, /scroll-margin-top/u)
})

test('Map Atlas macro analysis is loaded only when analyze, rank, or comparison needs it', () => {
  const atlas = read('src/lib/mapAtlas.ts')

  assert.match(atlas, /const loadMapAtlasMacro = \(\) => import\('\.\/mapAtlasMacro'\)/u)
  assert.doesNotMatch(atlas, /import \{[\s\S]*?analyzeMapAtlasScope[\s\S]*?\} from '\.\/mapAtlasMacro'/u)
  assert.match(atlas, /await loadMapAtlasMacro\(\)/u)
})
