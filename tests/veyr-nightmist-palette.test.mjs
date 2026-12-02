import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Veyr Nightmist palette remains the canonical dark UI palette', () => {
  const ui = read('src/styles/ui.css')
  const skin = read('src/styles/veyrSkin.css')

  for (const hex of ['#0F0E1A', '#1A1830', '#2A2642', '#3B3658', '#5E5A7A', '#C7C4D6']) {
    assert.match(ui, new RegExp(hex, 'u'))
    assert.match(skin, new RegExp(hex, 'u'))
  }

  assert.match(skin, /Native dropdown palette guard/u)
  assert.match(skin, /#root select option/u)
  assert.match(skin, /color-scheme: dark/u)
})

test('active Memory, RP and Stash surfaces carry explicit Nightmist repairs', () => {
  const memory = read('src/pages/MemoryVaultPage.css')
  const rpRooms = read('src/pages/RpRoomsPage.css')
  const rpRoom = read('src/pages/RpRoomPage.css')
  const stash = read('src/pages/StashPage.css')

  assert.match(memory, /Veyr Nightmist memory repair/u)
  assert.match(rpRooms, /Veyr Nightmist RP rooms repair/u)
  assert.match(rpRooms, /\.rp-room-tile[\s\S]*?var\(--surface\)/u)
  assert.match(rpRoom, /Veyr Nightmist RP dashboard repair/u)
  assert.match(stash, /Veyr Nightmist Stash and Library repair/u)
  assert.match(stash, /\.stash-library[\s\S]*?var\(--surface\)/u)
  assert.match(stash, /\.stash-library-file[\s\S]*?var\(--surface\)/u)
})

test('palette repair does not redefine typography ownership', () => {
  const files = [
    read('src/pages/MemoryVaultPage.css'),
    read('src/pages/RpRoomsPage.css'),
    read('src/pages/RpRoomPage.css'),
    read('src/pages/StashPage.css'),
  ]
  const repairBlocks = files.map((text) => {
    const start = text.lastIndexOf('/* Veyr Nightmist')
    assert.notEqual(start, -1)
    const nextComment = text.indexOf('/*', start + 3)
    return text.slice(start, nextComment === -1 ? text.length : nextComment)
  })
  for (const block of repairBlocks) {
    assert.doesNotMatch(block, /font-family\s*:/u)
    assert.doesNotMatch(block, /font-size\s*:/u)
    assert.doesNotMatch(block, /font-weight\s*:/u)
    assert.doesNotMatch(block, /line-height\s*:/u)
  }
})
