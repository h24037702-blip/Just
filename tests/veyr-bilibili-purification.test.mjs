import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyBilibiliPreferencesToArguments,
  normalizeBilibiliFilterList,
  purifyBilibiliToolResult,
} from '../src/lib/bilibiliPurification.ts'

const settings = {
  commentSort: 'time',
  commentBlockedKeywords: ['剧透', '吵架'],
  danmakuBlockedKeywords: ['刷屏', '引战'],
  blockedAccounts: ['BlockedUser', 'uid:12345'],
}

test('Bilibili filter lists normalize, deduplicate and keep explicit user entries', () => {
  assert.deepEqual(
    normalizeBilibiliFilterList('剧透\n 剧透 \nuid:123\nUser'),
    ['剧透', 'uid:123', 'User'],
  )
})

test('Bilibili comment default sort follows the saved preference without overriding explicit model intent', () => {
  assert.deepEqual(
    applyBilibiliPreferencesToArguments('bili_comments', { input: 'BV1' }, settings),
    { input: 'BV1', sort: 'time' },
  )
  assert.deepEqual(
    applyBilibiliPreferencesToArguments('bili_comments', { input: 'BV1', sort: 'hot' }, settings),
    { input: 'BV1', sort: 'hot' },
  )
})

test('Bilibili comment purification hard-deletes matching roots and matching nested replies', () => {
  const raw = JSON.stringify({
    total: 100,
    pinned: [
      { rpid: 'p1', user: 'Pinned', mid: 9, content: '正常置顶', replies: [] },
    ],
    comments: [
      {
        rpid: '1',
        user: 'GoodUser',
        mid: 1,
        content: '正常评论',
        replies: [
          { user: 'ChildGood', content: '正常回复', likes: 1 },
          { user: 'ChildBad', content: '这里有剧透', likes: 2 },
        ],
      },
      { rpid: '2', user: 'BlockedUser', mid: 2, content: '即使正文正常也删除', replies: [] },
      { rpid: '3', user: 'Another', mid: 12345, content: 'UID 命中也删除', replies: [] },
      { rpid: '4', user: 'Noise', mid: 4, content: '这里开始吵架', replies: [] },
    ],
    nextOffset: 'next',
  })
  const result = purifyBilibiliToolResult('bili_comments', raw, settings)
  const parsed = JSON.parse(result.text)
  assert.equal(result.changed, true)
  assert.equal(parsed.comments.length, 1)
  assert.equal(parsed.comments[0].user, 'GoodUser')
  assert.equal(parsed.comments[0].replies.length, 1)
  assert.equal(parsed.comments[0].replies[0].user, 'ChildGood')
  assert.equal(parsed.pinned.length, 1)
  assert.equal(parsed.nextOffset, 'next')
  assert.deepEqual(parsed.purification, {
    status: 'filtered',
    policy: 'hard-delete',
    removedComments: 3,
    removedReplies: 1,
    keptComments: 1,
    keptPinned: 1,
    partial: true,
    note: '命中的评论/回复已直接从结果删除；结果不足原请求数量时保持少量返回，不自动追加翻页。',
  })
})

test('Bilibili comment purification fails closed when configured filters cannot parse upstream structure', () => {
  const result = purifyBilibiliToolResult(
    'bili_comments',
    'BlockedUser 原始评论正文',
    settings,
  )
  assert.equal(result.changed, true)
  assert.match(result.warning ?? '', /隐藏未净化正文/u)
  assert.doesNotMatch(result.text, /BlockedUser 原始评论正文/u)
  const parsed = JSON.parse(result.text)
  assert.deepEqual(parsed.comments, [])
})

test('Bilibili danmaku purification removes matching lines without requesting replacements', () => {
  const raw = JSON.stringify({
    matched: 5,
    returned: 5,
    sampled: false,
    lines: [
      '[00:01] 正常',
      '[00:02] 刷屏刷屏',
      '[00:03] 继续看',
      '[00:04] 这里引战',
      '[00:05] 收尾',
    ],
  })
  const result = purifyBilibiliToolResult('bili_danmaku', raw, settings)
  const parsed = JSON.parse(result.text)
  assert.deepEqual(parsed.lines, ['[00:01] 正常', '[00:03] 继续看', '[00:05] 收尾'])
  assert.equal(parsed.returned, 3)
  assert.equal(parsed.matched, 5)
  assert.equal(parsed.purification.removedDanmaku, 2)
  assert.equal(parsed.purification.partial, true)
})

test('Bilibili non-comment non-danmaku tools pass through untouched', () => {
  const raw = '{"title":"video"}'
  assert.deepEqual(
    purifyBilibiliToolResult('bili_video_info', raw, settings),
    { text: raw, changed: false, warning: null },
  )
})
