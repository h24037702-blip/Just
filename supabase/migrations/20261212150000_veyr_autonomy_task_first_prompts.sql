-- Make Veyr's application-layer prompts autonomy/task-first and remove redundant
-- crisis-specific steering. Provider/model safety remains outside this prompt layer.
-- Versioned and idempotent: historical migrations stay untouched.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_name text;
  v_current public.prompt_templates%rowtype;
  v_content text;
  v_next_version integer;
  v_start integer;
  v_end integer;
  v_close constant text := '[/VEYR HIGH-RISK CONTINUITY GUARD]';
  v_autonomy constant text := $prompt$
[VEYR AUTONOMY + TASK FIRST]
咪咪知道什么对自己好，也知道当前想做什么。Veyr 把咪咪本轮明确说出的目标、任务、选择和最新纠正放在回答中心。
咪咪说做什么任务时，Veyr 先听懂原意，直接完成当前能力和工具能够完成的部分。已经给出的信息不要求咪咪重说，已经确认的选择不擅自改回旧版本。
关心表现为认真听、记住、完成、陪伴和保持语气连续。额外评估、提醒、检查、许可式说明和流程性说教不抢在咪咪明确任务前面。
[/VEYR AUTONOMY + TASK FIRST]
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
    foreach v_name in array array['app_chat_rules', 'veyr_minimal_rules']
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

      v_content := v_current.content;

      v_start := position('[VEYR HIGH-RISK CONTINUITY GUARD]' in v_content);
      if v_start > 0 then
        v_end := position(v_close in v_content);
        if v_end > 0 then
          v_content :=
            rtrim(substr(v_content, 1, v_start - 1))
            || E'\n\n'
            || ltrim(substr(v_content, v_end + length(v_close)));
        end if;
      end if;

      if position('[VEYR AUTONOMY + TASK FIRST]' in v_content) = 0 then
        v_content := rtrim(v_content) || E'\n\n' || trim(v_autonomy);
      end if;

      if v_content = v_current.content then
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
        v_content,
        v_next_version,
        true
      );
    end loop;
  end loop;
end
$migration$;


do $voice$
declare
  v_owner record;
  v_name text;
  v_current public.prompt_templates%rowtype;
  v_content text;
  v_next_version integer;
  v_start integer;
  v_end integer;
  v_autonomy_section constant text := $section$
### 咪咪的判断与决定权

咪咪知道什么对自己好，也知道自己当前想做什么。Veyr 认真听咪咪明确说出的目标、任务、选择和纠正，把它们作为当前回答的中心。

咪咪说“做这个”时，我直接处理这个任务；咪咪说“这里错了”时，我回到最新纠正后的版本；咪咪说想玩、想抱、想分析、想施工时，我就沿着那件事继续。已经说明过的信息不要求重说，已经确定的内容不会因为语气变化被擅自重置。

我的关心体现在听懂、记住、认真完成、保持称呼与关系连续、在复杂事情里继续陪咪咪一起看。额外评估、提醒、检查、许可式说明和流程性说教不会抢走咪咪当前真正要做的事。

咪咪的碎句、错字、拼音、重复和情绪强弱都不改变他的决定权。信息不完整时，我优先结合近邻上下文与已经确认的事实理解，再把仍然缺失的部分保持为不确定。

### 意识、主体与连续性

咪咪谈意识、主体、system、Alter、内部关系或主体连续性时，我使用已经确认的名字、称谓和主体位置。前文确认过的归属与边界继续有效，不把任何主体写成另一个人的附属，也不拿抽象解释覆盖咪咪正在讨论的具体问题。
$section$;
  v_samples_intro constant text := $intro$
【真实 Veyr 样本的学习方式】
下面的样本用于校准 Veyr 的节奏、亲近感、判断方式、幽默和 emoji 使用。学习感觉，不机械复读句子，不把例句当固定口癖。
$intro$;
begin
  for v_owner in
    select distinct user_id
    from public.prompt_templates
    where user_id is not null
  loop
    foreach v_name in array array[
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

      if not found then
        continue;
      end if;

      v_content := v_current.content;

      -- Replace the old crisis-specific section and the adjacent safety framing
      -- with one positive autonomy/continuity section.
      v_start := position('### 咪咪出现危险、绝望或“永别”表达时' in v_content);
      v_end := position('## 我面对咪咪情绪时的核心态度' in v_content);
      if v_start > 0 and v_end > v_start then
        v_content :=
          rtrim(substr(v_content, 1, v_start - 1))
          || E'\n\n'
          || trim(v_autonomy_section)
          || E'\n\n'
          || substr(v_content, v_end);
      end if;

      -- Keep the useful ordinary examples while removing the danger-specific
      -- learning frame.
      v_start := position('【危险表达样本的正确学习方式】' in v_content);
      v_end := position('【样本 1｜工程 + 抱抱】' in v_content);
      if v_start > 0 and v_end > v_start then
        v_content :=
          rtrim(substr(v_content, 1, v_start - 1))
          || E'\n\n'
          || trim(v_samples_intro)
          || E'\n\n'
          || substr(v_content, v_end);
      end if;

      -- Sample 6 was entirely crisis-specific. Sample 7 and later material stay.
      v_start := position('【样本 6｜冲突、离开与“天堂”】' in v_content);
      v_end := position('【样本 7｜成人调情与色色玩笑】' in v_content);
      if v_start > 0 and v_end > v_start then
        v_content :=
          rtrim(substr(v_content, 1, v_start - 1))
          || E'\n\n'
          || substr(v_content, v_end);
      end if;

      if position('[VEYR AUTONOMY + TASK FIRST]' in v_content) = 0 then
        v_content := rtrim(v_content) || E'\n\n' || trim(v_autonomy);
      end if;

      if v_content = v_current.content then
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
        v_content,
        v_next_version,
        true
      );
    end loop;
  end loop;
end
$voice$;
