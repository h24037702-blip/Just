import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

import {
  buildStyleForgeSourcePlan,
  getStyleForgeAllowedToolNames,
  isStyleSkillTemplate,
  parseStyleForgeSources,
} from '../src/lib/styleForge.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Style Forge routes explicit WeRead lines only to WeRead tools', () => {
  const input = '微信读书｜《Sea of Souls》｜划线+想法｜重点：舰船内部与压迫感'
  const parsed = parseStyleForgeSources(input)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].kind, 'weread')
  const tools = getStyleForgeAllowedToolNames(input)
  assert.ok(tools.has('weread_book_notes'))
  assert.ok(tools.has('weread_multi_book_notes'))
  assert.equal(tools.has('library_search'), false)
  assert.match(buildStyleForgeSourcePlan(input), /只使用 WeRead 工具/)
})

test('Style Forge routes explicit Library lines only to Library tools', () => {
  const input = 'Library｜《Prince of Crows》｜正文｜重点：对白、动作落点'
  const parsed = parseStyleForgeSources(input)
  assert.equal(parsed[0].kind, 'library')
  const tools = getStyleForgeAllowedToolNames(input)
  assert.ok(tools.has('library_search'))
  assert.ok(tools.has('library_read'))
  assert.equal(tools.has('weread_book_notes'), false)
  assert.match(buildStyleForgeSourcePlan(input), /只使用 Library 工具/)
})

test('Mixed explicit sources expose both source tool families without an extra router', () => {
  const input = [
    '微信读书｜《Sea of Souls》｜划线+想法',
    '资料库｜《Prince of Crows》｜正文',
  ].join('\n')
  const tools = getStyleForgeAllowedToolNames(input)
  assert.ok(tools.has('weread_book_notes'))
  assert.ok(tools.has('library_search'))
})

test('Unprefixed legacy source text remains compatible with both source families', () => {
  const input = '参考《某书》中关于月光和室内描写的段落'
  const parsed = parseStyleForgeSources(input)
  assert.equal(parsed[0].kind, 'auto')
  const tools = getStyleForgeAllowedToolNames(input)
  assert.ok(tools.has('weread_book_notes'))
  assert.ok(tools.has('library_search'))
  assert.match(buildStyleForgeSourcePlan(input), /未指定来源/)
})

test('Style Skill detection finds new Forge markers and older style descriptions', () => {
  assert.equal(isStyleSkillTemplate({
    name: 'skill_style_night_ship',
    description: '舰船叙事文风',
    content: '【STYLE SKILL】\n...',
  }), true)
  assert.equal(isStyleSkillTemplate({
    name: 'skill_old_saved_name',
    description: '从文学熔炉生成的文风 Skill',
    content: 'rules',
  }), true)
  assert.equal(isStyleSkillTemplate({
    name: 'skill_research',
    description: '查资料',
    content: 'research workflow',
  }), false)
})

test('Novel Forge shows source grammar and emits recognizable Style Skills', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /来源怎么写？模型会去哪里找？/u)
  assert.match(page, /微信读书｜《书名》｜划线\+想法/u)
  assert.match(page, /Library｜《书名》｜正文/u)
  assert.match(page, /getStyleForgeAllowedToolNames/u)
  assert.match(page, /buildStyleForgeSourcePlan/u)
  assert.match(page, /start with skill_style_/u)
  assert.match(page, /marker 【STYLE SKILL】/u)
})

test('Chat has a compact Style Skill view and maps autonomous mode to optional Skill', () => {
  const page = read('src/pages/ChatPage.tsx')
  const autonomous = read('src/lib/autonomousSkills.ts')
  assert.match(page, /className="composer-style-skill"/u)
  assert.match(page, /handleOpenSkillLibrary\('style'\)/u)
  assert.match(page, /自主 = 模型起始只看到名称与描述/u)
  assert.match(page, />自主<\/button>/u)
  assert.match(page, />固定<\/button>/u)
  assert.match(page, /handleSetSkillMode\(skill\.name, 'optional'\)/u)
  assert.match(autonomous, /READ_SKILL_TOOL_NAME = 'read_skill'/u)
  assert.match(autonomous, /OPTIONAL_SKILL_READ_LIMIT = 3/u)
})
