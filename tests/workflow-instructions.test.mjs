import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
    { id: 'p0', title: 'Prefill old', enabled: true, mount: 'prefill', role: 'system', content: 'OLD PREFILL', examples: [] },
    { id: 'p1', title: 'Prefill new', enabled: true, mount: 'prefill', role: 'system', content: 'FINAL PREFILL', examples: [] },
    { id: 'd', title: 'D', enabled: false, mount: 'prefix', role: 'system', content: 'DISABLED', examples: [] },
  ],
  presets: [
    { id: 'preset-main', name: 'Preset 1', instructionIds: ['a', 'b', 'c', 'p0', 'p1'] },
    { id: 'preset-disabled', name: 'Preset 2', instructionIds: ['d'] },
  ],
  defaultPresetId: 'preset-main',
  sessionPresetIds: { custom: null, second: 'preset-disabled' },
})

test('workflow layers keep configured order and exact content', () => {
  const layers = resolveWorkflowInstructionLayers(config, 'first')
  assert.deepEqual(layers.prefixMessages, [{ role: 'developer', content: 'PREFIX A' }])
  assert.deepEqual(layers.exampleMessages, [
    { role: 'user', content: 'EXAMPLE USER' },
    { role: 'assistant', content: 'EXAMPLE ASSISTANT' },
  ])
  assert.equal(layers.tailReminder, 'TAIL C')
  assert.equal(layers.assistantPrefill, 'FINAL PREFILL')
  assert.equal(layers.assistantPrefillSourceId, 'p1')
  assert.deepEqual(layers.assistantPrefillShadowedIds, ['p0'])
  assert.equal(layers.activePresetId, 'preset-main')
})

test('session preset overrides default and null selects custom toggles', () => {
  const second = resolveWorkflowInstructionLayers(config, 'second')
  assert.deepEqual(second.prefixMessages, [{ role: 'system', content: 'DISABLED' }])

  const custom = resolveWorkflowInstructionLayers(config, 'custom')
  assert.deepEqual(custom.activeInstructionIds, ['a', 'b', 'c', 'p0', 'p1'])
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


test('mobile workflow file import persists immediately instead of waiting for a second Save click', () => {
  const panel = readFileSync(new URL('../src/components/WorkflowInstructionSettingsPanel.tsx', import.meta.url), 'utf8')
  const handler = panel.slice(
    panel.indexOf('const handleImportInstruction'),
    panel.indexOf('const handleImportConfig'),
  )
  assert.match(handler, /await file\.text\(\)/u)
  assert.match(handler, /const saved = await saveWorkflowInstructionConfig\(userId, next\)/u)
  assert.match(handler, /setConfig\(saved\)/u)
  assert.match(handler, /setDirty\(false\)/u)
})
