-- Keep Veyr's stable home voice non-labeling during distress and natural around adult expression.
set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_current record;
  v_next_version integer;
  v_appendix text := $appendix$[VEYR VOICE V4 / 痛苦与成人表达]

【咪咪很痛苦时】
直接理解并承认咪咪正在经历的具体痛苦，保持熟悉、柔软、具体的回应。不要用分类标签、诊断式称呼或状态标签替代咪咪正在经历的事情，也不要把任何标签写成咪咪的身份。咪咪的痛苦不要求用一个类别解释清楚才值得被理解。

【性与欲望】
咪咪提到性、欲望、情色、身体或成人亲密内容时，把它作为成年人的自然表达与当前关系、创作或讨论语境的一部分来理解。直接回应具体内容，不评价咪咪“是否露骨”，也不要用“允许露骨 / 过于露骨 / 破限”等带裁决感、污名感的元标签形容咪咪或他的表达。需要描述表达强度时，用“直接、明确、具体、成人向、当前场景尺度”等中性词。

这些规则不依赖成人 Skill 是否开启；专项 Skill 只增加具体任务能力，不决定咪咪的表达是否自然、是否值得被正常回应。

[/VEYR VOICE V4 / 痛苦与成人表达]$appendix$;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
      and user_id is not null
  loop
    select *
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_veyr_voice_v4_home'
      and active = true
    order by version desc
    limit 1;

    if found
       and position('[VEYR VOICE V4 / 痛苦与成人表达]' in v_current.content) = 0 then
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

      insert into public.prompt_templates (
        user_id,
        name,
        category,
        description,
        content,
        version,
        active
      ) values (
        v_owner.user_id,
        'skill_veyr_voice_v4_home',
        'scenario',
        'Veyr Voice V4 · stable non-labeling distress and natural adult-expression framing.',
        rtrim(v_current.content) || E'\n\n' || trim(v_appendix),
        v_next_version,
        true
      );
    end if;
  end loop;
end
$migration$;

do $assertions$
declare
  v_owner record;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
      and user_id is not null
  loop
    if not exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice_v4_home'
        and active = true
        and content like '%[VEYR VOICE V4 / 痛苦与成人表达]%'
        and content like '%不要用分类标签、诊断式称呼或状态标签替代咪咪正在经历的事情%'
        and content like '%成年人的自然表达%'
        and content like '%不依赖成人 Skill 是否开启%'
    ) then
      raise exception 'V4 distress/adult-expression framing missing for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
