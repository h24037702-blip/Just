import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Library Reader records the furthest displayed chunk through a model-hidden MCP tool', () => {
  const reader = read('src/pages/LibraryReaderPage.tsx')
  const mcp = read('src/lib/mcpTools.ts')

  assert.match(reader, /allow_beyond_progress: true/u)
  assert.match(reader, /highestDisplayedChunk/u)
  assert.match(reader, /library_reader_progress_mark/u)
  assert.match(reader, /max_chunk_index: highestDisplayedChunk/u)
  assert.match(reader, /Reader progress sync unavailable; local reading continues/u)

  assert.match(mcp, /HIDDEN_MCP_TOOL_NAMES/u)
  assert.match(mcp, /'library_reader_progress_mark'/u)
  assert.match(mcp, /!HIDDEN_MCP_TOOL_NAMES\.has\(tool\.function\.name\)/u)
})

test('Library MCP defaults search, read and neighbors to the persisted reader boundary', () => {
  const edge = read('supabase/functions/veyr-library-mcp/index.ts')

  assert.match(edge, /Reader progress 存在时[，,]library_search \/ library_read \/ library_neighbors 默认不得返回进度之后正文/u)
  assert.match(edge, /只有用户明确要求后文、结局、未读部分或全书搜索时，才传 allow_beyond_progress=true/u)
  assert.match(edge, /allow_beyond_progress: z\.boolean\(\)\.optional\(\).*默认 false/u)
  assert.match(edge, /readProgressForFiles/u)
  assert.match(edge, /withinReadingBoundary/u)

  const searchStart = edge.indexOf("server.registerTool('library_search'")
  const readStart = edge.indexOf("server.registerTool('library_read'")
  const neighborsStart = edge.indexOf("server.registerTool('library_neighbors'")
  assert.ok(searchStart >= 0 && readStart > searchStart && neighborsStart > readStart)

  const searchBlock = edge.slice(searchStart, readStart)
  assert.match(searchBlock, /const bypass = allow_beyond_progress === true/u)
  assert.match(searchBlock, /p_limit: bypass \? requestedLimit : 30/u)
  assert.match(searchBlock, /filter\(\(hit\) => withinReadingBoundary/u)
  assert.match(searchBlock, /boundedNeighbors/u)
  assert.match(searchBlock, /unavailable_fallback/u)

  const readBlock = edge.slice(readStart, neighborsStart)
  assert.match(readBlock, /start > maxReadable/u)
  assert.match(readBlock, /\.lte\('chunk_index', maxReadable\)/u)
  assert.match(readBlock, /spoiler_boundary/u)
  assert.match(readBlock, /explicit_bypass/u)
  assert.match(readBlock, /unavailable_fallback/u)

  const neighborsBlock = edge.slice(neighborsStart)
  assert.match(neighborsBlock, /select\('file_id,chunk_index'\)/u)
  assert.match(neighborsBlock, /Number\(anchor\.chunk_index\) > maxReadable/u)
  assert.match(neighborsBlock, /candidate\.chunk_index <= maxReadable/u)
})

test('missing progress stays fail-soft instead of disabling Library retrieval', () => {
  const edge = read('supabase/functions/veyr-library-mcp/index.ts')

  assert.match(edge, /isMissingReadingProgressError/u)
  assert.match(edge, /return \{ available: false, byFile: new Map\(\) \}/u)
  assert.match(edge, /!progress\.byFile\.has\(fileId\)/u)
  assert.match(edge, /如果某个文件没有可用 progress，保持原有普通检索/u)
})

test('reading progress is monotonic, bounded by parsed chunks and private to the owner', () => {
  const sql = read('supabase/migrations/20261216110000_veyr_library_spoiler_boundary.sql')

  assert.match(sql, /create table if not exists public\.veyr_library_reading_progress/u)
  assert.match(sql, /primary key \(user_id, file_id\)/u)
  assert.match(sql, /references public\.veyr_library_files\(user_id, id\)/u)
  assert.match(sql, /check \(max_chunk_index >= 0\)/u)
  assert.match(sql, /alter table public\.veyr_library_reading_progress enable row level security/u)
  assert.match(sql, /grant all on table public\.veyr_library_reading_progress to service_role/u)
  assert.match(sql, /select max\(c\.chunk_index\)/u)
  assert.match(sql, /bounded := least\(requested, available_max\)/u)
  assert.match(sql, /greatest\([\s\S]*veyr_library_reading_progress\.max_chunk_index[\s\S]*excluded\.max_chunk_index/u)
  assert.match(sql, /veyr_library_mark_reading_progress/u)
})
