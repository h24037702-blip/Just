import assert from 'node:assert/strict'
import test from 'node:test'
import { parseVeyrSkillBundle } from '../src/lib/skillImport.ts'
import { readFileSync } from 'node:fs'

test('Veyr Skill bundle parser restores multiple exported skills without executing them', () => {
  const bundle = parseVeyrSkillBundle({
    filename: 'skills.json',
    text: JSON.stringify({
      format: 'veyr-skills-v1',
      skills: [
        { name: 'skill_research', version: 3, content: 'research rules' },
        { name: 'skill_rp', displayName: 'rp', version: 2, content: 'rp rules' },
      ],
    }),
  })
  assert.deepEqual(bundle?.map((item) => [item.suggestedName, item.content]), [
    ['skill_research', 'research rules'],
    ['skill_rp', 'rp rules'],
  ])
})

test('Skill UI publishes bundle entries through the existing versioned prompt publisher', () => {
  const page = readFileSync('src/pages/ChatPage.tsx', 'utf8')
  assert.match(page, /readVeyrSkillBundleFile/u)
  assert.match(page, /expectedActiveVersion: current\?\.version \?\? null/u)
  assert.match(page, /publishSkillTemplate/u)
  assert.match(page, /导入 Skill 包/u)
  assert.match(page, /已恢复 \$\{importedCount\} 个/u)
})
