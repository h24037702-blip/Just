import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('user-visible core surfaces no longer use legacy hamster branding', () => {
  const surfaces = [
    'src/pages/ExportPage.tsx',
    'src/pages/CheckinPage.tsx',
    'src/pages/StashPage.tsx',
    'src/pages/ChatPage.tsx',
    'src/pages/eventCollectionShared.ts',
  ]
  const source = surfaces.map(read).join('\n')
  assert.doesNotMatch(source, /仓鼠饲养日志|仓鼠观察日志|仓鼠的颊囊|仓鼠窝/u)
})

test('repository banner is the Veyr png and obsolete jpg is absent', () => {
  assert.equal(fs.existsSync('Banner.png'), true)
  assert.equal(fs.existsSync('Banner.jpg'), false)
})

test('legacy construction notes are archived under readable docs paths', () => {
  const rootGarbage = fs.readdirSync('.').filter((name) => name.startsWith('#U') && name.endsWith('.txt'))
  assert.deepEqual(rootGarbage, [])
  assert.equal(fs.existsSync('docs/legacy/2026-11-25-retrieval-foundation-notes.txt'), true)
  assert.equal(fs.existsSync('docs/legacy/2026-11-25-chat-v7-history.txt'), true)
})
