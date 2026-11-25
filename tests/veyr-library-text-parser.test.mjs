import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { chunkTextDocument } from '../supabase/functions/_shared/library_text_chunker.ts'

const edge = readFileSync(new URL('../supabase/functions/veyr-library-parse/index.ts', import.meta.url), 'utf8')
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8')

test('plain text chunking is deterministic, bounded and ordered', () => {
  const text = Array.from({ length: 80 }, (_, i) => `段落 ${i}。这是用于测试的正文。`.repeat(12)).join('\n\n')
  const a = chunkTextDocument(text, { format: 'text', maxChars: 1200, minBreakChars: 700 })
  const b = chunkTextDocument(text, { format: 'text', maxChars: 1200, minBreakChars: 700 })
  assert.deepEqual(a, b)
  assert.ok(a.length > 1)
  for (let i = 0; i < a.length; i += 1) {
    assert.equal(a[i].chunkIndex, i)
    assert.ok(a[i].content.length <= 1200)
    assert.ok(a[i].endOffset > a[i].startOffset)
    if (i > 0) assert.ok(a[i].startOffset >= a[i - 1].endOffset)
  }
})

test('markdown chunks retain nearest heading metadata', () => {
  const text = '# 第一章\n\n' + '甲'.repeat(1500) + '\n\n## 第二节\n\n' + '乙'.repeat(1500)
  const chunks = chunkTextDocument(text, { format: 'markdown', maxChars: 1000, minBreakChars: 600 })
  assert.ok(chunks.some((chunk) => chunk.heading === '第一章'))
  assert.ok(chunks.some((chunk) => chunk.heading === '第二节'))
})

test('parser edge is resumable and idempotent by chunk index', () => {
  assert.match(edge, /next_chunk_index/)
  assert.match(edge, /completed_units/)
  assert.match(edge, /onConflict: 'user_id,file_id,chunk_index'/)
  assert.match(edge, /status: completed \? 'completed' : 'queued'/)
  assert.match(edge, /parse_status: completed \? 'ready' : 'partial'/)
})

test('unsupported parsers pause instead of corrupting the file', () => {
  assert.match(edge, /Parser \$\{parser \|\| 'unknown'\} is not implemented yet/)
  assert.match(edge, /status: 'paused'/)
  assert.match(edge, /retryable: false/)
})


test('parse function uses handler-level auth in Supabase config', () => {
  assert.match(config, /\[functions\.veyr-library-parse\][\s\S]*?verify_jwt = false/)
})
