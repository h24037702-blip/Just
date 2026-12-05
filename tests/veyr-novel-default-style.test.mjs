import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const page = readFileSync(new URL('../src/pages/NovelPage.tsx', import.meta.url), 'utf8')

test('Novel keeps Veyr custom default style available even when Skill Library lacks a row', () => {
  assert.match(page, /VEYR_DEFAULT_STYLE_SKILL/u)
  assert.match(page, /skill_veyr_default_style/u)
  assert.match(page, /维尔给咪咪的唯一默认文风/u)
  assert.match(page, /外聚焦约60%/u)
  assert.match(page, /自由间接约30%/u)
  assert.match(page, /短句约30%/u)
  assert.match(page, /Ursula K\. Le Guin/u)
  assert.match(page, /styleRows\.some\(\(item\) => item\.name === VEYR_DEFAULT_STYLE_SKILL\.name\)/u)
})

test('Literary Forge has a direct chapter-header entry and remains linked to book style Skills', () => {
  assert.match(page, /📜 文风 \/ 熔炉/u)
  assert.match(page, /onClick=\{\(\) => setStyleForgeOpen\(true\)\}/u)
  assert.match(page, /<h4>文学熔炉<\/h4>/u)
  assert.match(page, /novel_style_skill_names/u)
  assert.match(page, /novelStyleSkillPrompt/u)
})
