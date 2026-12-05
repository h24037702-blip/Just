import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Library tags are additive metadata with indexed scoped retrieval', () => {
  const migration = read('supabase/migrations/20261201011000_veyr_library_tags_and_scope.sql')
  assert.match(migration, /add column if not exists tags text\[\]/u)
  assert.match(migration, /add column if not exists source_type text/u)
  assert.match(migration, /using gin \(tags\)/u)
  assert.match(migration, /veyr_library_search_hybrid_scoped/u)
  assert.match(migration, /f\.tags @> clean_tags/u)
  assert.match(migration, /f\.tags && clean_tags/u)
})

test('Library mobile shelf exposes one-tap tag edit, suggestions and filters', () => {
  const shelf = read('src/components/LibraryShelf.tsx')
  const stash = read('src/pages/StashPage.tsx')
  const css = read('src/pages/StashPage.css')
  assert.match(shelf, /保存标签/u)
  assert.match(shelf, /资料库标签筛选/u)
  assert.match(shelf, /toggleSuggestedTag/u)
  assert.match(shelf, /按来源类型筛选/u)
  assert.match(stash, /handleSaveLibraryOrganization/u)
  assert.match(stash, /onSaveOrganization/u)
  assert.match(css, /stash-library-tagstrip/u)
  assert.match(css, /-webkit-overflow-scrolling: touch/u)
  assert.match(css, /\.stash-library-file-search\s*\{[\s\S]*?flex:\s*0 0 auto;[\s\S]*?height:\s*40px;/u)
  assert.ok(
    css.lastIndexOf('flex: 0 0 auto;') > css.lastIndexOf('flex: 1 1 180px;'),
    'mobile Library search override must appear after the desktop flex-basis rule',
  )
})

test('Library MCP discovers tags cheaply and applies scope before retrieval', () => {
  const mcp = read('supabase/functions/veyr-library-mcp/index.ts')
  assert.match(mcp, /library_tags/u)
  assert.match(mcp, /tags: z\.array/u)
  assert.match(mcp, /source_type/u)
  assert.match(mcp, /veyr_library_search_hybrid_scoped/u)
})

test('Library source semantics distinguish original records from summaries and prompts', () => {
  const storage = read('src/storage/libraryFiles.ts')
  assert.match(storage, /original_chat/u)
  assert.match(storage, /memory_summary/u)
  assert.match(storage, /skill_prompt/u)
  assert.match(storage, /updateLibraryFileOrganization/u)
})
