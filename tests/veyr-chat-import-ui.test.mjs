import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const page = readFileSync(new URL('../src/pages/ExportPage.tsx', import.meta.url), 'utf8')

test('data migration page scans before importing and never uploads raw ChatGPT export files to library storage', () => {
  assert.match(page, /scanVeyrChatGptArchive/)
  assert.match(page, /importSelectedVeyrConversations/)
  assert.match(page, /扫描可导入会话/)
  assert.equal(page.includes('text/markdown,.md'), true)
  assert.match(page, /单线程 Markdown/)
  assert.match(page, /导入选中的/)
  assert.doesNotMatch(page, /veyr-library-files|storage\.from\(['"]veyr-library/)
})

test('high-confidence candidates are preselected but user keeps final control', () => {
  assert.match(page, /candidate\.score >= 100/)
  assert.match(page, /toggleChatImportCandidate/)
  assert.match(page, /checked=\{selectedChatImports\.has/)
})

test('Markdown Export parser uses the observed user-table wrapper and keeps missing metadata null', () => {
  const parser = readFileSync(new URL('../src/lib/chatgptArchiveParser.ts', import.meta.url), 'utf8')
  const importer = readFileSync(new URL('../src/lib/chatgptArchiveImport.ts', import.meta.url), 'utf8')
  assert.match(parser, /MARKDOWN_USER_WRAPPER_RE/u)
  assert.match(parser, /parseChatGptMarkdownExport/u)
  assert.match(parser, /created_at: null/u)
  assert.match(parser, /branch_position: 0/u)
  assert.match(importer, /veyr-chatgpt-markdown-import-v1/u)
})
