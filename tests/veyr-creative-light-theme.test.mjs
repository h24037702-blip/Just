import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('creative surfaces keep Veyr light paper/mist canon instead of pink or forced dark', () => {
  const ui = read('src/styles/ui.css')
  const skin = read('src/styles/veyrSkin.css')
  const novelCss = read('src/pages/NovelPage.css')
  const novel = read('src/pages/NovelPage.tsx')
  const wiki = read('src/pages/WikiPage.tsx')
  const rp = read('src/pages/RpRoomsPage.tsx')

  assert.match(ui, /--veyr-paper:/u)
  assert.match(ui, /--veyr-paper-bg:/u)
  assert.match(ui, /--veyr-brass:/u)
  assert.match(ui, /--veyr-star:/u)

  const legacyWikiGuard = skin.indexOf('/* Wiki hard guard */')
  const creativeLight = skin.indexOf('/* Veyr creative-light exception')
  assert.ok(legacyWikiGuard >= 0)
  assert.ok(creativeLight > legacyWikiGuard)
  assert.match(skin.slice(creativeLight), /\.novel-page,[\s\S]*\.wiki-page,[\s\S]*\.rp-rooms-page[\s\S]*color-scheme:light/u)
  assert.match(skin.slice(creativeLight), /background:var\(--veyr-paper-bg\) !important/u)

  assert.match(novelCss, /Veyr Story Atlas light skin/u)
  assert.match(novelCss, /\.novel-reader-paper::after/u)
  assert.match(novelCss, /Writing Assist becomes a mist-paper tool/u)
  assert.match(novelCss, /--veyr-paper-bg/u)

  assert.match(novel, /VEYR · STORY ATLAS/u)
  assert.match(novel, /VEYR · NOVEL/u)
  assert.match(wiki, /VEYR · ARCHIVE/u)
  assert.match(rp, /VEYR · ROLEPLAY ATLAS/u)
})
