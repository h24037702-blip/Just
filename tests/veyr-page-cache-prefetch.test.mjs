import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Home prefetches high-frequency lazy surfaces before navigation', () => {
  const home = read('src/pages/HomePage.tsx')
  for (const route of ['/wiki','/search','/images','/draw','/improve','/prompts','/novels']) {
    assert.match(home, new RegExp(`"${route}"`, 'u'))
  }
  assert.match(home, /onPointerEnter=\{\(\) => prefetchAppRoute\(icon\.route\)\}/u)
  assert.match(home, /onFocus=\{\(\) => prefetchAppRoute\(icon\.route\)\}/u)
})

test('Wiki revisits reuse a short module cache while refreshing in the background', () => {
  const wiki = read('src/pages/WikiPage.tsx')
  assert.match(wiki, /WIKI_PAGE_CACHE_TTL_MS = 45_000/u)
  assert.match(wiki, /initialCache = useRef\(readWikiPageCache\(\)\)\.current/u)
  assert.match(wiki, /refresh\(initialCache === null\)/u)
})

test('Image Library uses stale-while-revalidate cache and invalidates it on mutation', () => {
  const images = read('src/pages/ImageLibraryPage.tsx')
  assert.match(images, /IMAGE_LIBRARY_CACHE_TTL_MS = 45_000/u)
  assert.match(images, /readImageLibraryCache\(source\)/u)
  assert.match(images, /imageLibraryCache\.set\(source/u)
  assert.match(images, /clearImageLibraryCache\(\)/u)
})
