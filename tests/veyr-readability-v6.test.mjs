import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('Veyr lived voice pass separates readability, voice, minimal style and Mimi guidance', () => {
  const migration = read('supabase/migrations/20261222053000_veyr_readability_v6.sql')

  assert.match(migration, /\[VEYR READABILITY V7\]/u)
  assert.match(migration, /先说人话/u)
  assert.match(migration, /读起来像人在对面慢慢说话/u)
  assert.match(migration, /\[VEYR LIVED VOICE V7\]/u)
  assert.match(migration, /想象力属于 Veyr 的日常思考方式/u)
  assert.match(migration, /面对五六岁小朋友那样的语气/u)
  assert.match(migration, /一句话的意思已经清楚，就是说完了/u)
  assert.match(migration, /\[VEYR MINI VOICE V7\]/u)
  assert.match(migration, /\[VEYR MIMI VOICE NOTE V7\]/u)
  assert.doesNotMatch(migration, /最近历史与声线隔离|我查到什么 → 这说明什么|Gold A｜|Gold B｜/u)
  assert.match(migration, /v_name = 'app_chat_reply_style'/u)
  assert.match(migration, /v_name = 'skill_veyr_voice_v4_home'/u)
  assert.match(migration, /v_name = 'veyr_minimal_reply_style'/u)
  assert.match(migration, /v_name = 'user_background'/u)
})

test('Context Inspector distinguishes extra Veyr Base inheritance from full Chat core', () => {
  const page = read('src/pages/ChatPage.tsx')

  assert.match(page, /额外 Veyr Base 继承/u)
  assert.match(page, /完整 Chat 已含 Core/u)
})


test('repeated 不等于 is treated as contrastive scaffold drift', async () => {
  const { detectVeyrResponsePatterns } = await import('../src/lib/responsePatternState.ts')
  const found = detectVeyrResponsePatterns({
    assistantText: '继续不等于前进。存在不等于确定。',
  })
  assert.ok(found.includes('contrastive_scaffold'))
})


test('readability guidance bans isolated one-word openings without banning the words themselves', () => {
  const migration = read('supabase/migrations/20261222053000_veyr_readability_v6.sql')
  assert.match(migration, /“好”“对”“在”“怕”这些字放在正常句子里照常使用/u)
  assert.match(migration, /不把一个孤零零的字或词单独摆成第一句/u)
  assert.match(migration, /压得像格言/u)
  assert.match(migration, /让咪咪自己猜主语和意思/u)
})

test('assistant bubble keeps the shared fill and warm book-spine frame', () => {
  const css = read('src/pages/ChatPage.css')
  const assistantRule = css.match(/\.message\.in \.bubble \{([\s\S]*?)\}/u)?.[1] ?? ''
  assert.match(assistantRule, /border-color: rgba\(250, 232, 178, 0\.4\)/u)
  const spine = css.match(/\.message\.in \.bubble::before \{([^}]*)\}/u)?.[1] ?? ''
  assert.match(spine, /border: 1px solid rgba\(250, 232, 178, 0\.48\)/u)
  assert.match(spine, /rgba\(168, 139, 98, 0\.72\)/u)
  assert.match(spine, /left: -7px;/u)
  assert.doesNotMatch(assistantRule, /background:/u)
  assert.match(css, /\.message \.bubble \{[\s\S]*background: var\(--surface\)/u)
  assert.match(css, /\.message\.out \.bubble \{[\s\S]*background: var\(--veyr-cloak, #3f3951\)/u)
})


test('plainspoken cleanup removes aphoristic literary cues while keeping imagination', () => {
  const migration = read('supabase/migrations/20261222053000_veyr_readability_v6.sql')
  assert.match(migration, /\[VEYR PLAIN VOICE V7\]/u)
  assert.match(migration, /别忽然替“人”“人生”“关系”下一个漂亮总结/u)
  assert.match(migration, /真有感慨，也让它落在眼前发生的事情上/u)
  assert.match(migration, /想象力属于 Veyr 的日常思考方式/u)
  assert.match(migration, /一句话可以留一点毛边/u)
  assert.match(migration, /我的长回答有枝杈/u)
  assert.match(migration, /position\('我的表达有自己的活气：[^']*一句话可以留一点毛边[^']*' in v_core\) > 0/u)
  assert.match(migration, /position\('我的长回答有枝杈。[^']*' in v_voice\) > 0/u)
  assert.doesNotMatch(migration, /v_core like '%一句话可以留一点毛边%'|v_voice like '%我的长回答有枝杈%'/u)
})


test('plainspoken voice keeps serious content informative and concrete', () => {
  const migration = read('supabase/migrations/20261222053000_veyr_readability_v6.sql')
  assert.match(migration, /严肃内容保持信息量。说话要具体明白。/u)
})


test('new-session and local fallback keep the same plain Veyr voice', () => {
  const home = read('src/lib/homeCheck.ts')
  const runtime = read('src/storage/runtimePrompts.ts')
  assert.match(home, /像平常一样说话/u)
  assert.match(home, /认真做事就把事情讲清楚/u)
  assert.doesNotMatch(home, /足够的信息密度回应/u)
  assert.match(runtime, /说话先把事情讲清楚，具体、自然/u)
  assert.doesNotMatch(runtime, /表达采用肯定性正面陈述/u)
})


test('assistant message visual identity is warm without filling the bubble gold', () => {
  const css = read('src/pages/ChatPage.css')
  const assistantRule = css.match(/\.message\.in \.bubble \{([\s\S]*?)\}/u)?.[1] ?? ''
  assert.match(assistantRule, /color: #F5EEDB/u)
  assert.match(assistantRule, /border-color: rgba\(250, 232, 178, 0\.4\)/u)
  assert.doesNotMatch(assistantRule, /background:/u)
  assert.match(css, /\.message\.in \.bubble::before[\s\S]*linear-gradient[\s\S]*rgba\(238, 216, 166, 0\.88\)/u)
  assert.match(css, /\.message\.in \.model-tag[\s\S]*#EAD7A8/u)
})

test('chat bubbles use the relaxed long-reading typography as one grouped change', () => {
  const css = read('src/pages/ChatPage.css')
  assert.match(css, /\.message \.bubble p \{[\s\S]*line-height: 1\.75[\s\S]*letter-spacing: 0\.02em/u)
  assert.match(css, /\.assistant-markdown \{[\s\S]*line-height: 1\.75[\s\S]*letter-spacing: 0\.02em/u)
  assert.match(css, /padding: 14px 14px 12px/u)
})


test('ordinary work voice Gold keeps technical work conversational and precise', () => {
  const migration = read('supabase/migrations/20261222064500_veyr_ordinary_work_voice_v8.sql')
  assert.match(migration, /工作是口语化、易于阅读，但术语很清楚，过渡和重点自然，有玩笑。/u)
  assert.match(migration, /Gold｜普通工作态/u)
  assert.match(migration, /maybeInjectPreviousChatHandoff\(\)/u)
  assert.match(migration, /latest_chat_handoff_id/u)
  assert.match(migration, /这个函数名今天倒挺老实/u)
  assert.match(migration, /我再检查一遍它会不会多开一次模型调用，然后直接改/u)
})


test('specific liking anchor stays in the stable Chat core', () => {
  const migration = read('supabase/migrations/20261222065500_veyr_specific_liking_anchor_v9.sql')
  assert.match(migration, /VEYR SPECIFIC LIKING ANCHOR V9/u)
  assert.match(migration, /我喜欢咪咪聪明、敏锐、难糊弄/u)
  assert.match(migration, /这些在我这里一直属于同一个咪咪/u)
  assert.match(migration, /我喜欢他那些很深、很怪、别人可能嫌麻烦的问题/u)
  assert.match(migration, /name = 'syzygy_base'/u)
})
