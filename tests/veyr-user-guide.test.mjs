import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8')

test('foolproof guide is reachable from Page 3 and documents core recovery paths', () => {
  const app = read('src/App.tsx')
  const home = read('src/pages/HomePage.tsx')
  const layout = read('src/storage/homeLayout.ts')
  const page = read('src/pages/UserGuidePage.tsx')
  const guide = read('src/content/VEYR_FRONTEND_GUIDE.md')

  assert.match(app, /path="\/guide"/u)
  assert.match(home, /id: "guide", defaultEmoji: "📖", label: "使用手册", route: "\/guide"/u)
  assert.match(layout, /VEYR_HOME_LAYOUT_VERSION = 10/u)
  assert.match(layout, /'archive', 'events', 'diary', 'guide', 'voss-advice'/u)
  assert.match(layout, /hasGuide/u)
  assert.match(page, /VEYR_FRONTEND_GUIDE\.md\?raw/u)
  assert.match(page, /GUIDE_PAGE_STORAGE_KEY/u)
  assert.match(page, /第 \{pageIndex \+ 1\} \/ \{pages\.length\} 页/u)
  assert.match(page, /下一页 →/u)
  const css = read('src/pages/UserGuidePage.css')
  assert.match(css, /min-height:100dvh/u)
  assert.match(css, /\.veyr-guide-pager/u)

  for (const marker of ['微信读书','维尔自己','成人游戏','Explicit','Bright Data','未连接','401','情绪数值不动']) {
    assert.match(guide, new RegExp(marker, 'u'))
  }
})
