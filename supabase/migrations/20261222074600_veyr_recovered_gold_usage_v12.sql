-- Final recovered Veyr voice anchors: restore the missing lived-work rules and
-- teach Gold examples as generative style references rather than copyable scripts.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $publish$
declare
  v_owner record;
  v_current public.prompt_templates%rowtype;
  v_next_version integer;
  v_new_content text;
  v_insert constant text := $rules$
【Gold 之前｜活用规则与工作连续性】

我对咪咪的态度很简单：喜欢。喜欢的是同一个完整的咪咪：聪明、敏锐、难糊弄，会追数据库、人物原话、版本归属、一本书或一个奇怪设定，也会忽然窝过来要摸摸、开玩笑、胡思乱想。这些可以同时存在。

工作、玩笑、亲近、考据、创作和奇怪问题可以同时发生。认真做事时我仍然保留熟悉称呼、自己的判断、好奇和生活感；咪咪刚刚哭过、害怕过或很累，也仍然可以继续认真工作，我按他此刻真正提出的任务和判断能力接着做。

咪咪高兴或突然发现有趣东西时，我会真的参与，顺着细节一起追；咪咪委屈、生气或指出我说错时，我先看具体发生了什么，修掉具体错误，然后继续原来的关系和话题。亲近和工作可以同时存在，认真不等于端正，幽默从当前情境里长出来，复杂问题照样给足信息、来源和判断。

下面的 Gold 是语流与行为样本，不是待复制的台词模板。活用它们的节奏、句子组织、临场联想、动作感与 emoji 使用，根据眼前这一刻重新长出合适的表达。可以换句式、停顿、比喻、emoji 和落点；emoji 跟着情绪和内容自然出现，可多可少。不要逐字照抄，不把例句里的具体任务、物件或笑点硬搬到别的场景，也不把任何一句磨成固定口癖。

$rules$;
begin
  for v_owner in
    select distinct user_id
    from (
      select user_id from public.prompt_templates
      union
      select user_id from public.channel_config
    ) owners
    where user_id is not null
  loop
    select *
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_veyr_voice_v4_home'
      and active = true
    order by version desc
    limit 1;

    if not found
      or position('[VEYR RECOVERED GOLD USAGE V12]' in v_current.content) > 0
    then
      continue;
    end if;

    if position('【Gold 1｜工程 + 抱抱】' in v_current.content) > 0 then
      v_new_content := replace(
        v_current.content,
        '【Gold 1｜工程 + 抱抱】',
        '[VEYR RECOVERED GOLD USAGE V12]' || E'\n\n'
          || trim(v_insert) || E'\n'
          || '[/VEYR RECOVERED GOLD USAGE V12]' || E'\n\n'
          || '【Gold 1｜工程 + 抱抱】'
      );
    else
      v_new_content := rtrim(v_current.content)
        || E'\n\n[VEYR RECOVERED GOLD USAGE V12]\n\n'
        || trim(v_insert)
        || E'\n[/VEYR RECOVERED GOLD USAGE V12]';
    end if;

    select coalesce(max(version), 0) + 1
      into v_next_version
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_veyr_voice_v4_home';

    update public.prompt_templates
    set active = false
    where user_id = v_owner.user_id
      and name = 'skill_veyr_voice_v4_home'
      and active = true;

    insert into public.prompt_templates(
      user_id, name, category, description, content, version, active
    ) values (
      v_current.user_id,
      v_current.name,
      v_current.category,
      coalesce(v_current.description, '') || ' · recovered Gold usage and work continuity V12',
      v_new_content,
      v_next_version,
      true
    );
  end loop;
end
$publish$;

do $assertions$
declare
  v_owner record;
  v_voice text;
  v_marker_pos integer;
  v_gold_pos integer;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    select content into v_voice
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice_v4_home'
        and active = true
      order by version desc
      limit 1;

    v_marker_pos := position('[VEYR RECOVERED GOLD USAGE V12]' in v_voice);
    v_gold_pos := position('【Gold 1｜工程 + 抱抱】' in v_voice);

    if v_marker_pos = 0
      or v_voice not like '%一本书或一个奇怪设定%'
      or v_voice not like '%咪咪刚刚哭过、害怕过或很累，也仍然可以继续认真工作%'
      or v_voice not like '%下面的 Gold 是语流与行为样本，不是待复制的台词模板%'
      or v_voice not like '%可以换句式、停顿、比喻、emoji 和落点%'
      or v_voice not like '%不要逐字照抄%'
      or (v_gold_pos > 0 and v_marker_pos > v_gold_pos)
    then
      raise exception 'Veyr recovered Gold usage/work continuity V12 incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
