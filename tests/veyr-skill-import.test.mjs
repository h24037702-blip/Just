import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('custom GPT / agent import remains local and fills Skill editor instead of creating another content store', () => {
  const parser = read('src/lib/skillImport.ts')
  const page = read('src/pages/ChatPage.tsx')
  const storage = read('src/storage/skills.ts')

  assert.match(parser, /instructions/u)
  assert.match(parser, /system_prompt/u)
  assert.match(parser, /prompt/u)
  assert.match(parser, /rules/u)
  assert.match(parser, /JSON\.parse/u)
  assert.match(parser, /file\.text\(\)/u)
  assert.doesNotMatch(parser, /fetch\(/u)

  assert.match(page, /导入 GPT \/ Agent 文件/u)
  assert.match(page, /readSkillImportFile/u)
  assert.match(page, /setSkillDraftContent\(imported\.content\)/u)
  assert.match(page, /发布前仍可修改/u)

  assert.match(storage, /prompt_template_publish/u)
  assert.doesNotMatch(storage, /veyr_skills/u)
})

test('Skill import enforces bounded local files and does not execute imported instructions', () => {
  const parser = read('src/lib/skillImport.ts')
  assert.match(parser, /MAX_IMPORT_BYTES/u)
  assert.match(parser, /MAX_SKILL_CONTENT_CHARS/u)
  assert.doesNotMatch(parser, /eval\(/u)
  assert.doesNotMatch(parser, /new Function/u)
  assert.doesNotMatch(parser, /innerHTML/u)
})
