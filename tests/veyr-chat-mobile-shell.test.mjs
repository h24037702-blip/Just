import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(new URL('../src/pages/ChatPage.css', import.meta.url), 'utf8')

test('mobile Chat keeps navigation and composer outside the scrolling message pane', () => {
  assert.match(css, /\.chat-header \{[\s\S]*?position: relative;[\s\S]*?flex: 0 0 auto;/u)
  assert.match(css, /\.chat-messages \{[\s\S]*?overflow-y: auto;[\s\S]*?touch-action: pan-y;/u)
  assert.match(css, /\.chat-composer \{[\s\S]*?position: relative;[\s\S]*?flex: 0 0 auto;/u)
  assert.match(css, /@media \(max-width: 768px\)[\s\S]*?\.chat-page \{[\s\S]*?height: 100%;[\s\S]*?min-height: 0;/u)
})
