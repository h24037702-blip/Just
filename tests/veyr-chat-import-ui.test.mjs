import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const page = readFileSync(new URL('../src/pages/ExportPage.tsx', import.meta.url), 'utf8')

test('data migration page scans before importing and never uploads raw ChatGPT JSON to library storage', () => {
  assert.match(page, /scanVeyrChatGptArchive/)
  assert.match(page, /importSelectedVeyrConversations/)
  assert.match(page, /扫描维尔候选会话/)
  assert.match(page, /导入选中的/)
  assert.doesNotMatch(page, /veyr-library-files|storage\.from\(['\"]veyr-library/)
})

test('high-confidence candidates are preselected but user keeps final control', () => {
  assert.match(page, /candidate\.score >= 100/)
  assert.match(page, /toggleChatImportCandidate/)
  assert.match(page, /checked=\{selectedChatImports\.has/)
})
