import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('transient chat document reader supports PDF DOCX and EPUB without Library promotion', () => {
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  assert.match(mcp, /openPdfDocument/)
  assert.match(mcp, /extractPdfPageText/)
  assert.match(mcp, /parseDocxDocument/)
  assert.match(mcp, /parseEpubDocument/)
  assert.match(mcp, /它们保持聊天附件生命周期，不会自动存入资料库/)
  assert.match(mcp, /format: 'pdf'/)
  assert.match(mcp, /format: docxLike \? 'docx' : 'epub'/)
  assert.doesNotMatch(mcp, /PDF\/EPUB\/DOCX 等请放进 Veyr 资料库后检索/)
})

test('PDF chat reader is paged and does not invoke an OCR model or Provider key', () => {
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  assert.match(mcp, /page_start: z\.number\(\)\.int\(\)\.min\(1\)/)
  assert.match(mcp, /max_pages: z\.number\(\)\.int\(\)\.min\(1\)\.max\(8\)/)
  assert.match(mcp, /createSignedUrl\(String\(row\.storage_path\), 10 \* 60\)/)
  assert.match(mcp, /本地聊天直读不调用额外 OCR 模型/)
})

test('Chat picker advertises only document formats the transient reader supports', () => {
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(chat, /\.pdf,\.docx,\.epub/)
  assert.doesNotMatch(chat, /accept="[^"]*\.doc,/u)
  assert.doesNotMatch(chat, /accept="[^"]*application\/msword/u)
})
