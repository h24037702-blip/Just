import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Chat routes local PDF DOCX and EPUB through the existing Library promotion path', () => {
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(chat, /promoteChatAssetToLibrary/)
  assert.match(chat, /continueLibraryParse\(promoted\.parseJobId, 2\)/)
  assert.match(chat, /isLibraryDocumentFile/)
  assert.match(chat, /pendingLibraryDocuments/)
  assert.match(chat, /libraryFiles: pendingLibraryDocuments\.map/)
  assert.match(chat, /📚/)
})

test('Chat no longer advertises legacy DOC as a directly supported local document', () => {
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(chat, /isLegacyDocFile/)
  assert.match(chat, /当前资料库解析器支持 PDF \/ DOCX \/ EPUB/)
  assert.doesNotMatch(chat, /accept="[^"]*\.doc,/u)
  assert.doesNotMatch(chat, /accept="[^"]*application\/msword/u)
})

test('promoted local documents open Library tools by exact file id without read_chat_asset_text', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const directLibraryScope = Boolean\([\s\S]*turnLibraryFiles\.length > 0/u)
  assert.match(app, /【本轮本地文档已进入资料库】/)
  assert.match(app, /file_id=\$\{file\.fileId\}/)
  assert.match(app, /不要调用 read_chat_asset_text/)
})

test('regeneration preserves promoted Library document references', () => {
  const app = read('src/App.tsx')
  const types = read('src/types.ts')
  assert.match(types, /libraryFiles\?: Array<\{ fileId: string; fileName: string \}>/)
  assert.match(app, /libraryFiles: turnLibraryFiles/)
  assert.match(app, /libraryFiles: userMessage\.meta\?\.libraryFiles \?\? \[\]/)
})
