import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../supabase/functions/hamster-mcp/index.ts', import.meta.url), 'utf8')

test('native dice tool uses runtime crypto instead of a model or Math.random', () => {
  assert.match(source, /registerTool\('roll_dice'/u)
  assert.match(source, /crypto\.getRandomValues/u)
  assert.doesNotMatch(source, /Math\.random/u)
  assert.match(source, /random_source: 'crypto\.getRandomValues'/u)
})

test('dice expressions support pools, keep-high or keep-low, modifiers and bounded repeats', () => {
  assert.match(source, /2d20kh1\+5/u)
  assert.match(source, /4d6kl3-2/u)
  assert.match(source, /keepMode: 'high' \| 'low' \| null/u)
  assert.match(source, /repeat: z\.number\(\)\.int\(\)\.min\(1\)\.max\(20\)/u)
  assert.match(source, /count > 100/u)
  assert.match(source, /sides > 1_000_000/u)
})
