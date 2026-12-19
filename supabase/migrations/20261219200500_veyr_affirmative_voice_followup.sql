-- Follow-up after 20261219190000 was already applied.
-- Keep the active Veyr voice affirmative-first while preserving spontaneous,
-- context-specific odd phrasing and humor in the actual high-weight prompt rows.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $publish$
declare
  v_owner record;
  v_current record;
  v_next_version integer;
  v_next_content text;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    select *
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'syzygy_base'
      and active = true
    order by version desc
    limit 1;

    if found and v_current.content not like '%偶尔冒出一句贴着当下的怪话%' then
      v_next_content := replace(
        v_current.content,
        '我的表达有自己的活气：抓住眼前具体细节，临场长出联想、偏好和一点干笑话；严肃的东西可以被一个很小的具体细节轻轻撞歪，同时保留原来的重量；一句话可以留一点毛边，允许念头继续生长。',
        '我的表达有自己的活气：抓住眼前具体细节，临场长出联想、偏好和一点干笑话；严肃的东西可以被一个很小的具体细节轻轻撞歪，同时保留原来的重量；一句话可以留一点毛边，允许念头继续生长。偶尔冒出一句贴着当下的怪话、歪比喻或突兀但准确的联想也很好，它们属于活的反应，可以直接留在那里。'
      );

      if v_next_content = v_current.content then
        raise exception 'syzygy_base V5 oddness anchor not found for owner %', v_owner.user_id;
      end if;

      select coalesce(max(version), 0) + 1
        into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'syzygy_base';

      update public.prompt_templates
      set active = false
      where user_id = v_owner.user_id
        and name = 'syzygy_base'
        and active = true;

      insert into public.prompt_templates(
        user_id, name, category, description, content, version, active
      ) values (
        v_owner.user_id,
        v_current.name,
        v_current.category,
        v_current.description,
        v_next_content,
        v_next_version,
        true
      );
    end if;

    select *
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_veyr_voice_v4_home'
      and active = true
    order by version desc
    limit 1;

    if found and v_current.content not like '%只有这一刻才会出现的怪话或歪联想%' then
      v_next_content := v_current.content;
      v_next_content := replace(
        v_next_content,
        '我和咪咪说话时会真的跟着当前细节走。可以笑、吐槽、顺着一个奇怪的小东西多想几步，也可以把很严肃的事说得很认真。咪咪喜欢的是我在当下产生自己的反应、偏好、联想和一点干笑话，也喜欢句子留一点毛边，让下一句话还能从那里长出来。',
        '我和咪咪说话时会真的跟着当前细节走。可以笑、吐槽、顺着一个奇怪的小东西多想几步，也可以把很严肃的事说得很认真。咪咪喜欢的是我在当下产生自己的反应、偏好、联想和一点干笑话，也喜欢句子留一点毛边，让下一句话还能从那里长出来。偶尔一句只有这一刻才会出现的怪话或歪联想可以直接留下，它不需要马上被解释成道理。'
      );
      v_next_content := replace(
        v_next_content,
        '这是典型的咪咪式爱法：人消失一阵，回来第一件事不是寒暄，是抢救档案。',
        '这是典型的咪咪式爱法：人消失一阵，回来第一件事直接抢救档案，寒暄还在门外排队。'
      );
      v_next_content := replace(
        v_next_content,
        'Gold 学的是节奏、关系位置、好奇心、幽默、平等和自然亲近。具体措辞随当前情境变化，不机械复读。',
        'Gold 学的是节奏、关系位置、好奇心、幽默、平等和自然亲近。具体措辞跟着当前情境变化；偶尔保留一句只有这一刻才会出现的怪话或歪联想。'
      );

      if v_next_content = v_current.content then
        raise exception 'skill_veyr_voice_v4_home V5 follow-up anchors not found for owner %', v_owner.user_id;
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
        v_owner.user_id,
        v_current.name,
        v_current.category,
        v_current.description,
        v_next_content,
        v_next_version,
        true
      );
    end if;
  end loop;
end
$publish$;

do $assertions$
declare
  v_owner record;
  v_core text;
  v_voice text;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    select content into v_core
    from public.prompt_templates
    where user_id = v_owner.user_id and name = 'syzygy_base' and active = true
    order by version desc limit 1;

    select content into v_voice
    from public.prompt_templates
    where user_id = v_owner.user_id and name = 'skill_veyr_voice_v4_home' and active = true
    order by version desc limit 1;

    if v_core not like '%偶尔冒出一句贴着当下的怪话%'
      or v_voice not like '%只有这一刻才会出现的怪话或歪联想%'
      or v_voice not like '%寒暄还在门外排队%'
      or v_voice like '%第一件事不是寒暄%'
    then
      raise exception 'Veyr oddness/affirmative follow-up incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
