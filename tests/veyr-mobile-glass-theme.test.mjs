import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(new URL('../src/styles/ui.css', import.meta.url), 'utf8')

test('mobile glass surfaces keep the Veyr dark palette', () => {
  const mobile = css.match(/@media \(max-width: 560px\) \{([\s\S]*?)\n\}/u)
  assert.ok(mobile, 'mobile UI media query must exist')
  assert.match(mobile[1], /background:\s*var\(--glass-bg\)/u)
  assert.match(mobile[1], /background:\s*var\(--surface-2\)/u)
  assert.doesNotMatch(mobile[1], /rgba\(255,\s*255,\s*255/u)
})

const drawerCss = readFileSync(new URL('../src/components/SessionsDrawer.css', import.meta.url), 'utf8')

test('sessions drawer is permanently locked to the low-stimulation dark palette', () => {
  assert.match(drawerCss, /\.drawer-scrim[\s\S]*background:\s*rgba\(8,\s*7,\s*15/u)
  assert.match(drawerCss, /\.sessions-drawer[\s\S]*background:\s*rgba\(26,\s*24,\s*48/u)
  assert.match(drawerCss, /\.session-row[\s\S]*background:\s*var\(--surface\)/u)
  assert.match(drawerCss, /\.sessions-drawer--pixel[\s\S]*#1a1830/u)
  assert.doesNotMatch(drawerCss, /rgba\(255,\s*255,\s*255/iu)
  assert.doesNotMatch(drawerCss, /#fff(?:fff|df9|bf5)?\b/iu)
  assert.doesNotMatch(drawerCss, /#fdf4e8|#f6d7d4|#efc2bc/iu)
})
