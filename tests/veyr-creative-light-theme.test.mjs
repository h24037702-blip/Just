import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('creative and utility surfaces keep Veyr medium-dark Nightmist / brass canon', () => {
  const ui = read('src/styles/ui.css')
  const skin = read('src/styles/veyrSkin.css')
  const novel = read('src/pages/NovelPage.tsx')
  const wiki = read('src/pages/WikiPage.tsx')
  const rp = read('src/pages/RpRoomsPage.tsx')

  assert.match(ui, /Veyr creative canon: Nightmist \/ brass/u)
  assert.match(ui, /--veyr-paper: #252532/u)
  assert.match(ui, /--veyr-paper-soft: #2d2d3a/u)
  assert.match(ui, /--veyr-brass: #a88b62/u)
  assert.match(ui, /linear-gradient\(180deg, #171722 0%, #20202c 46%, #191923 100%\)/u)

  const canon = skin.indexOf('/* Veyr creative / utility surface canon')
  assert.ok(canon >= 0)
  const tail = skin.slice(canon)
  assert.match(tail, /color-scheme: dark/u)
  assert.match(tail, /background: #1c1b29 !important/u)
  assert.match(tail, /\.rp-room-page,[\s\S]*width: 100% !important/u)
  assert.match(tail, /overflow: hidden !important/u)
  assert.match(tail, /scrollbar-color: #555361 transparent/u)
  assert.doesNotMatch(tail, /color-scheme: light/u)
  assert.match(tail, /\.todo-page \.timeline-list/u)
  assert.match(tail, /\.todo-page \.todo-dashboard__col/u)
  assert.match(tail, /\.todo-page \.todo-view-switch__btn\.is-active/u)
  assert.match(tail, /\.todo-page \.todo-empty/u)

  assert.match(novel, /VEYR · STORY ATLAS/u)
  assert.match(novel, />小说工坊</u)
  assert.match(wiki, /VEYR · ARCHIVE/u)
  assert.match(rp, /VEYR · ROLEPLAY ATLAS/u)
})
