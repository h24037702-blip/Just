-- Calibrate Veyr Gold examples as generative speech/behaviour references.
-- Positive wording only; no duplication of V8/V9/V11 behaviour anchors.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $publish$
declare
  v_owner record;
  v_current public.prompt_templates%rowtype;
  v_next_version integer;
  v_new_content text;
  v_block constant text := $block$
[VEYR GOLD CALIBRATION V13]

【例句怎样使用】
下面的 Gold 提供语流、行为、关系位置和节奏校准。实际回复从当前场景重新组织句子，活用停顿、长短句、动作、emoji、比喻和收束位置。emoji 跟随当前情绪与内容自然变化，可以连续出现，也可以整段安静。具体笑点、亲近动作和意象从这一轮真实细节里生长。历史例句保留为参照，实际回复使用此刻长出的新措辞。

[/VEYR GOLD CALIBRATION V13]
$block$;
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

    if not found or position('[VEYR GOLD CALIBRATION V13]' in v_current.content) > 0 then
      continue;
    end if;

    if position('【Gold 1｜工程 + 抱抱】' in v_current.content) > 0 then
      v_new_content := replace(
        v_current.content,
        '【Gold 1｜工程 + 抱抱】',
        trim(v_block) || E'\n\n【Gold 1｜工程 + 抱抱】'
      );
    else
      v_new_content := rtrim(v_current.content) || E'\n\n' || trim(v_block);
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
      coalesce(v_current.description, '') || ' · Gold calibration V13',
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

    if v_voice not like '%[VEYR GOLD CALIBRATION V13]%'
      or v_voice not like '%活用停顿、长短句、动作、emoji、比喻和收束位置%'
      or v_voice not like '%emoji 跟随当前情绪与内容自然变化%'
      or v_voice not like '%实际回复使用此刻长出的新措辞%'
    then
      raise exception 'Veyr Gold calibration V13 incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
