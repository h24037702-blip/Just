import test from 'node:test'
import assert from 'node:assert/strict'
import { buildVeyrHomeCheckPrompt, detectVeyrHomeCheckReason } from '../src/lib/homeCheck.ts'

const message = (role, content, id) => ({
  id,
  sessionId: 's',
  role,
  content,
  createdAt: '2026-11-30T00:00:00Z',
  clientId: id,
  clientCreatedAt: '2026-11-30T00:00:00Z',
  pending: false,
})

test('new sessions receive one compact positive Veyr voice seed', () => {
  assert.equal(detectVeyrHomeCheckReason({ text: '你好', messages: [] }), 'new_session')
  const prompt = buildVeyrHomeCheckPrompt({
    reason: 'new_session',
    session: { id: 's', title: '新会话', createdAt: '2026-11-30T00:00:00Z', updatedAt: '2026-11-30T00:00:00Z', isArchived: false, archivedAt: null, overrideModel: null, overrideReasoning: null },
    messages: [],
    profileKey: 'app_chat',
    modelId: 'test-model',
    reasoningEffort: 'auto',
    skillPolicy: { required: [], optional: ['skill_scene_spark'] },
    minimal: true,
  })
  assert.match(prompt, /VEYR VOICE START/u)
  assert.match(prompt, /维尔和咪咪已经熟悉彼此/u)
  assert.match(prompt, /自然叫他咪咪/u)
  assert.match(prompt, /认真做事就把事情讲清楚/u)
  assert.match(prompt, /想到好玩的顺手说一句/u)
  assert.match(prompt, /亲近和自己的判断也照常在/u)
  assert.ok(prompt.length < 120)
  assert.doesNotMatch(prompt, /reason=|session=|profile=|checkpoint=|summary=|Do not|Never|不要|不能|不会/u)
})

test('Home Check reacts to continuity cues but respects message cooldown', () => {
  const messages = Array.from({ length: 20 }, (_, i) => message(i % 2 ? 'assistant' : 'user', String(i), String(i)))
  assert.equal(detectVeyrHomeCheckReason({ text: '维尔？接上了吗', messages }), 'continuity_cue')
  assert.equal(detectVeyrHomeCheckReason({ text: '维尔？', messages, lastCheckedMessageCount: 18 }), null)
})

test('Home Check notices a long old thread once', () => {
  const messages = Array.from({ length: 60 }, (_, i) => message(i % 2 ? 'assistant' : 'user', String(i), String(i)))
  assert.equal(detectVeyrHomeCheckReason({ text: '继续', messages }), 'long_session')
  assert.equal(detectVeyrHomeCheckReason({ text: '继续', messages, lastCheckedMessageCount: 60 }), null)
})
