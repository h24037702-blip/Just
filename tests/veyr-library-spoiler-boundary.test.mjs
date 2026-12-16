import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  applyLibrarySpoilerIntentPolicy,
  filterLibrarySpoilerResult,
  hasExplicitLibrarySpoilerOverrideIntent,
  noteLibraryReaderVisibleChunk,
  readLibrarySpoilerMaxChunk,
  LIBRARY_READER_PROGRESS_PREFIX,
  LIBRARY_SPOILER_MAX_PREFIX,
  prepareLibrarySpoilerCall,
} from '../src/lib/librarySpoilerBoundary.ts'

const read = (path) => readFileSync(path, 'utf8')
const progress = (limits) => (fileId) => Object.hasOwn(limits, fileId) ? limits[fileId] : null

test('Library spoiler override requires explicit later/full-book/spoiler wording', () => {
  assert.equal(hasExplicitLibrarySpoilerOverrideIntent('帮我搜一下这本书里提到的雨'), false)
  assert.equal(hasExplicitLibrarySpoilerOverrideIntent('可以剧透，帮我查后面的内容'), true)
  assert.equal(hasExplicitLibrarySpoilerOverrideIntent('全书搜索一下这个名字'), true)
  assert.equal(hasExplicitLibrarySpoilerOverrideIntent('忽略阅读进度，查完整本'), true)
  assert.equal(hasExplicitLibrarySpoilerOverrideIntent('后文也看'), true)
  assert.equal(hasExplicitLibrarySpoilerOverrideIntent('结局是什么'), true)
  assert.equal(hasExplicitLibrarySpoilerOverrideIntent('不要剧透，别查后文'), false)

  const stripped = JSON.parse(applyLibrarySpoilerIntentPolicy(
    'library_search',
    '{"query":"雨","allow_spoilers":true}',
    '搜一下我读过的部分',
  ))
  assert.equal(Object.hasOwn(stripped, 'allow_spoilers'), false)

  const allowed = JSON.parse(applyLibrarySpoilerIntentPolicy(
    'library_search',
    '{"query":"雨"}',
    '可以剧透，全书搜索',
  ))
  assert.equal(allowed.allow_spoilers, true)
})

test('new exact Reader ceiling replaces the legacy page-start approximation without widening a short page', () => {
  const values = new Map()
  const localStorage = {
    get length() { return values.size },
    key(index) { return [...values.keys()][index] ?? null },
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) },
  }
  const previousWindow = globalThis.window
  globalThis.window = { localStorage }
  try {
    localStorage.setItem(`${LIBRARY_READER_PROGRESS_PREFIX}book1`, '95')
    assert.equal(readLibrarySpoilerMaxChunk('book1'), 106)
    assert.equal(noteLibraryReaderVisibleChunk('book1', 99), 99)
    assert.equal(localStorage.getItem(`${LIBRARY_SPOILER_MAX_PREFIX}book1`), '99')
    assert.equal(readLibrarySpoilerMaxChunk('book1'), 99)
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
})

test('Library read clamps at the furthest visible Reader chunk and blocks a start beyond it', () => {
  const lookup = progress({ book1: 17 })
  const clamped = prepareLibrarySpoilerCall(
    'library_read',
    { file_id: 'book1', start_chunk: 12, limit: 12 },
    lookup,
  )
  assert.equal(clamped.blockedText, null)
  assert.equal(clamped.arguments.limit, 6)
  assert.equal(clamped.maxChunk, 17)

  const blocked = prepareLibrarySpoilerCall(
    'library_read',
    { file_id: 'book1', start_chunk: 18, limit: 12 },
    lookup,
  )
  assert.match(blocked.blockedText ?? '', /超过 Reader 已读进度/u)
})

test('Library exact find is fail-closed when a progress boundary exists', () => {
  const blocked = prepareLibrarySpoilerCall(
    'library_find_in_file',
    { file_id: 'book1', needle: '凶手' },
    progress({ book1: 8 }),
  )
  assert.match(blocked.blockedText ?? '', /全文精确定位/u)

  const unrestricted = prepareLibrarySpoilerCall(
    'library_find_in_file',
    { file_id: 'book2', needle: '凶手' },
    progress({}),
  )
  assert.equal(unrestricted.blockedText, null)
})

test('Library search removes unread hits and unread neighbors before model context', () => {
  const raw = JSON.stringify({
    retrieval: 'hybrid',
    results: [
      {
        chunk_id: 'a',
        file_id: 'book1',
        chunk_index: 4,
        content: '已读正文',
        neighbors: [
          { chunk_id: 'a0', file_id: 'book1', chunk_index: 3, content: '已读邻居' },
          { chunk_id: 'a1', file_id: 'book1', chunk_index: 6, content: '未读邻居' },
        ],
      },
      {
        chunk_id: 'b',
        file_id: 'book1',
        chunk_index: 9,
        content: '未读命中',
        neighbors: [],
      },
      {
        chunk_id: 'c',
        file_id: 'file-without-progress',
        chunk_index: 99,
        content: '没有 progress 时保持旧行为',
        neighbors: [],
      },
    ],
  })
  const prepared = prepareLibrarySpoilerCall('library_search', { query: 'x' }, progress({ book1: 5 }))
  const filtered = JSON.parse(filterLibrarySpoilerResult(
    'library_search',
    raw,
    prepared,
    progress({ book1: 5 }),
  ))
  assert.deepEqual(filtered.results.map((row) => row.chunk_id), ['a', 'c'])
  assert.deepEqual(filtered.results[0].neighbors.map((row) => row.chunk_id), ['a0'])
  assert.equal(filtered.spoiler_boundary.removed_hits, 1)
  assert.equal(filtered.spoiler_boundary.removed_neighbors, 1)
})

test('Library read and neighbor results keep the established output shapes while clipping unread chunks', () => {
  const lookup = progress({ book1: 5 })
  const prepared = prepareLibrarySpoilerCall(
    'library_read',
    { file_id: 'book1', start_chunk: 4, limit: 12 },
    lookup,
  )
  const readResult = JSON.parse(filterLibrarySpoilerResult(
    'library_read',
    JSON.stringify({
      file: { id: 'book1', file_name: 'book' },
      chunks: [
        { chunk_index: 4, content: 'a' },
        { chunk_index: 5, content: 'b' },
        { chunk_index: 6, content: 'spoiler' },
      ],
      next_chunk: 7,
    }),
    prepared,
    lookup,
  ))
  assert.deepEqual(readResult.chunks.map((row) => row.chunk_index), [4, 5])
  assert.equal(readResult.next_chunk, null)

  const neighborsPrepared = prepareLibrarySpoilerCall('library_neighbors', { chunk_id: 'anchor' }, lookup)
  const neighborResult = JSON.parse(filterLibrarySpoilerResult(
    'library_neighbors',
    JSON.stringify([
      { file_id: 'book1', chunk_index: 4, content: 'a' },
      { file_id: 'book1', chunk_index: 6, content: 'spoiler' },
    ]),
    neighborsPrepared,
    lookup,
  ))
  assert.ok(Array.isArray(neighborResult))
  assert.deepEqual(neighborResult.map((row) => row.chunk_index), [4])
})

test('progress missing and explicit spoiler override both retain the old retrieval behavior', () => {
  const raw = JSON.stringify({
    results: [{ file_id: 'book1', chunk_index: 500, content: 'later' }],
  })
  const noProgress = prepareLibrarySpoilerCall('library_search', { query: 'x' }, progress({}))
  assert.equal(filterLibrarySpoilerResult('library_search', raw, noProgress, progress({})), raw)

  const untrustedOverride = prepareLibrarySpoilerCall(
    'library_search',
    { query: 'x', allow_spoilers: true },
    progress({ book1: 1 }),
  )
  assert.equal(untrustedOverride.allowSpoilers, false)

  const override = prepareLibrarySpoilerCall(
    'library_search',
    { query: 'x', allow_spoilers: true },
    progress({ book1: 1 }),
    true,
  )
  assert.equal(override.allowSpoilers, true)
  assert.equal(filterLibrarySpoilerResult('library_search', raw, override, progress({ book1: 1 })), raw)
})

test('Chat, MCP schema and Reader are wired to the same spoiler boundary', () => {
  const app = read('src/App.tsx')
  const mcp = read('src/lib/mcpTools.ts')
  const reader = read('src/pages/LibraryReaderPage.tsx')
  const helper = read('src/lib/librarySpoilerBoundary.ts')

  assert.match(app, /applyLibrarySpoilerIntentPolicy/u)
  assert.match(app, /isLibrarySpoilerSensitiveTool\(name\)/u)
  assert.match(mcp, /prepareLibrarySpoilerCall/u)
  assert.match(mcp, /filterLibrarySpoilerResult/u)
  assert.match(mcp, /augmentLibrarySpoilerToolSchema/u)
  assert.match(mcp, /allowLibrarySpoilers/u)
  assert.match(reader, /noteLibraryReaderVisibleChunk/u)
  assert.match(reader, /allow_spoilers: true/u)
  assert.match(helper, /legacyStart === null/u)
  assert.match(helper, /allow_spoilers/u)
})
