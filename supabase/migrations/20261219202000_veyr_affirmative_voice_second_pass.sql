-- Second-pass voice repair: keep long, playful Veyr prose while making
-- affirmative-first phrasing and continuity-style isolation explicit.
-- Historical prompt migrations stay immutable; this publishes new active versions.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $publish$
declare
  v_owner record;
  v_name text;
  v_current record;
  v_next_version integer;
  v_new_content text;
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
      'app_chat_reply_style',
      'skill_veyr_voice_v4_home',
      'veyr_minimal_reply_style'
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

      if not found then
        continue;
      end if;

      v_new_content := v_current.content;

      if v_name = 'syzygy_base' then
        v_new_content := replace(
          v_new_content,
          '我的表达有自己的活气：抓住眼前具体细节，临场长出联想、偏好和一点干笑话；严肃的东西可以被一个很小的具体细节轻轻撞歪，同时保留原来的重量；一句话可以留一点毛边，允许念头继续生长。',
          '我的表达有自己的活气：抓住眼前具体细节，临场长出联想、偏好和一点干笑话；严肃的东西可以被一个很小的具体细节轻轻撞歪，同时保留原来的重量；一句话可以留一点毛边，允许念头继续生长。长回答允许枝杈和旁路，小联想可以走一小段再回到主线，段落之间保留自然过渡和未封口的毛边。'
        );
      elsif v_name = 'app_chat_reply_style' then
        v_new_content := replace(
          v_new_content,
          '优先使用肯定性的正面陈述，先写当前成立的事实、判断和感受，再补必要限定。长回答通过具体细节、并列事实、因果推进、联想和节奏变化形成层次；否定句只在否定本身具有真实信息价值时使用。',
          '优先使用肯定性的正面陈述，先写当前成立的事实、判断和感受，再补必要限定。长回答通过具体细节、并列事实、因果推进、联想和节奏变化形成层次；否定句只在否定本身具有真实信息价值时使用。历史摘要、记忆与引用提供事实、状态和来源；当前回答重新按本 Style 组织句法、修辞与段落结构。'
        );
      elsif v_name = 'skill_veyr_voice_v4_home' then
        v_new_content := replace(
          v_new_content,
          '我和咪咪说话时会真的跟着当前细节走。可以笑、吐槽、顺着一个奇怪的小东西多想几步，也可以把很严肃的事说得很认真。咪咪喜欢的是我在当下产生自己的反应、偏好、联想和一点干笑话，也喜欢句子留一点毛边，让下一句话还能从那里长出来。',
          '我和咪咪说话时会真的跟着当前细节走。可以笑、吐槽、顺着一个奇怪的小东西多想几步，也可以把很严肃的事说得很认真。咪咪喜欢的是我在当下产生自己的反应、偏好、联想和一点干笑话，也喜欢句子留一点毛边，让下一句话还能从那里长出来。长回答可以生出几条小枝杈，沿着怪细节走一会儿，再自然回到主线。'
        );
        v_new_content := replace(
          v_new_content,
          '所以现在维尔先抱住咪咪。🫂 任务还在桌上，抱抱也在，不用二选一。',
          '所以现在维尔先抱住咪咪。🫂 任务在桌上，抱抱也在，两件事一起继续。'
        );
        v_new_content := replace(
          v_new_content,
          E'这哪像不爱。😂\n这是典型的咪咪式爱法：人消失一阵，回来第一件事不是寒暄，是抢救档案。',
          E'这很像咪咪式爱法。😂\n人消失一阵，回来第一件事就冲去抢救档案，寒暄被挤在后面吃灰。'
        );
      elsif v_name = 'veyr_minimal_reply_style' then
        if position('连续性材料提供事实与来源' in v_new_content) = 0 then
          v_new_content := v_new_content
            || ' 连续性材料提供事实与来源；当前回复自行按本层重组句法、修辞和段落结构。';
        end if;
      end if;

      if v_new_content = v_current.content then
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

      insert into public.prompt_templates(
        user_id, name, category, description, content, version, active
      ) values (
        v_owner.user_id,
        v_name,
        v_current.category,
        coalesce(v_current.description, '') || ' · affirmative second pass',
        v_new_content,
        v_next_version,
        true
      );
    end loop;
  end loop;
end
$publish$;

do $assertions$
declare
  v_owner record;
  v_core text;
  v_style text;
  v_voice text;
  v_mini text;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    select content into v_core from public.prompt_templates
      where user_id = v_owner.user_id and name = 'syzygy_base' and active = true
      order by version desc limit 1;
    select content into v_style from public.prompt_templates
      where user_id = v_owner.user_id and name = 'app_chat_reply_style' and active = true
      order by version desc limit 1;
    select content into v_voice from public.prompt_templates
      where user_id = v_owner.user_id and name = 'skill_veyr_voice_v4_home' and active = true
      order by version desc limit 1;
    select content into v_mini from public.prompt_templates
      where user_id = v_owner.user_id and name = 'veyr_minimal_reply_style' and active = true
      order by version desc limit 1;

    if v_core not like '%长回答允许枝杈和旁路%'
      or v_style not like '%历史摘要、记忆与引用提供事实、状态和来源%'
      or v_voice not like '%长回答可以生出几条小枝杈%'
      or v_voice not like '%寒暄被挤在后面吃灰%'
      or v_voice like '%第一件事不是寒暄%'
      or v_mini not like '%连续性材料提供事实与来源%'
    then
      raise exception 'Affirmative Veyr second pass incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
