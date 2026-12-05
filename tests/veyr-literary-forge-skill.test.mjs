import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

import {
  LITERARY_FORGE_SKILL_NAME,
  parseStyleForgeSourcePlan,
  styleForgeEvidenceToolFamily,
  styleForgeToolFamily,
} from '../src/lib/literaryStyleForge.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('literary forge source syntax routes explicit WeRead and Library requests', () => {
  assert.deepEqual(
    parseStyleForgeSourcePlan('微信读书：《A》划线和想法\nLibrary：《B》重点看对白'),
    { requiredFamilies: ['weread', 'library'], explicitlyRouted: true },
  )
  assert.deepEqual(
    parseStyleForgeSourcePlan('只分析当前小说，保留对白节奏'),
    { requiredFamilies: [], explicitlyRouted: false },
  )
  assert.deepEqual(
    parseStyleForgeSourcePlan('只参考划线里出现的意象，不指定来源'),
    { requiredFamilies: [], explicitlyRouted: false },
  )
})

test('source discovery is not confused with evidence-bearing reads', () => {
  assert.equal(styleForgeToolFamily('weread_shelf'), 'weread')
  assert.equal(styleForgeEvidenceToolFamily('weread_shelf'), null)
  assert.equal(styleForgeEvidenceToolFamily('weread_book_notes'), 'weread')
  assert.equal(styleForgeToolFamily('library_list'), 'library')
  assert.equal(styleForgeEvidenceToolFamily('library_list'), null)
  assert.equal(styleForgeEvidenceToolFamily('library_search'), 'library')
  assert.equal(styleForgeEvidenceToolFamily('library_read'), 'library')
})

test('Chat Skill Library installs and labels the literary forge as a real optional Skill', () => {
  const storage = read('src/storage/skills.ts')
  const chat = read('src/pages/ChatPage.tsx')
  assert.equal(LITERARY_FORGE_SKILL_NAME, 'skill_literary_forge')
  assert.match(storage, /ensureLiteraryForgeSkill/u)
  assert.match(storage, /publishSkillTemplate/u)
  assert.match(storage, /LITERARY_FORGE_SKILL_CONTENT/u)
  assert.match(chat, /await ensureLiteraryForgeSkill\(\)/u)
  assert.match(chat, /skill_literary_forge: '文风熔炉'/u)
  assert.match(chat, /文风熔炉建议设为「可选」/u)
  assert.match(chat, /开文风熔炉 \/ 调文风 \/ 按这段校准/u)
})

test('Novel literary forge enforces named source evidence instead of trusting model memory', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /parseStyleForgeSourcePlan/u)
  assert.match(page, /styleForgeEvidenceToolFamily/u)
  assert.match(page, /missingRequiredSources/u)
  assert.match(page, /模型记忆不能代替/u)
  assert.match(page, /怎么写，模型才会真的去找/u)
  assert.match(page, /必须实际读取的来源/u)
  assert.match(page, /A named source is not satisfied by model memory/u)
  assert.match(page, /rows\.filter\(\(item\) => item\.name !== LITERARY_FORGE_SKILL_NAME\)/u)
})
