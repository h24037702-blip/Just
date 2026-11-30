import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('H Input Decoder stays a shared conditional layer instead of rewriting user text', () => {
  const decoder = read('src/lib/hInputDecoder.ts')
  const app = read('src/App.tsx')
  assert.match(decoder, /shouldActivateHInputDecoder/u)
  assert.match(decoder, /buildHInputDecoderPrompt/u)
  assert.match(decoder, /Keep the raw text authoritative/u)
  assert.match(decoder, /2–4 short choices labeled A\/B\/C\/D/u)
  assert.match(decoder, /“都不是”/u)
  assert.match(decoder, /A user correction invalidates the mistaken interpretation/u)
  assert.match(app, /buildHInputDecoderPrompt\(content\)/u)
  assert.match(app, /\[systemPrompt, inputDecoderPrompt, memoInjectionBlock\]/u)
})

test('Decoder heuristics cover mixed Han/ASCII, short fragments and Pinyin-like runs', () => {
  const decoder = read('src/lib/hInputDecoder.ts')
  assert.match(decoder, /HAN_PATTERN/u)
  assert.match(decoder, /ASCII_RUN_PATTERN/u)
  assert.match(decoder, /SHORT_FRAGMENT_PATTERN/u)
  assert.match(decoder, /PINYIN_SIGNAL_PATTERN/u)
  assert.match(decoder, /asciiOnly/u)
  assert.match(decoder, /longRun/u)
})

test('Decoder configuration reserves confirmed, candidate and disabled pattern buckets', () => {
  const decoder = read('src/lib/hInputDecoder.ts')
  assert.match(decoder, /confirmedPatterns/u)
  assert.match(decoder, /candidatePatterns/u)
  assert.match(decoder, /disabledPatterns/u)
  assert.match(decoder, /CONFIRMED USER-SPECIFIC PATTERNS/u)
})
