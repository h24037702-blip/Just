import assert from 'node:assert/strict'
import test from 'node:test'
import { parseChatGptMarkdownExport } from '../src/lib/chatgptArchiveParser.ts'

const userWrap = (text) =>
  `<table style="x"><tbody><tr><td style="y"><p style="z"><strong>${text}</strong></p></td></tr></tbody></table>`

test('ChatGPT Markdown Export parser preserves linear order without inventing metadata', async () => {
  const source = [
    '# Sample Thread',
    '',
    userWrap('第一问<br>第二行'),
    '',
    '第一条助手回答。',
    '',
    userWrap('连续用户消息 A'),
    '',
    userWrap('连续用户消息 B'),
    '',
    '最后一条助手回答。',
  ].join('\n')
  const blob = new Blob([source], { type: 'text/markdown' })
  Object.defineProperty(blob, 'name', { value: '2026-07-20_sample-thread.md' })

  const parsed = await parseChatGptMarkdownExport(blob)
  assert.equal(parsed.title, 'Sample Thread')
  assert.deepEqual(parsed.messages.map((message) => message.role), [
    'user', 'assistant', 'user', 'user', 'assistant',
  ])
  assert.equal(parsed.messages[0].content, '第一问\n第二行')
  assert.equal(parsed.messages.every((message) => message.created_at === null), true)
  assert.equal(parsed.messages.every((message) => message.branch_position === 0), true)
  for (let index = 1; index < parsed.messages.length; index += 1) {
    assert.equal(
      parsed.messages[index].external_parent_message_id,
      parsed.messages[index - 1].external_message_id,
    )
  }
  assert.equal(parsed.currentExternalMessageId, parsed.messages.at(-1).external_message_id)
  assert.match(parsed.conversationId, /^markdown-export:/u)
})
