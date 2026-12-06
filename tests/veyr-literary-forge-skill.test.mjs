import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

import {
  LITERARY_FORGE_SKILL_NAME,
  parseStyleForgeSourcePlan,
  styleForgeEvidenceToolFamily,
  styleForgeToolAllowedForPlan,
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

test('explicit source plans hide unrelated tool families while free mode keeps both', () => {
  const wereadOnly = parseStyleForgeSourcePlan('微信读书：《A》｜划线+想法')
  assert.equal(styleForgeToolAllowedForPlan('weread_book_notes', wereadOnly), true)
  assert.equal(styleForgeToolAllowedForPlan('library_search', wereadOnly), false)

  const libraryOnly = parseStyleForgeSourcePlan('Library：《B》｜正文')
  assert.equal(styleForgeToolAllowedForPlan('library_read', libraryOnly), true)
  assert.equal(styleForgeToolAllowedForPlan('weread_book_notes', libraryOnly), false)

  const both = parseStyleForgeSourcePlan('微信读书：《A》\nLibrary：《B》')
  assert.equal(styleForgeToolAllowedForPlan('weread_book_notes', both), true)
  assert.equal(styleForgeToolAllowedForPlan('library_search', both), true)

  const auto = parseStyleForgeSourcePlan('参考《A》的普通过渡段，不指定来源')
  assert.equal(styleForgeToolAllowedForPlan('weread_book_notes', auto), true)
  assert.equal(styleForgeToolAllowedForPlan('library_search', auto), true)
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
  assert.match(chat, /aria-label="选择文风熔炉模式"/u)
  assert.match(chat, /<option value="optional">自主<\/option>/u)
  assert.match(chat, /<option value="required">固定<\/option>/u)
  assert.match(chat, /handleLiteraryForgeMode/u)
  assert.match(chat, /LITERARY_FORGE_SKILL_NAME/u)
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
  assert.match(page, /styleForgeToolAllowedForPlan/u)
  assert.match(page, /rows\.filter\(\(item\) => item\.name !== LITERARY_FORGE_SKILL_NAME\)/u)
})


test('Novel Style Forge keeps author-boundary calibration internal and limits examples to two', () => {
  const page = read('src/pages/NovelPage.tsx')
  assert.match(page, /Resolve these internally in the same forge run/u)
  assert.match(page, /Do not ask the user to answer a second-round questionnaire/u)
  assert.match(page, /at most two short boundary examples total/u)
  assert.match(page, /never add a third example/u)
  assert.doesNotMatch(page, /styleForgeInterviewAnswer/u)
  assert.doesNotMatch(page, /styleForgeInterviewing/u)
  assert.doesNotMatch(page, /refineStyleForgeWithInterview/u)
})
