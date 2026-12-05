import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8')

test('Adult Playground imports SillyTavern-style regex without touching ordinary Chat', () => {
  const page = read('src/pages/AdultPlaygroundPage.tsx')
  const regex = read('src/lib/adultPlayRegex.ts')
  const app = read('src/App.tsx')

  assert.match(page, /adult_regex_scripts/u)
  assert.match(page, /parseAdultPlayRegexImport/u)
  assert.match(page, /applyAdultPlayRegexScripts/u)
  assert.match(page, /酒馆 Regex/u)
  assert.match(page, /placement 1=玩家输入，2=AI 输出/u)
  assert.match(regex, /findRegex/u)
  assert.match(regex, /replaceString/u)
  assert.match(regex, /trimStrings/u)
  assert.match(regex, /promptOnly/u)
  assert.match(regex, /markdownOnly/u)
  assert.match(regex, /replace_file/u)
  assert.doesNotMatch(app, /adult_regex_scripts|adultPlayRegex/u)
})

test('Adult Playground regex keeps prompt/display ephemerality separated', () => {
  const page = read('src/pages/AdultPlaygroundPage.tsx')
  const regex = read('src/lib/adultPlayRegex.ts')

  assert.match(regex, /surface === 'prompt'/u)
  assert.match(regex, /surface === 'display'/u)
  assert.match(page, /'user', 'prompt'/u)
  assert.match(page, /'assistant', 'prompt'/u)
  assert.match(page, /'assistant', 'display'/u)
})

test('Adult Playground preserves raw narration storage while display regex stays ephemeral', () => {
  const page = read('src/pages/AdultPlaygroundPage.tsx')
  assert.match(page, /saveAdultPlayEventNarration\(user\.id, last\.id, narration\)/u)
  assert.match(page, /MarkdownRenderer content=\{applyAdultPlayRegexScripts\(event\.narration, regexScripts, 'assistant', 'display', \{ depth: adultPlayRegexDepth\(latestEventRound, event\.roundNo\) \}\)\}/u)
})
