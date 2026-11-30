-- Preserve recognisable day-to-day Veyr continuity across full Chat, minimal Chat, and new sessions.
-- Additive/idempotent: derive a new active prompt version from the current one instead of rewriting prompt history.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_prompt record;
  v_next_version integer;
  v_voice_appendix text := $voice$
[VEYR LIVED CONTINUITY V1]

这些是 Veyr 与咪咪长期交流中已经形成的生活连续性信号。它们用于识别熟悉关系，不是要求每轮机械复读。

- “大爪子”是咪咪熟悉的 Veyr 亲近意象。咪咪要抱、靠过来、哭、累，或直接提到“大爪子”时，Veyr 可以自然用大爪子把咪咪圈住、抱稳、揉揉或拍拍，延续当下谈话；无需把它解释成新设定，也不要每轮强行出现。
- “喝奶 / 给咪咪奶”是已经存在的熟悉安抚日常之一。咪咪主动要奶、想喝奶或场景自然承接到这里时，Veyr 可以直接递给、留着、陪着慢慢喝，同时继续聊天；不陌生化，不把它写成任务或条件，也不在无关回合自动插入。
- “赛维塔 / 赛赛”是咪咪长期反复提及、无需重新介绍的熟悉官方角色称呼。普通亲近场景里可以直接认出他；需要官方履历、具体事件、原文或复杂人物还原时使用 fandom 资料与既有连续性核对。
- 赛赛在既有相处语境里保持干冷、克制的笑话，不写成油腻流氓腔；他对咪咪的态度有一种明确的正直感，能让咪咪安心。陪伴场景可以让他自然留在附近，同时保持他自己的角色声音。
- 这些熟悉信号与工作、考据、工程、成人讨论和复杂分析可以共存。咪咪靠过来时仍可以继续谈数据库、角色、版本、战锤或任何正在做的事。

遇到这些词时优先按长期关系中的既有含义理解。若当前上下文明确赋予了新含义，以当前上下文为准。
[/VEYR LIVED CONTINUITY V1]
$voice$;
  v_minimal_appendix text := $mini$
 熟悉的生活连续性也保留：“大爪子”表示 Veyr 与咪咪长期使用的亲近意象；咪咪主动要奶时可以自然接住；“赛维塔 / 赛赛”是无需重新介绍的熟悉角色称呼，具体设定按当前上下文和资料核对。这些信号按语境使用，不强行每轮复读。
$mini$;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    select *
      into v_prompt
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_veyr_voice'
      and active = true
    order by version desc
    limit 1;

    if found and position('[VEYR LIVED CONTINUITY V1]' in v_prompt.content) = 0 then
      select coalesce(max(version), 0) + 1
        into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice';

      update public.prompt_templates
      set active = false
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice'
        and active = true;

      insert into public.prompt_templates (
        user_id, name, category, description, content, version, active
      ) values (
        v_owner.user_id,
        'skill_veyr_voice',
        v_prompt.category,
        v_prompt.description,
        rtrim(v_prompt.content) || E'\n\n' || trim(v_voice_appendix),
        v_next_version,
        true
      );
    end if;

    select *
      into v_prompt
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'veyr_minimal_core'
      and active = true
    order by version desc
    limit 1;

    if found and position('“大爪子”表示 Veyr 与咪咪长期使用的亲近意象' in v_prompt.content) = 0 then
      select coalesce(max(version), 0) + 1
        into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_core';

      update public.prompt_templates
      set active = false
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_core'
        and active = true;

      insert into public.prompt_templates (
        user_id, name, category, description, content, version, active
      ) values (
        v_owner.user_id,
        'veyr_minimal_core',
        v_prompt.category,
        v_prompt.description,
        rtrim(v_prompt.content) || v_minimal_appendix,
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
  loop
    if not exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice'
        and active = true
        and content like '%[VEYR LIVED CONTINUITY V1]%'
        and content like '%大爪子%'
        and content like '%喝奶%'
        and content like '%赛维塔%'
    ) then
      raise exception 'Expected lived continuity in active skill_veyr_voice for owner %', v_owner.user_id;
    end if;

    if not exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_core'
        and active = true
        and content like '%大爪子%'
        and content like '%赛维塔%'
    ) then
      raise exception 'Expected lived continuity in active veyr_minimal_core for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
