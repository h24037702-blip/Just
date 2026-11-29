import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Skill Library reuses prompt_templates and stores only session bindings', () => {
  const migration = read('supabase/migrations/20261126091000_veyr_skill_library.sql')
  assert.match(migration, /add column if not exists skill_prompt_names text\[\]/u)
  assert.match(migration, /from public\.prompt_templates/u)
  assert.doesNotMatch(migration, /create table public\.veyr_skills/u)
  assert.match(migration, /p\.category = 'scenario'/u)
})

test('conversation-dispatch embeds required Skill bodies and exposes optional Skills through a compact catalog', () => {
  const source = read('supabase/functions/conversation-dispatch/index.ts')
  assert.match(source, /skill_prompt_names/u)
  assert.match(source, /\[SKILL CATALOG\]/u)
  assert.match(source, /OPTIONAL Skill bodies are available only through read_skill/u)
  assert.match(source, /systemPrompt: \[coreSystemPrompt, skills\.requiredPrompt, skills\.catalogPrompt\]/u)
  assert.match(source, /\[REQUIRED SKILLS\]/u)
  assert.match(source, /REQUIRED \(LOADED\)/u)
  assert.doesNotMatch(source, /\[SESSION SKILL:/u)
})

test('chat Skill Library creates versioned prompt templates and toggles per-session activation', () => {
  const page = read('src/pages/ChatPage.tsx')
  const storage = read('src/storage/skills.ts')
  assert.match(page, /会话 Skills/u)
  assert.match(page, /publishSkillTemplate/u)
  assert.match(page, /retireSkillTemplate/u)
  assert.match(page, />删除<\/button>/u)
  assert.match(page, /onSetSessionSkills/u)
  assert.match(storage, /veyr_skill_publish/u)
  assert.match(storage, /veyr_skill_retire/u)
  assert.match(storage, /veyr_set_session_skill_policy/u)
  assert.match(storage, /\.eq\('category', 'scenario'\)/u)

  const retire = read('supabase/migrations/20261130010000_veyr_skill_retire.sql')
  assert.match(retire, /set active = false/u)
  assert.match(retire, /array_remove\(skill_prompt_names, v_name\)/u)
  assert.match(retire, /array_remove\(optional_skill_prompt_names, v_name\)/u)
  assert.doesNotMatch(retire, /delete from public\.prompt_templates/u)
})
