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
  assert.match(page, /GUIDE_SECTION_STORAGE_KEY/u)
  assert.match(page, /aria-label="使用手册目录"/u)
  assert.match(page, /veyr-guide-directory__grid/u)
  assert.match(page, /下一模块 →/u)
  const css = read('src/pages/UserGuidePage.css')
  assert.match(css, /min-height:100dvh/u)
  assert.match(css, /\.veyr-guide-directory/u)
  assert.match(css, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/u)

  for (const marker of ['工作流与外部规范','Veyr Voice V4','GitHub MCP','库读《A》《B》','Library + Web','累计记录','invalid_model','WORKER_RESOURCE_LIMIT']) {
    assert.ok(guide.includes(marker), `guide is missing ${marker}`)
  }
})
