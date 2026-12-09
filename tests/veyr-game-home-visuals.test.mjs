import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Game Mode uses the agreed player identity, health HUD and Mini Meadow grass', () => {
  const top = read('src/game/ui/GameTopBar.tsx')
  const hud = read('src/game/ui/GameHud.tsx')
  const scene = read('src/game/scenes/HomeScene.ts')
  const grass = read('src/game/assets/miniMeadowGrass.ts')
  const css = read('src/game/gameHud.css')
  const dpadCss = [
    css.match(/\.game-direction-pad\s*\{[\s\S]*?\n\}/u)?.[0] ?? '',
    css.match(/\.game-dpad-button\s*\{[\s\S]*?\n\}/u)?.[0] ?? '',
  ].join('\n')

  assert.match(top, /🦌/u)
  assert.match(top, /❤️ \{health\}\/\{maxHealth\}/u)
  assert.doesNotMatch(top, /🐹|💰 123456/u)
  assert.match(hud, /health=\{100\} maxHealth=\{100\}/u)
  assert.match(scene, /MINI_MEADOW_GRASS_TILE_URI/u)
  assert.match(grass, /Mini Meadow 16x16 Top-Down Nature Tileset, CC0-1\.0/u)
  assert.doesNotMatch(dpadCss, /#896563/iu)
})

test('Veyr dark Home skin keeps navigation, check-in copy and icon labels readable', () => {
  const skin = read('src/styles/veyrSkin.css')
  assert.match(skin, /\.home-page \.home-page-switch button,[\s\S]*color: var\(--veyr-text\) !important;/u)
  assert.match(skin, /\.home-page \.checkin-total-hero strong[\s\S]*color: var\(--veyr-highlight\) !important;/u)
  assert.match(skin, /\.home-page \.checkin-stamp-button,[\s\S]*color: var\(--veyr-text\) !important;/u)
  assert.match(skin, /\.home-page \.icon-label/u)
})


test('Home companion card uses cumulative days while the dedicated checkin page keeps streak stats', () => {
  const home = read('src/pages/HomePage.tsx')
  const checkin = read('src/pages/CheckinPage.tsx')
  assert.match(home, /<strong>\{checkinTotal\}<\/strong>/u)
  assert.match(home, /累计陪伴 \/ Days Together/u)
  assert.doesNotMatch(home, /computeStreak|streakDays|shiftDateKey/u)
  assert.match(checkin, /computeStreak/u)
  assert.match(checkin, /连续打卡 Streak/u)
})
