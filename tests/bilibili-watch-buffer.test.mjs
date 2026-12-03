import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildBilibiliWatchBatch,
  formatWatchSecond,
  parseBilibiliDanmakuTranscript,
  parseBilibiliSubtitleTranscript,
  parseWatchSecond,
} from '../src/lib/bilibiliWatchBuffer.ts'

test('Bilibili transcript parser keeps timestamped subtitle cues', () => {
  const cues = parseBilibiliSubtitleTranscript([
    '{"title":"demo"}',
    '',
    '[00:01] 第一行',
    '[00:04] 第二行',
    '[01:02:03] 长视频字幕',
  ].join('\n'))

  assert.deepEqual(cues.map((cue) => [cue.second, cue.text]), [
    [1, '第一行'],
    [4, '第二行'],
    [3723, '长视频字幕'],
  ])
})

test('Bilibili danmaku lines can replace missing subtitles with the same timestamp parser', () => {
  const cues = parseBilibiliDanmakuTranscript(JSON.stringify({
    matched: 2,
    returned: 2,
    sampled: false,
    lines: ['[00:03] 第一条弹幕', '[00:09] 第二条弹幕'],
  }))

  assert.deepEqual(cues.map((cue) => [cue.second, cue.text]), [
    [3, '第一条弹幕'],
    [9, '第二条弹幕'],
  ])
})

test('Bilibili watch batches use a time window plus a character threshold', () => {
  const transcript = Array.from({ length: 80 }, (_, index) =>
    `[00:${String(index % 60).padStart(2, '0')}] 第${index}句字幕，持续说话。`,
  ).join('\n')
  const cues = parseBilibiliSubtitleTranscript(transcript)
  const batch = buildBilibiliWatchBatch(cues, 0)

  assert.ok(batch.toSecond >= 15)
  assert.ok(batch.toSecond <= 45)
  assert.ok(batch.charCount >= 1200)
  assert.ok(batch.charCount <= 1800)
  assert.ok(batch.cueCount > 1)
  assert.equal(batch.done, false)
})

test('watch time accepts mm:ss, hh:mm:ss and raw seconds', () => {
  assert.equal(parseWatchSecond('12:34'), 754)
  assert.equal(parseWatchSecond('01:02:03'), 3723)
  assert.equal(parseWatchSecond('90'), 90)
  assert.equal(formatWatchSecond(754), '12:34')
  assert.equal(formatWatchSecond(3723), '01:02:03')
})
