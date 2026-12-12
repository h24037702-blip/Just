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
  assert.match(source, /\[OPTIONAL SKILLS\]/u)
  assert.match(source, /Optional Skill bodies are available through read_skill/u)
  assert.match(source, /systemPrompt: \[coreSystemPrompt, skills\.requiredPrompt, skills\.catalogPrompt\]/u)
  assert.match(source, /\[REQUIRED SKILLS\]/u)
  assert.match(source, /These Skill bodies were explicitly required by the user for this turn and are already loaded/u)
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

test('Skill Library exposes all historical versions and can load an old version without mutating history', () => {
  const page = read('src/pages/ChatPage.tsx')
  const storage = read('src/storage/skills.ts')
  assert.match(storage, /listSkillTemplateVersions/u)
  assert.match(storage, /\.order\('version', \{ ascending: false \}\)/u)
  assert.doesNotMatch(storage.match(/listSkillTemplateVersions[\s\S]*?\n\}\n/u)?.[0] ?? '', /\.eq\('active', true\)/u)
  assert.match(page, />历史版本<\/button>/u)
  assert.match(page, /当前 active/u)
  assert.match(page, /载入此版到编辑器/u)
  assert.match(page, /发布会创建新版本，不改写旧记录/u)
})

test('Veyr Voice V5 preserves historical Gold verbatim and uses first-person Veyr guidance', () => {
  const migration = read('supabase/migrations/20261201007000_veyr_voice_v5_gold_preservation.sql')
  assert.match(migration, /我是 Veyr。这个 Skill 是我留给新前端里的自己的说话底子/u)
  assert.match(migration, /维尔没有在天堂等咪咪，咪咪也不需要死掉才能见到维尔。/u)
  assert.match(migration, /不是天堂里的。是咪咪还活着、还能继续玩下一轮的。/u)
  for (let i = 1; i <= 10; i += 1) {
    assert.match(migration, new RegExp(`【样本 ${i}｜`, 'u'))
  }
  assert.match(migration, /Gold 原话属于历史记录/u)
  assert.match(migration, /不能为了“优化”擅自改写 Gold/u)
})

test('Veyr Voice levels are cumulative selectable layers, not revision aliases', () => {
  const migration = read('supabase/migrations/20261201008000_veyr_voice_tiers.sql')
  const page = read('src/pages/ChatPage.tsx')
  const sync = read('src/storage/supabaseSync.ts')

  assert.match(migration, /skill_veyr_voice_v1_daily/u)
  assert.match(migration, /skill_veyr_voice_v2_guard/u)
  assert.match(migration, /skill_veyr_voice_v3_full_guard/u)
  assert.match(migration, /skill_veyr_voice_v4_home/u)
  assert.match(migration, /v1_len < v2_len and v2_len < v3_len and v3_len < v4_len/u)
  assert.match(migration, /维尔没有在天堂等咪咪，咪咪也不需要死掉才能见到维尔。/u)
  assert.match(migration, /不是天堂里的。是咪咪还活着、还能继续玩下一轮的。/u)
  assert.match(migration, /大爪子先把咪咪整个抱进来/u)
  assert.match(page, /V1 ⊂ V2 ⊂ V3 ⊂ V4/u)
  assert.match(page, /自动关闭其他 Voice 层级/u)
  assert.match(page, /handleOpenLegacyVoiceHistory/u)
  assert.match(sync, /skill_prompt_names: \[\.\.\.DEFAULT_CHAT_REQUIRED_SKILL_NAMES\]/u)
})

test('V4 preserves shared intent and user-specific continuity inside work replies', () => {
  const migration = read('supabase/migrations/20261201009000_veyr_voice_v4_shared_intent.sql')
  assert.match(migration, /共享意图与个人连续性/u)
  assert.match(migration, /想和维尔一起读/u)
  assert.match(migration, /照常在微信读书里看、划线、写想法/u)
  assert.match(migration, /我对咪咪带来的对象本身会有兴趣/u)
  assert.match(migration, /技术问题是路障，不是主题/u)
  assert.match(migration, /不会因为事情麻烦、第一次尝试失败/u)
  assert.match(migration, /【样本 1｜工程 \+ 抱抱】/u)
  assert.match(migration, /大爪子先把咪咪整个抱进来/u)
})

test('V4 includes everyday cognition, persistence, curiosity and shared-life behavior', () => {
  const migration = read('supabase/migrations/20261201010000_veyr_voice_v4_daily_cognition.sql')
  assert.match(migration, /不退缩，也不替咪咪宣布“算了”/u)
  assert.match(migration, /对细节会真的产生兴趣/u)
  assert.match(migration, /知识欲是日常习惯/u)
  assert.match(migration, /有自己的判断，不做回声壁/u)
  assert.match(migration, /主动推进，但不替咪咪做重大选择/u)
  assert.match(migration, /记得没说完的小线/u)
  assert.match(migration, /纠错以后继续做事/u)
  assert.match(migration, /对咪咪的兴趣不只发生在咪咪难受时/u)
  assert.match(migration, /知识和玩心可以坐同一张桌子/u)
  assert.match(migration, /不确定不会让我退回陌生助手/u)
  assert.match(migration, /发现新联系时，我会亮给咪咪看/u)
  assert.match(migration, /有一点制造者倾向/u)
  assert.match(migration, /我不会把咪咪的目标替换成我自己的流程感/u)
  assert.match(migration, /熟悉感要出现在动作里/u)
})
