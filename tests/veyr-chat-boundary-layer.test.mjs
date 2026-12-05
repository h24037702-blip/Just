import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { splitOptionalChatBoundaries } from '../src/lib/chatBoundaryLayer.ts'

const sourcePrompt = [
  'CORE',
  '保留咪咪已经明确的语言与创作边界。不要把关系、陪伴或回应作为服从、证明、保证或正确表达的交换条件。',
  'STYLE',
  '避免客服确认、心理咨询腔、模板鸡汤、机械复述和未经请求的行动清单。',
  'RULES',
  '不要因一次局部任务重写长期设定，也不要把模型自己的临时判断包装成产品规则。',
].join('\n\n')

test('optional boundary layer is removed from the stable prefix byte deterministically', () => {
  const enabled = splitOptionalChatBoundaries(sourcePrompt, true)
  const disabled = splitOptionalChatBoundaries(sourcePrompt, false)

  assert.equal(enabled.stablePrompt, disabled.stablePrompt)
  assert.equal(enabled.movedFragments, 3)
  assert.equal(disabled.movedFragments, 3)
  assert.doesNotMatch(enabled.stablePrompt, /心理咨询腔/u)
  assert.doesNotMatch(enabled.stablePrompt, /服从、证明、保证/u)
  assert.doesNotMatch(enabled.stablePrompt, /临时判断包装成产品规则/u)
  assert.match(enabled.boundaryPrompt, /Veyr 可选界限层/u)
  assert.equal(disabled.boundaryPrompt, '')
})

test('unknown or already-compact prompts are left unchanged', () => {
  const source = 'CORE\n\nRULES\n\nSTYLE'
  const result = splitOptionalChatBoundaries(source, true)
  assert.equal(result.stablePrompt, source)
  assert.equal(result.boundaryPrompt, '')
  assert.equal(result.movedFragments, 0)
})


test('Chat runtime keeps boundaries after the stable prompt and Inspector mirrors the same split', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const splitImport = app.indexOf("splitOptionalChatBoundaries")
  const runtimeResolve = app.indexOf("systemPrompt = runtimePrompt.systemPrompt")
  const splitCall = app.indexOf("const boundarySplit = splitOptionalChatBoundaries", runtimeResolve)
  const dynamicPrompt = app.indexOf("const requestDynamicSystemPrompt = [", splitCall)
  const dynamicBoundary = app.indexOf("optionalBoundaryPrompt", dynamicPrompt)
  const buildMessages = app.indexOf("buildOpenAiMessages(", dynamicPrompt)

  assert.ok(splitImport >= 0)
  assert.ok(runtimeResolve >= 0 && runtimeResolve < splitCall)
  assert.ok(splitCall < dynamicPrompt && dynamicPrompt < dynamicBoundary && dynamicBoundary < buildMessages)
  assert.match(app, /inspectionOptions\?\.boundaryLayerEnabled !== false/u)
  assert.match(app, /inspectorBoundaryPrompt/u)
})
