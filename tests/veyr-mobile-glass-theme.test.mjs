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
