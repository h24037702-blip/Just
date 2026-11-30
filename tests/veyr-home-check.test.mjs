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

test('Home Check runs on a new session without occupying a Skill slot', () => {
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
  assert.match(prompt, /VEYR HOME CHECK/u)
  assert.match(prompt, /optional_skills=skill_scene_spark/u)
  assert.match(prompt, /checkpoint=\(not loaded\)/u)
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
