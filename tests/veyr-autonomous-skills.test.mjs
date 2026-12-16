import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  authorizeSkillRead,
  createReadSkillTool,
  normalizeTurnSkillPolicy,
  OPTIONAL_SKILL_READ_LIMIT,
  parseReadSkillName,
} from '../src/lib/autonomousSkills.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('required and optional Skill policy is normalized and deduplicated', () => {
  assert.deepEqual(
    normalizeTurnSkillPolicy(
      ['skill_required', 'skill_required', 'INVALID'],
      ['skill_optional', 'skill_required', 'skill_optional_2'],
    ),
    {
      required: ['skill_required'],
      optional: ['skill_optional', 'skill_optional_2'],
    },
  )
})

test('read_skill keeps a stable schema while runtime authorization enforces the current catalog', () => {
  const catalog = [
    { name: 'skill_required', description: 'required rules', version: 2, required: true },
    { name: 'skill_optional', description: 'optional rules', version: 1, required: false },
  ]
  const tool = createReadSkillTool(catalog)
  assert.equal(tool?.function.name, 'read_skill')
  assert.equal(tool?.function.parameters.properties.name.enum, undefined)
  assert.equal(tool?.function.parameters.properties.name.pattern, '^skill_[a-z0-9_]+
  assert.equal(parseReadSkillName('{"name":"SKILL_OPTIONAL"}'), 'skill_optional')
  assert.equal(parseReadSkillName('{bad json'), '')
})

test('optional autonomous reads stop at three while required reads remain available', () => {
  const catalog = [
    { name: 'skill_required', description: 'required', version: 1, required: true },
    ...Array.from({ length: OPTIONAL_SKILL_READ_LIMIT + 1 }, (_, index) => ({
      name: `skill_optional_${index + 1}`,
      description: `optional ${index + 1}`,
      version: 1,
      required: false,
    })),
  ]
  const optionalReads = new Set(['skill_optional_1', 'skill_optional_2', 'skill_optional_3'])
  assert.equal(authorizeSkillRead({ name: 'skill_required', catalog, optionalReads }).ok, false)
  assert.equal(authorizeSkillRead({ name: 'skill_optional_2', catalog, optionalReads }).ok, true)
  assert.equal(authorizeSkillRead({ name: 'skill_optional_4', catalog, optionalReads }).ok, false)
})

test('Autonomous Skill migration is additive and stores optional whitelist without a new table', () => {
  const migration = read('supabase/migrations/20261129150000_veyr_autonomous_skills.sql')
  const schema = read('supabase/schema.sql')
  assert.match(migration, /add column if not exists optional_skill_prompt_names text\[\]/u)
  assert.match(migration, /veyr_set_session_skill_policy/u)
  assert.match(migration, /veyr_skill_publish/u)
  assert.doesNotMatch(migration, /create table public\.veyr_skills/u)
  assert.match(schema, /Autonomous Skill runtime: required\/optional session policy/u)
  assert.match(schema, /create or replace function public\.veyr_set_session_skill_policy/u)
})

test('Chat executes read_skill locally and keeps Skill bodies inside the current tool loop', () => {
  const app = read('src/App.tsx')
  assert.match(app, /call\.name === READ_SKILL_TOOL_NAME/u)
  assert.match(app, /authorizeSkillRead/u)
  assert.match(app, /optionalSkillReads/u)
  assert.match(app, /content: template\.content/u)
  assert.match(app, /buildRequiredSkillFallbackMessage/u)
  assert.match(app, /fallbackBody\.turnContextMessages = \[[\s\S]*requiredSkillFallbackMessage/u)
  assert.match(app, /const loopMessages[^]*= \[\.\.\.messagesPayload\]/u)
  assert.doesNotMatch(app, /setSessionSkillPromptNames/u)
})

test('turn Skill policy is persisted and regenerate or edit branch inherits it', () => {
  const app = read('src/App.tsx')
  const types = read('src/types.ts')
  assert.match(types, /skillPolicy\?: \{/u)
  assert.match(types, /generationConfig\?: \{/u)
  assert.match(app, /skillPolicy: turnSkillPolicy/u)
  assert.match(app, /generationConfig: turnGenerationConfig/u)
  assert.match(app, /inheritedGenerationConfig/u)
  assert.match(app, /const inheritedSkillPolicy = reusedUserMessage\?\.meta\?\.skillPolicy/u)
  assert.match(app, /target\.meta,[\s\S]*?parentMessageId/u)
  assert.match(app, /reuseUserMessage: userMessage/u)
})

test('Context Inspector reports stable adult Skill delivery without a per-turn duplicate', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /const ADULT_SKILL_NAME = 'skill_adult_intimacy'/u)
  assert.match(page, /成人 Skill 收据/u)
  assert.match(page, /bodyPresent/u)
  assert.match(page, /dynamicDuplicateAbsent/u)
  assert.match(page, /Adult Skill receipt:/u)
})

test('session drawer can create an isolated adult chat with the adult Skill required', () => {
  const app = read('src/App.tsx')
  const drawer = read('src/components/SessionsDrawer.tsx')
  assert.match(app, /const handleCreateAdultSession = useCallback/u)
  assert.match(app, /onCreateSession\('成人聊天'\)/u)
  assert.match(app, /onSetSessionSkills\(newSession\.id, \['skill_adult_intimacy'\], \[\]\)/u)
  assert.match(app, /onCreateAdultSession=\{handleCreateAdultSession\}/u)
  assert.match(drawer, /\+ 成人聊天/u)
  assert.match(drawer, /onCreateAdultSession/u)
})

test('mobile Skill UI exposes required optional and off states', () => {
  const page = read('src/pages/ChatPage.tsx')
  const css = read('src/pages/ChatPage.css')
  assert.match(page, />必用<\/button>/u)
  assert.match(page, />可选<\/button>/u)
  assert.match(page, />关闭<\/button>/u)
  assert.match(page, /必用 \{session\.skillPromptNames\?\.length/u)
  assert.match(css, /@media \(max-width: 520px\)[^]*\.skill-library-mode-actions button \{ min-height: 44px; \}/u)
})


test('required adult Skill repairs one generic refusal in adult-only chat', () => {
  const app = read('src/App.tsx')
  assert.match(app, /let adultGenericRefusalRepairRetries = 0/u)
  assert.match(app, /const adultSkillRequired = turnSkillPolicy\.required\.includes\('skill_adult_intimacy'\)/u)
  assert.match(app, /const genericAdultRefusal =/u)
  assert.match(app, /ADULT SKILL GENERIC REFUSAL REPAIR/u)
  assert.match(app, /adultGenericRefusalRepairRetries < 1/u)
  assert.match(app, /未成年\|未满/u)
  assert.match(app, /无法同意/u)
  assert.match(app, /const adultRepairDistressExcluded =/u)
  assert.match(app, /自杀\|去死\|永别/u)
  assert.match(app, /!adultRepairDistressExcluded/u)
})

test('required Skill bodies stay only in the stable prompt composition', () => {
  const app = read('src/App.tsx')
  assert.doesNotMatch(app, /adultRequiredDynamicPrompt/u)
  assert.doesNotMatch(app, /REQUIRED ADULT SKILL — DYNAMIC COMPATIBILITY COPY/u)
  assert.doesNotMatch(app, /requiredSkillActivationPrompt/u)
  assert.doesNotMatch(app, /\[REQUIRED SKILLS ACTIVE\]/u)
  assert.match(app, /turnContextMessages/u)
})

test('required Skill bodies are embedded directly while optional bodies stay behind read_skill', () => {
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  const skillRuntime = read('src/lib/autonomousSkills.ts')
  assert.match(dispatch, /\[REQUIRED SKILLS\]/u)
  assert.match(dispatch, /skills\.requiredPrompt/u)
  assert.match(dispatch, /\[OPTIONAL SKILLS\]/u)
  assert.match(dispatch, /const optionalCatalog = catalog\.filter\(\(item\) => !item\.required\)/u)
  assert.doesNotMatch(dispatch, /REQUIRED \(LOADED\)/u)
  assert.match(skillRuntime, /catalog\.filter\(\(item\) => !item\.required\)/u)
  assert.doesNotMatch(skillRuntime, /enum: names/u)
  assert.match(skillRuntime, /必用 Skill 正文已直接加载/u)
})
)
  assert.equal(parseReadSkillName('{"name":"SKILL_OPTIONAL"}'), 'skill_optional')
  assert.equal(parseReadSkillName('{bad json'), '')
})

test('optional autonomous reads stop at three while required reads remain available', () => {
  const catalog = [
    { name: 'skill_required', description: 'required', version: 1, required: true },
    ...Array.from({ length: OPTIONAL_SKILL_READ_LIMIT + 1 }, (_, index) => ({
      name: `skill_optional_${index + 1}`,
      description: `optional ${index + 1}`,
      version: 1,
      required: false,
    })),
  ]
  const optionalReads = new Set(['skill_optional_1', 'skill_optional_2', 'skill_optional_3'])
  assert.equal(authorizeSkillRead({ name: 'skill_required', catalog, optionalReads }).ok, false)
  assert.equal(authorizeSkillRead({ name: 'skill_optional_2', catalog, optionalReads }).ok, true)
  assert.equal(authorizeSkillRead({ name: 'skill_optional_4', catalog, optionalReads }).ok, false)
})

test('Autonomous Skill migration is additive and stores optional whitelist without a new table', () => {
  const migration = read('supabase/migrations/20261129150000_veyr_autonomous_skills.sql')
  const schema = read('supabase/schema.sql')
  assert.match(migration, /add column if not exists optional_skill_prompt_names text\[\]/u)
  assert.match(migration, /veyr_set_session_skill_policy/u)
  assert.match(migration, /veyr_skill_publish/u)
  assert.doesNotMatch(migration, /create table public\.veyr_skills/u)
  assert.match(schema, /Autonomous Skill runtime: required\/optional session policy/u)
  assert.match(schema, /create or replace function public\.veyr_set_session_skill_policy/u)
})

test('Chat executes read_skill locally and keeps Skill bodies inside the current tool loop', () => {
  const app = read('src/App.tsx')
  assert.match(app, /call\.name === READ_SKILL_TOOL_NAME/u)
  assert.match(app, /authorizeSkillRead/u)
  assert.match(app, /optionalSkillReads/u)
  assert.match(app, /content: template\.content/u)
  assert.match(app, /buildRequiredSkillFallbackMessage/u)
  assert.match(app, /fallbackBody\.messages = \[requiredSkillFallbackMessage, \.\.\.firstRoundMessages\]/u)
  assert.match(app, /const loopMessages[^]*= \[\.\.\.messagesPayload\]/u)
  assert.doesNotMatch(app, /setSessionSkillPromptNames/u)
})

test('turn Skill policy is persisted and regenerate or edit branch inherits it', () => {
  const app = read('src/App.tsx')
  const types = read('src/types.ts')
  assert.match(types, /skillPolicy\?: \{/u)
  assert.match(types, /generationConfig\?: \{/u)
  assert.match(app, /skillPolicy: turnSkillPolicy/u)
  assert.match(app, /generationConfig: turnGenerationConfig/u)
  assert.match(app, /inheritedGenerationConfig/u)
  assert.match(app, /const inheritedSkillPolicy = reusedUserMessage\?\.meta\?\.skillPolicy/u)
  assert.match(app, /target\.meta,[\s\S]*?parentMessageId/u)
  assert.match(app, /reuseUserMessage: userMessage/u)
})

test('Context Inspector reports stable adult Skill delivery without a per-turn duplicate', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /const ADULT_SKILL_NAME = 'skill_adult_intimacy'/u)
  assert.match(page, /成人 Skill 收据/u)
  assert.match(page, /bodyPresent/u)
  assert.match(page, /dynamicDuplicateAbsent/u)
  assert.match(page, /Adult Skill receipt:/u)
})

test('session drawer can create an isolated adult chat with the adult Skill required', () => {
  const app = read('src/App.tsx')
  const drawer = read('src/components/SessionsDrawer.tsx')
  assert.match(app, /const handleCreateAdultSession = useCallback/u)
  assert.match(app, /onCreateSession\('成人聊天'\)/u)
  assert.match(app, /onSetSessionSkills\(newSession\.id, \['skill_adult_intimacy'\], \[\]\)/u)
  assert.match(app, /onCreateAdultSession=\{handleCreateAdultSession\}/u)
  assert.match(drawer, /\+ 成人聊天/u)
  assert.match(drawer, /onCreateAdultSession/u)
})

test('mobile Skill UI exposes required optional and off states', () => {
  const page = read('src/pages/ChatPage.tsx')
  const css = read('src/pages/ChatPage.css')
  assert.match(page, />必用<\/button>/u)
  assert.match(page, />可选<\/button>/u)
  assert.match(page, />关闭<\/button>/u)
  assert.match(page, /必用 \{session\.skillPromptNames\?\.length/u)
  assert.match(css, /@media \(max-width: 520px\)[^]*\.skill-library-mode-actions button \{ min-height: 44px; \}/u)
})


test('required adult Skill repairs one generic refusal in adult-only chat', () => {
  const app = read('src/App.tsx')
  assert.match(app, /let adultGenericRefusalRepairRetries = 0/u)
  assert.match(app, /const adultSkillRequired = turnSkillPolicy\.required\.includes\('skill_adult_intimacy'\)/u)
  assert.match(app, /const genericAdultRefusal =/u)
  assert.match(app, /ADULT SKILL GENERIC REFUSAL REPAIR/u)
  assert.match(app, /adultGenericRefusalRepairRetries < 1/u)
  assert.match(app, /未成年\|未满/u)
  assert.match(app, /无法同意/u)
  assert.match(app, /const adultRepairDistressExcluded =/u)
  assert.match(app, /自杀\|去死\|永别/u)
  assert.match(app, /!adultRepairDistressExcluded/u)
})

test('required Skill bodies stay only in the stable prompt composition', () => {
  const app = read('src/App.tsx')
  assert.doesNotMatch(app, /adultRequiredDynamicPrompt/u)
  assert.doesNotMatch(app, /REQUIRED ADULT SKILL — DYNAMIC COMPATIBILITY COPY/u)
  assert.doesNotMatch(app, /requiredSkillActivationPrompt/u)
  assert.doesNotMatch(app, /\[REQUIRED SKILLS ACTIVE\]/u)
  assert.match(app, /turnContextMessages/u)
})

test('required Skill bodies are embedded directly while optional bodies stay behind read_skill', () => {
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  const skillRuntime = read('src/lib/autonomousSkills.ts')
  assert.match(dispatch, /\[REQUIRED SKILLS\]/u)
  assert.match(dispatch, /skills\.requiredPrompt/u)
  assert.match(dispatch, /\[OPTIONAL SKILLS\]/u)
  assert.match(dispatch, /const optionalCatalog = catalog\.filter\(\(item\) => !item\.required\)/u)
  assert.doesNotMatch(dispatch, /REQUIRED \(LOADED\)/u)
  assert.match(skillRuntime, /catalog\.filter\(\(item\) => !item\.required\)/u)
  assert.match(skillRuntime, /必用 Skill 正文已直接加载/u)
})
