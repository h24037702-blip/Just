import assert from 'node:assert/strict'
import test from 'node:test'
import {
  appendWorkflowTailReminder,
  normalizeWorkflowInstructionConfig,
  resolveWorkflowInstructionLayers,
} from '../src/lib/workflowInstructions.ts'

const config = normalizeWorkflowInstructionConfig({
  schemaVersion: 1,
  items: [
    { id: 'a', title: 'A', enabled: true, mount: 'prefix', role: 'developer', content: 'PREFIX A', examples: [] },
    { id: 'b', title: 'B', enabled: true, mount: 'examples', role: 'system', content: '', examples: [
      { id: 'e1', user: 'EXAMPLE USER', assistant: 'EXAMPLE ASSISTANT' },
    ] },
    { id: 'c', title: 'C', enabled: true, mount: 'tail', role: 'system', content: 'TAIL C', examples: [] },
    { id: 'd', title: 'D', enabled: false, mount: 'prefix', role: 'system', content: 'DISABLED', examples: [] },
  ],
  presets: [
    { id: 'p1', name: 'Preset 1', instructionIds: ['a', 'b', 'c'] },
    { id: 'p2', name: 'Preset 2', instructionIds: ['d'] },
  ],
  defaultPresetId: 'p1',
  sessionPresetIds: { custom: null, second: 'p2' },
})

test('workflow layers keep configured order and exact content', () => {
  const layers = resolveWorkflowInstructionLayers(config, 'first')
  assert.deepEqual(layers.prefixMessages, [{ role: 'developer', content: 'PREFIX A' }])
  assert.deepEqual(layers.exampleMessages, [
    { role: 'user', content: 'EXAMPLE USER' },
    { role: 'assistant', content: 'EXAMPLE ASSISTANT' },
  ])
  assert.equal(layers.tailReminder, 'TAIL C')
  assert.equal(layers.activePresetId, 'p1')
})

test('session preset overrides default and null selects custom toggles', () => {
  const second = resolveWorkflowInstructionLayers(config, 'second')
  assert.deepEqual(second.prefixMessages, [{ role: 'system', content: 'DISABLED' }])

  const custom = resolveWorkflowInstructionLayers(config, 'custom')
  assert.deepEqual(custom.activeInstructionIds, ['a', 'b', 'c'])
  assert.equal(custom.activePresetId, null)
})

test('tail reminder changes request copy only', () => {
  const original = [
    { role: 'system', content: 'S' },
    { role: 'user', content: 'hello' },
  ]
  const next = appendWorkflowTailReminder(original, 'remember this')
  assert.equal(original[1].content, 'hello')
  assert.equal(next[1].content, 'hello\n\nremember this')
})
