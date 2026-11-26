import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Search and Library Reader provide direct cross-navigation without new backend work', () => {
  const search = read('src/pages/SearchPage.tsx')
  const reader = read('src/pages/LibraryReaderPage.tsx')
  assert.match(search, /navigate\('\/stash'\)/u)
  assert.match(reader, /navigate\('\/search'\)/u)
  assert.match(reader, /navigate\('\/stash'\)/u)
})

test('mobile product controls keep finger-sized touch targets', () => {
  const searchCss = read('src/pages/SearchPage.css')
  const readerCss = read('src/pages/LibraryReaderPage.css')
  const homeCss = read('src/pages/HomePage.css')
  assert.match(searchCss, /min-height:44px/u)
  assert.match(readerCss, /min-height:44px/u)
  assert.match(homeCss, /min-height: 48px/u)
})
