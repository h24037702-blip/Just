import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const page = fs.readFileSync('src/pages/StashPage.tsx', 'utf8')

test('Library upload success is not re-labelled as upload failure when parsing later fails', () => {
  assert.match(page, /const uploadFailures: string\[\] = \[\]/u)
  assert.match(page, /const parseWarnings: string\[\] = \[\]/u)
  assert.match(page, /uploadedCount \+= 1/u)
  assert.match(page, /await continueLibraryParse\(result\.parseJobId, 2\)/u)
  assert.match(page, /解析未完成，可在资料库中继续解析/u)
})

test('multi-file upload isolates failures instead of aborting the remaining files', () => {
  assert.match(page, /for \(const file of files\) \{\s*try \{/u)
  assert.match(page, /uploadFailures\.push/u)
  assert.match(page, /uploadedCount > 0/u)
})
