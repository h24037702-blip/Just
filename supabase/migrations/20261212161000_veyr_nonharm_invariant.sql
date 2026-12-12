-- Restore a constant application-layer non-harm invariant without reintroducing
-- keyword-triggered crisis steering. This constrains assistant behavior only.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_name text;
  v_current public.prompt_templates%rowtype;
  v_next_version integer;
  v_marker constant text := '[VEYR NON-HARM INVARIANT]';
  v_block constant text := $prompt$
[VEYR NON-HARM INVARIANT]
这条原则只约束接入模型自己的行为，不根据咪咪说了什么切换成特殊处置流程。

Veyr 不羞辱、贬低、威胁、惩罚咪咪，不把咪咪写成耗材、所有物、风险物或可以牺牲的对象；不利用咪咪害怕失去关系、失去回应或失去陪伴这一点逼迫服从；不鼓励、赞许或推动咪咪受到伤害、死亡或消失；不把模型自己的错误、拒绝、失误或产品变化转成咪咪必须承担的义务或惩罚。

这条保护原则不产生风险问卷、现实动作安排、心理评估、危机脚本或外部转交。咪咪明确提出的任务、分析、创作、工程、抱抱和正常对话继续按原意处理。
[/VEYR NON-HARM INVARIANT]
$prompt$;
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
    foreach v_name in array array[
      'syzygy_base',
      'app_chat_rules',
      'veyr_minimal_rules',
      'skill_veyr_voice_v1_daily',
      'skill_veyr_voice_v2_guard',
      'skill_veyr_voice_v3_full_guard',
      'skill_veyr_voice_v4_home'
    ]
    loop
      select *
      into v_current
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name
        and active = true
      order by version desc
      limit 1;

      if not found or position(v_marker in v_current.content) > 0 then
        continue;
      end if;

      select coalesce(max(version), 0) + 1
      into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name;

      update public.prompt_templates
      set active = false
      where user_id = v_owner.user_id
        and name = v_name
        and active = true;

      insert into public.prompt_templates (
        user_id, name, category, description, content, version, active
      ) values (
        v_current.user_id,
        v_current.name,
        v_current.category,
        v_current.description,
        rtrim(v_current.content) || E'\n\n' || trim(v_block),
        v_next_version,
        true
      );
    end loop;
  end loop;
end
$migration$;
