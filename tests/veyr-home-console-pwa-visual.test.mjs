import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Veyr home keeps an inhabited dark texture and a PWA install door', () => {
  const home = read('src/pages/HomePage.tsx')
  const skin = read('src/styles/veyrSkin.css')
  const manifest = read('public/manifest.webmanifest')
  const sw = read('public/sw.js')

  assert.match(home, /beforeinstallprompt/u)
  assert.match(home, /appinstalled/u)
  assert.match(home, />\s*安装\s*<\/button>/u)
  assert.match(home, /安装应用/u)
  assert.match(skin, /Veyr console \+ home final surface guard 2026-12-04/u)
  assert.match(skin, /radial-gradient\(circle at 1px 1px/u)
  assert.match(skin, /repeating-radial-gradient\(ellipse at 88% 10%/u)
  assert.match(skin, /\.home-page \.icon-emoji[\s\S]*?rgba\(168,139,98,.30\)/u)
  const homeCss = read('src/pages/HomePage.css')
  assert.match(homeCss, /\.home-page:not\(\.home-page--settings\) \.phone-shell[\s\S]*?height: auto;[\s\S]*?max-height: none;/u)
  assert.match(homeCss, /\.home-page:not\(\.home-page--settings\) \.home-page__content[\s\S]*?overflow: visible;/u)
  assert.match(skin, /rgba\(181,145,104,.17\)/u)
  assert.match(manifest, /"display": "standalone"/u)
  assert.match(sw, /veyr-app-shell-v18/u)
  assert.match(sw, /veyr-runtime-v18/u)
  assert.match(sw, /LOW_DATA_REVALIDATE_MS = 24 \* 60 \* 60 \* 1000/u)
  assert.match(sw, /VEYR_CHECK_APP_UPDATE/u)
  assert.match(sw, /LAST_NAVIGATION_CHECK_URL/u)
  assert.match(sw, /Always revalidate the HTML shell on navigation/u)
  assert.doesNotMatch(sw, /if \\(lowDataMode && cachedShell\\)/u)
})

test('Veyr console final guard covers legacy status cards and controls', () => {
  const skin = read('src/styles/veyrSkin.css')

  assert.match(skin, /\.veyr-console-page \.veyr-status-card,/u)
  assert.match(skin, /\.veyr-console-page \.veyr-status-card--agent/u)
  assert.match(skin, /\.veyr-console-page \.veyr-status-card__icon/u)
  assert.match(skin, /\.veyr-console-page \.veyr-cli-runtime__btn/u)
  assert.match(skin, /\.veyr-console-page \.veyr-toggle\.enabled/u)
  assert.match(skin, /\.veyr-console-page \.veyr-template-item\.active/u)
  assert.match(skin, /\.veyr-console-page \.veyr-command-status\.failed/u)
})
