import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Wiki UI exposes owner-scoped confirmed deletion without deleting referenced image assets', () => {
  const page = read('src/pages/WikiPage.tsx')
  const storage = read('src/storage/supabaseSync.ts')

  assert.match(page, /deleteWikiEntry/u)
  assert.match(page, /<ConfirmDialog/u)
  assert.match(page, /setPendingDelete\(selected\)/u)
  assert.match(page, /条目引用的图片仍保留在图像库中/u)

  assert.match(storage, /export const deleteWikiEntry = async/u)
  assert.match(storage, /\.from\('wiki_entries'\)[\s\S]*?\.delete\(\)[\s\S]*?\.eq\('id', entryId\)[\s\S]*?\.eq\('user_id', userId\)/u)
})
