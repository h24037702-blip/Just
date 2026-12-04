import assert from 'node:assert/strict'
import test from 'node:test'

import {
  applyAdultPlayRegexScripts,
  parseAdultPlayRegexImport,
} from '../src/lib/adultPlayRegex.ts'

const script = (patch = {}) => ({
  id: 'depth-test',
  name: 'depth test',
  findRegex: '/foo/gu',
  replaceString: 'bar',
  trimStrings: [],
  placement: [1],
  disabled: false,
  markdownOnly: false,
  promptOnly: false,
  runOnEdit: false,
  substituteRegex: 0,
  minDepth: 1,
  maxDepth: 2,
  ...patch,
})

test('Adult Playground regex honors SillyTavern-style min/max depth', () => {
  const scripts = [script()]
  assert.equal(applyAdultPlayRegexScripts('foo', scripts, 'user', 'prompt', { depth: 0 }), 'foo')
  assert.equal(applyAdultPlayRegexScripts('foo', scripts, 'user', 'prompt', { depth: 1 }), 'bar')
  assert.equal(applyAdultPlayRegexScripts('foo', scripts, 'user', 'display', { depth: 2 }), 'bar')
  assert.equal(applyAdultPlayRegexScripts('foo', scripts, 'user', 'prompt', { depth: 3 }), 'foo')
})

test('Adult Playground regex keeps placement and prompt/display targeting independent', () => {
  const promptOnly = script({ placement: [2], promptOnly: true, markdownOnly: false, minDepth: null, maxDepth: null })
  assert.equal(applyAdultPlayRegexScripts('foo', [promptOnly], 'assistant', 'prompt', { depth: 0 }), 'bar')
  assert.equal(applyAdultPlayRegexScripts('foo', [promptOnly], 'assistant', 'display', { depth: 0 }), 'foo')
  assert.equal(applyAdultPlayRegexScripts('foo', [promptOnly], 'user', 'prompt', { depth: 0 }), 'foo')
})

test('current SillyTavern placement 6 is preserved on import even though Adult Playground does not execute it', () => {
  const parsed = parseAdultPlayRegexImport(JSON.stringify([{
    id: 'reasoning',
    scriptName: 'reasoning-only',
    findRegex: '/foo/g',
    replaceString: 'bar',
    placement: [6],
    minDepth: 0,
    maxDepth: 4,
  }]))
  assert.equal(parsed.scripts.length, 1)
  assert.deepEqual(parsed.scripts[0].placement, [6])
  assert.equal(parsed.scripts[0].minDepth, 0)
  assert.equal(parsed.scripts[0].maxDepth, 4)
})

test('runOnEdit is honored when a caller explicitly marks an edit pass', () => {
  const noEdit = script({ minDepth: null, maxDepth: null, runOnEdit: false })
  const onEdit = script({ minDepth: null, maxDepth: null, runOnEdit: true })
  assert.equal(applyAdultPlayRegexScripts('foo', [noEdit], 'user', 'prompt', { depth: 0, isEdit: true }), 'foo')
  assert.equal(applyAdultPlayRegexScripts('foo', [onEdit], 'user', 'prompt', { depth: 0, isEdit: true }), 'bar')
})
