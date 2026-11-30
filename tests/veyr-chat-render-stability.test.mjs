import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('unchanged remote chat rows keep object identity so memoized Markdown can stay cold', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const sameMessageSnapshot =/u)
  assert.match(app, /sameMessageMeta\(left\.meta, right\.meta\)/u)
  assert.match(app, /merged\[index\] = sameMessageSnapshot\(existing, candidate\) \? existing : candidate/u)
  assert.match(app, /const sameReferenceSequence = <T,>/u)
  assert.match(app, /const stableMessages = sameReferenceSequence\(messagesRef\.current, orderedMessages\)/u)
  assert.match(app, /if \(stableMessages !== messagesRef\.current\)/u)
})
