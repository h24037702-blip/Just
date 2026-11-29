import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Skill Library exports the active local view without creating another backend format', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /format: 'veyr-skills-v1'/u)
  assert.match(page, /skillTemplates\.map/u)
  assert.match(page, /displayName: skill\.name\.replace/u)
  assert.match(page, /description: skill\.description/u)
  assert.match(page, /application\/json;charset=utf-8/u)
  assert.match(page, /导出 Skills/u)
  assert.doesNotMatch(page.slice(page.indexOf('const handleExportSkills'), page.indexOf('const handlePublishSkill')), /supabase|fetch\(|publishSkillTemplate/u)
})
