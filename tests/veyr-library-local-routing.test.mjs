import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Library direct words keep narrow boundaries and bare ordinals never activate custom routing', () => {
  const search = read('src/lib/searchRouting.ts')
  const routing = read('src/lib/libraryLocalRouting.ts')
  assert.match(search, /库读\(\?=\$\|\\s\|\[《/u)
  assert.match(search, /库读自建章\(\?=\$\|\\s\|\[《/u)
  assert.match(routing, /自建章\(\?=\$\|\\s\)/u)
  assert.match(routing, /shouldTryLocalLibraryScope = \(text: string\) =>\n  isCustomLibrarySectionPhrase\(text\) \|\| isLibraryBookSequencePhrase\(text\)/u)
  assert.doesNotMatch(routing, /shouldTryLocalLibraryScope = .*isLibraryOrdinalPhrase/u)
  assert.match(routing, /书\\s\*\(\[0-9一二两三四五六七八九十百\]\+\)\(\?=\\s\)/u)
})

test('Library recent-use cache and custom-section cache are separate turn-scoped in-memory state', () => {
  const routing = read('src/lib/libraryLocalRouting.ts')
  const app = read('src/App.tsx')
  assert.match(routing, /LIBRARY_RECENT_TTL_TURNS = 3/u)
  assert.match(routing, /sessionTurnCounters = new Map/u)
  assert.match(routing, /conversationSnapshots = new Map/u)
  assert.match(routing, /libraryExpiresAfterTurn/u)
  assert.match(routing, /customSection: StoredCustomSectionCache/u)
  assert.match(routing, /beginLibraryConversationTurn/u)
  assert.match(routing, /noteLibraryConversationUse/u)
  assert.match(routing, /noteCustomLibrarySectionUse/u)
  assert.match(routing, /noteLibraryFileSelectionUse/u)
  assert.match(routing, /selectedFilesExpiresAfterTurn/u)
  assert.match(app, /cachedLibraryContinuation/u)
  assert.match(app, /SEARCH_SOURCE_TOOL_NAMES\.library\.has\(call\.name\)/u)
  assert.match(app, /resolveCustomLibraryReadCache/u)
})

test('Book sequence follows current shelf order and preserves its required trailing space at send time', () => {
  const shelf = read('src/components/LibraryShelf.tsx')
  const storage = read('src/storage/libraryFiles.ts')
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(storage, /created_at,updated_at/u)
  assert.match(storage, /order\('created_at', \{ ascending: true \}\)/u)
  assert.match(shelf, /numberedView/u)
  assert.match(shelf, /sequenceById/u)
  assert.match(shelf, /显示序号/u)
  assert.match(shelf, /stash-library-file__sequence/u)
  assert.match(chat, /preserveLibrarySequenceTrailingSpace/u)
  assert.match(chat, /outgoingText/u)
})

test('Library shelf keeps batch tags and view pagination', () => {
  const shelf = read('src/components/LibraryShelf.tsx')
  const storage = read('src/storage/libraryFiles.ts')
  assert.match(shelf, /编辑标签 \/ 来源/u)
  assert.match(shelf, /批量管理/u)
  assert.match(shelf, /批量添加/u)
  assert.match(shelf, /批量移除/u)
  assert.match(shelf, /PAGE_SIZES = \[12, 24, 48\]/u)
  assert.match(shelf, /搜书名 \/ 标签/u)
  assert.match(storage, /updateLibraryFileTagsBatch/u)
})


test('explicit Library book selection narrows tool schemas and blocks whole-shelf discovery', () => {
  const routing = read('src/lib/libraryLocalRouting.ts')
  const app = read('src/App.tsx')
  assert.match(routing, /extractExplicitLibraryBookNames/u)
  assert.match(routing, /《\(\[\^》\]\{1,200\}\)》/u)
  assert.match(routing, /scopeLibraryToolsToFiles/u)
  assert.match(routing, /library_list', 'library_tags', 'library_neighbors'/u)
  assert.match(routing, /enum: ids/u)
  assert.match(routing, /required: \[\.\.\.new Set\(\[\.\.\.required, 'file_id'\]\)\]/u)
  assert.match(routing, /validateScopedLibraryToolArguments/u)
  assert.match(app, /const scopedLibraryFiles: LocalLibrarySelectedFile\[\]/u)
  assert.match(app, /scopeLibraryToolsToFiles\(/u)
  assert.match(app, /validateScopedLibraryToolArguments\(/u)
  assert.match(app, /noteLibraryFileSelectionUse\(currentLibraryStateKey, scopedLibraryFiles\)/u)
})

test('bare 库读 keeps full-library discovery while quoted titles fail closed when unresolved', () => {
  const routing = read('src/lib/libraryLocalRouting.ts')
  const app = read('src/App.tsx')
  assert.match(routing, /if \(!scopeRequested\) return tools/u)
  assert.match(routing, /if \(ids.length === 0\) \{\s*return tools\.filter\(\(tool\) => !tool\.function\.name\.startsWith\('library_'\)\)/u)
  assert.match(app, /explicitLibraryTitleScopeRequested/u)
  assert.match(app, /libraryFileScopeLocked/u)
  assert.match(app, /本轮资料库文件范围已锁定/u)
})


test('Library book scope distinguishes bare discovery, named books, and custom-section narrowing', () => {
  const routing = read('src/lib/libraryLocalRouting.ts')
  const app = read('src/App.tsx')

  assert.match(routing, /extractExplicitLibraryBookNames/u)
  assert.match(routing, /matchAll\(\/《\(\[\^》\]\{1,200\}\)》\/gu\)/u)
  assert.match(routing, /resolveLocalLibraryFileSelection/u)
  assert.match(routing, /scopeLibraryToolsToFiles/u)
  assert.match(routing, /hiddenWhenScoped = new Set\(\['library_list', 'library_tags', 'library_neighbors'\]\)/u)
  assert.match(routing, /enum: ids/u)
  assert.match(routing, /required: \[\.\.\.new Set\(\[\.\.\.required, 'file_id'\]\)\]/u)
  assert.match(routing, /validateScopedLibraryToolArguments/u)

  assert.match(app, /const localLibraryFileSelection = librarySourceRequested/u)
  assert.match(app, /const scopedLibraryFiles: LocalLibrarySelectedFile\[\]/u)
  assert.match(app, /scopeLibraryToolsToFiles\([\s\S]*?scopedLibraryFiles,[\s\S]*?libraryFileScopeLocked/u)
  assert.match(app, /validateScopedLibraryToolArguments\([\s\S]*?scopedLibraryFiles,[\s\S]*?libraryFileScopeLocked/u)
  assert.match(app, /本轮资料库文件范围已锁定为/u)
})

test('Library book scope survives short continuation turns and bare 库读 clears an older book lock', () => {
  const routing = read('src/lib/libraryLocalRouting.ts')
  const app = read('src/App.tsx')

  assert.match(routing, /selectedFiles: LocalLibrarySelectedFile\[\]/u)
  assert.match(routing, /selectedFilesExpiresAfterTurn/u)
  assert.match(routing, /noteLibraryFileSelectionUse/u)
  assert.match(app, /cachedLibraryContinuation[\s\S]*?libraryConversationState\.selectedFiles/u)
  assert.match(app, /Bare 库读 intentionally writes an empty selection/u)
  assert.match(app, /noteLibraryFileSelectionUse\(currentLibraryStateKey, scopedLibraryFiles\)/u)
})
