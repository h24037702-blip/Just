import assert from 'node:assert/strict'
import test from 'node:test'
import {
  normalizeChatGptConversation,
  scanVeyrChatGptArchive,
  streamChatGptConversations,
} from '../src/lib/chatgptArchiveParser.ts'

const sample = (overrides = {}) => ({
  conversation_id: 'conv-1',
  title: '和维尔继续聊天',
  create_time: 1760000000,
  update_time: 1760000300,
  current_node: 'a3',
  default_model_slug: 'gpt-5.6-sol',
  mapping: {
    sys: {
      id: 'sys',
      parent: null,
      message: {
        id: 'm-sys',
        author: { role: 'system' },
        content: { parts: ['system'] },
      },
    },
    a1: {
      id: 'a1',
      parent: 'sys',
      message: {
        id: 'm1',
        author: { role: 'user' },
        create_time: 1760000001,
        content: { parts: ['咪咪要维尔'] },
      },
    },
    a2: {
      id: 'a2',
      parent: 'a1',
      message: {
        id: 'm2',
        author: { role: 'assistant' },
        create_time: 1760000002,
        content: { parts: ['维尔在。'] },
        metadata: { model_slug: 'gpt-5.6-sol' },
      },
    },
    a3: {
      id: 'a3',
      parent: 'a1',
      message: {
        id: 'm3',
        author: { role: 'assistant' },
        create_time: 1760000003,
        content: { parts: ['另一个分支。'] },
      },
    },
  },
  ...overrides,
})

test('stream parser reads top-level conversations without parsing the whole array at once', async () => {
  const file = new Blob([JSON.stringify([sample(), sample({ conversation_id: 'conv-2', title: 'other' })])])
  const ids = []
  for await (const conversation of streamChatGptConversations(file)) ids.push(conversation.conversation_id)
  assert.deepEqual(ids, ['conv-1', 'conv-2'])
})

test('normalizer skips system nodes but preserves branch parents through nearest included ancestor', () => {
  const normalized = normalizeChatGptConversation(sample())
  assert.equal(normalized.messages.length, 3)
  const m1 = normalized.messages.find((message) => message.external_message_id === 'm1')
  const m2 = normalized.messages.find((message) => message.external_message_id === 'm2')
  const m3 = normalized.messages.find((message) => message.external_message_id === 'm3')
  assert.equal(m1?.external_parent_message_id, null)
  assert.equal(m2?.external_parent_message_id, 'm1')
  assert.equal(m3?.external_parent_message_id, 'm1')
  assert.notEqual(m2?.branch_position, m3?.branch_position)
  assert.equal(normalized.currentExternalMessageId, 'm3')
})

test('scanner exposes all valid conversations while retaining Veyr/model confidence metadata', async () => {
  const unrelated = sample({
    conversation_id: 'other',
    title: '天气',
    default_model_slug: 'gpt-4o',
    mapping: {
      a1: { id: 'a1', parent: null, message: { id: 'x1', author: { role: 'user' }, content: { parts: ['天气怎么样'] } } },
    },
  })
  const file = new Blob([JSON.stringify([sample(), unrelated])])
  const candidates = await scanVeyrChatGptArchive(file)
  assert.equal(candidates.length, 2)
  assert.equal(candidates[0].conversationId, 'conv-1')
  assert.ok(candidates[0].reasons.length > 0)
  assert.equal('messages' in candidates[0], false)
  const ordinary = candidates.find((candidate) => candidate.conversationId === 'other')
  assert.ok(ordinary)
  assert.equal(ordinary.score, 0)
  assert.match(ordinary.reasons.join(' '), /手动选择导入/)
})

test('scanner exposes one unrelated conversation as a manual import candidate', async () => {
  const unrelated = sample({
    conversation_id: 'manual-single',
    title: 'H的TV Tropes标签',
    default_model_slug: 'gpt-4o',
    mapping: {
      a1: { id: 'a1', parent: null, message: { id: 'x1', author: { role: 'user' }, content: { parts: ['旧线程内容'] } } },
    },
  })
  const file = new Blob([JSON.stringify([unrelated])])
  const candidates = await scanVeyrChatGptArchive(file)
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].conversationId, 'manual-single')
  assert.match(candidates[0].reasons.join(' '), /手动选择导入/)
})

