import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('rebuilt Novel Writing Assist is a dedicated always-visible mobile-first panel', () => {
  const novel = read('src/pages/NovelPage.tsx')
  const panel = read('src/components/NovelWritingAssistantPanel.tsx')
  const css = read('src/components/NovelWritingAssistantPanel.css')

  assert.match(novel, /import NovelWritingAssistantPanel from '\.\.\/components\/NovelWritingAssistantPanel'/u)
  assert.match(novel, /<NovelWritingAssistantPanel/u)
  assert.doesNotMatch(novel, /<section className='novel-writing-assist'>/u)

  assert.match(panel, /className="novel-writing-studio"/u)
  assert.match(panel, /始终显示/u)
  assert.match(panel, /取最后一段/u)
  assert.match(panel, /取本章全部/u)
  assert.match(panel, /Explicit 模型/u)
  assert.match(panel, /标记定义/u)
  assert.match(panel, /陪写角色/u)
  assert.match(panel, /查证/u)
  assert.match(panel, /文学参考/u)
  assert.match(panel, /逐处生成 A\/B\/C/u)
  assert.match(panel, /本书写作记忆/u)

  assert.match(css, /@media \(max-width:760px\)/u)
  assert.match(css, /\.novel-writing-studio\{display:grid!important/u)
  assert.match(css, /\.novel-writing-studio__desktop-only\{display:none!important\}/u)
  assert.doesNotMatch(css, /\.novel-writing-studio\s*\{[^}]*display\s*:\s*none/iu)
})

test('workflow instructions reach Novel, Adult Playground, RP, and language practice request pipelines', () => {
  const app = read('src/App.tsx')
  const novel = read('src/pages/NovelPage.tsx')
  const adult = read('src/pages/AdultPlaygroundPage.tsx')
  const rp = read('src/pages/RpRoomPage.tsx')
  const snacks = read('src/pages/SnacksPage.tsx')
  const workflow = read('src/lib/workflowInstructions.ts')
  const control = read('src/components/WorkflowSurfaceControl.tsx')

  for (const source of [novel, adult, rp, snacks]) {
    assert.match(source, /resolveWorkflowInstructionLayers/u)
    assert.match(source, /\.\.\.workflowLayers\.prefixMessages/u)
    assert.match(source, /\.\.\.workflowLayers\.exampleMessages/u)
    assert.match(source, /workflowTailReminder: workflowLayers\.tailReminder/u)
    assert.match(source, /workflowAssistantPrefill: workflowLayers\.assistantPrefill/u)
  }

  assert.match(novel, /surface:\$\{module\}/u)
  assert.match(adult, /surface:adult-play:\$\{sessionId\}/u)
  assert.match(rp, /surface:rp-room:/u)
  assert.match(snacks, /surface:language-practice/u)
  assert.match(rp, /workflowInstructionConfig: WorkflowInstructionConfig/u)
  assert.match(snacks, /workflowInstructionConfig: WorkflowInstructionConfig/u)
  assert.match(app, /mode="chat"[\s\S]*?workflowInstructionConfig=\{workflowInstructionConfig\}/u)
  assert.match(app, /mode="dashboard"[\s\S]*?workflowInstructionConfig=\{workflowInstructionConfig\}/u)
  assert.match(app, /<SnacksPage[\s\S]*?workflowInstructionConfig=\{workflowInstructionConfig\}/u)

  assert.match(novel, /label='小说工作流'/u)
  assert.match(adult, /label="成人游戏工作流"/u)
  assert.match(rp, /label="RP 工作流"/u)
  assert.match(snacks, /label="语言练习工作流"/u)
  assert.match(control, /继承全局/u)
  assert.match(control, /<option value="off">关闭<\/option>/u)
  assert.match(workflow, /sessionDisabled/u)
  assert.match(workflow, /explicitlyDisabled[\s\S]*?new Set<string>\(\)/u)
  assert.match(workflow, /sessionPresetIds\[sessionId\] \?\? null/u)
})

test('Writing Assist and language practice expose Wiki companions, while Writing Assist also exposes current-book characters', () => {
  const novel = read('src/pages/NovelPage.tsx')
  const panel = read('src/components/NovelWritingAssistantPanel.tsx')
  const snacks = read('src/pages/SnacksPage.tsx')
  const helper = read('src/lib/companionCharacters.ts')

  assert.match(novel, /listWikiEntries/u)
  assert.match(novel, /value: `wiki:\$\{entry\.id\}`/u)
  assert.match(novel, /value: `novel:\$\{index\}`/u)
  assert.match(novel, /buildWikiCompanionPrompt\(entry, 'novel'\)/u)
  assert.match(novel, /buildNovelCharacterCompanionPrompt\(book\.title, character\)/u)
  assert.match(panel, /value=\{option\.value\}/u)

  assert.match(snacks, /listWikiEntries/u)
  assert.match(snacks, /value=\{`wiki:\$\{entry\.id\}`\}/u)
  assert.match(snacks, /buildWikiCompanionPrompt\(selectedWiki, 'language'\)/u)

  assert.match(helper, /剧情中的角色已经做过的动作/u)
  assert.match(helper, /不能自动转写成当前陪写者正在经历的状态/u)
  assert.match(helper, /练习文本首先是用户正在练习的文字/u)
})
