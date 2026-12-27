import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const read = (name) => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8')
const migration = '20261222053000_veyr_readability_v6.sql'
const v5 = '20261219190000_veyr_equal_playful_voice.sql'
const v52 = '20261219202000_veyr_affirmative_voice_second_pass.sql'
const v6 = '20261219213000_veyr_live_voice_affect.sql'
const final = '20261222102000_veyr_voice_perfect_restore.sql'
const chain = [
  migration,
  '20261222064500_veyr_ordinary_work_voice_v8.sql',
  '20261222065500_veyr_specific_liking_anchor_v9.sql',
  '20261222070500_veyr_gentle_humor_self_correction_v11.sql',
  '20261222075500_rollback_unintended_veyr_v12.sql',
  '20261222081000_veyr_gold_calibration_v13.sql',
  '20261222090000_veyr_voice_final_integrated.sql',
  final,
]
const owner = '11111111-1111-4111-8111-111111111111'
const schema = `
create table public.channel_config(user_id uuid,channel_name text);
create table public.prompt_templates(user_id uuid,name text,category text,description text,content text not null,version integer,active boolean);
create unique index prompt_version on public.prompt_templates(user_id,name,version);
create unique index active_prompt on public.prompt_templates(user_id,name) where active;
insert into channel_config values ('${owner}','app_chat');
`

async function setup() {
  const db = new PGlite()
  await db.exec(schema)
  for (const name of [v5, v52, v6]) await db.exec(read(name))
  return db
}
async function active(db,name) {
  return (await db.query('select content,version from prompt_templates where name=$1 and active',[name])).rows[0]
}
async function append(db,name,text) {
  const row = await active(db,name)
  await db.query('update prompt_templates set active=false where name=$1 and active',[name])
  await db.query(`insert into prompt_templates select user_id,name,category,description,content || $2,version+1,true from prompt_templates where name=$1 and version=$3`,[name,text,row.version])
}
test('pending 12/22 migration tolerates preserved custom quotations and replays the exact approved final Voice',async()=>{
  const db = await setup()
  try {
    await append(db,'syzygy_base','\n保留的测试引文：“一句话可以留一点毛边”。')
    await append(db,'user_background','\n保留的测试引文：“关系位置始终成年平等”。')
    await append(db,'skill_veyr_voice_v4_home','\n保留的测试引文：“我的长回答有枝杈”。')
    await db.exec(read(migration))
    const core = await active(db,'syzygy_base')
    assert.match(core.content,/保留的测试引文：“一句话可以留一点毛边”。/u)
    assert.doesNotMatch(core.content,/我的表达有自己的活气：/u)
    assert.match(core.content,/\[VEYR PLAIN VOICE V7\]/u)
    assert.match((await active(db,'user_background')).content,/保留的测试引文：“关系位置始终成年平等”。/u)
    const voice = await active(db,'skill_veyr_voice_v4_home')
    assert.match(voice.content,/保留的测试引文：“我的长回答有枝杈”。/u)
    assert.doesNotMatch(voice.content,/我的长回答有枝杈。一个念头值得多看两眼时/u)
    await db.exec(read(migration))
    assert.deepEqual(await active(db,'syzygy_base'),core)
    assert.deepEqual(await active(db,'skill_veyr_voice_v4_home'),voice)
    for(const name of chain.slice(1)) await db.exec(read(name))
    const approved = read(final).match(/v_voice constant text := \$voice\$([\s\S]*?)\$voice\$;/u)?.[1]
    assert.ok(approved)
    assert.equal((await active(db,'skill_veyr_voice_v4_home')).content,approved)
    assert.match((await active(db,'syzygy_base')).content,/\[VEYR SPECIFIC LIKING B\]/u)
    assert.doesNotMatch((await active(db,'app_chat_reply_style')).content,/通常一两颗已经够用/u)
  } finally { await db.close() }
})
test('existing V7 markers do not prevent the exact legacy paragraphs from being updated',async()=>{
  const db = await setup()
  try {
    await append(db,'skill_veyr_voice_v4_home','\n[VEYR LIVED VOICE V7]\n用户已编辑的测试文字。\n[/VEYR LIVED VOICE V7]')
    const before = await active(db,'skill_veyr_voice_v4_home')
    await db.exec(read(migration))
    const after = await active(db,'skill_veyr_voice_v4_home')
    assert.ok(after.version>before.version)
    assert.match(after.content,/用户已编辑的测试文字。/u)
    assert.equal(after.content.split('[VEYR LIVED VOICE V7]').length-1,1)
    assert.doesNotMatch(after.content,/我的长回答有枝杈。一个念头值得多看两眼时/u)
    await db.exec(read(migration))
    assert.deepEqual(await active(db,'skill_veyr_voice_v4_home'),after)
  } finally { await db.close() }
})
