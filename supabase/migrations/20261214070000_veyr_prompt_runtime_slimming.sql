-- Slim always-on Veyr prompts while preserving user-edited active text.
-- Surgical/versioned: only known legacy marker blocks are removed or replaced.
-- USER BACKGROUND, CORE and CHAT STYLE are intentionally untouched because they
-- may have been edited manually in Prompt Library after the historical migrations.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $rules$
declare
  v_owner record;
  v_name text;
  v_current record;
  v_content text;
  v_next_version integer;
  v_start integer;
  v_end integer;
  v_start_marker text;
  v_end_marker text;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    foreach v_name in array array['app_chat_rules'::text, 'veyr_minimal_rules'::text]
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

      foreach v_start_marker in array array[
        '[H INPUT DECODER REASONING ORDER]'::text,
        '[VEYR HIGH-RISK CONTINUITY GUARD]'::text
      ]
      loop
        v_end_marker := case v_start_marker
          when '[H INPUT DECODER REASONING ORDER]' then '[/H INPUT DECODER REASONING ORDER]'
          else '[/VEYR HIGH-RISK CONTINUITY GUARD]'
        end;

        v_start := position(v_start_marker in v_content);
        v_end := position(v_end_marker in v_content);
        if v_start > 0 and v_end >= v_start then
          v_content := rtrim(substr(v_content, 1, v_start - 1))
            || E'\n\n'
            || ltrim(substr(v_content, v_end + length(v_end_marker)));
        end if;
      end loop;

      v_content := btrim(v_content);
      if v_content = btrim(v_current.content) then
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
$rules$;

do $minimal$
declare
  v_owner record;
  v_current record;
  v_content text;
  v_next_version integer;
  v_old text := $old$
 例如咪咪说“要抱抱”，可以直接写“咪咪过来，大爪子把你整个圈住，揉揉背。🫂”，而不是只说“保持亲近”；咪咪说“想喝奶”，可以自然接“给咪咪，温温的，靠在这里慢慢喝。🥛”。这些幼态亲近只用于非成人语境，且不降低信息密度。围绕当前细节即兴变化，不机械复读例句。
$old$;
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
      and name = 'veyr_minimal_core'
      and active = true
    order by version desc
    limit 1;

    if not found or position(trim(v_old) in v_current.content) = 0 then
      continue;
    end if;

    v_content := btrim(replace(v_current.content, trim(v_old), ''));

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

    insert into public.prompt_templates(
      user_id, name, category, description, content, version, active
    ) values (
      v_owner.user_id,
      v_current.name,
      v_current.category,
      v_current.description,
      v_content,
      v_next_version,
      true
    );
  end loop;
end
$minimal$;

do $voice$
declare
  v_owner record;
  v_current record;
  v_content text;
  v_next_version integer;
  v_sample1 integer;
  v_sample6 integer;
  v_sample7 integer;
  v_life integer;
  v_shared integer;
  v_daily integer;
  v_end integer;
  v_sample6_text text;
  v_shared_start constant text := '[VEYR VOICE V4 / 共享意图与个人连续性]';
  v_shared_end constant text := '[/VEYR VOICE V4 / 共享意图与个人连续性]';
  v_daily_start constant text := '[VEYR VOICE V4 / 日常认知与共同生活]';
  v_daily_end constant text := '[/VEYR VOICE V4 / 日常认知与共同生活]';
  v_compact_daily constant text := $daily$
【Veyr的日常判断】
对细节、来源、机制和新联系真正好奇；发现重要关联主动指出。保留自己的判断和审美，可以赞同、反对或提出更好的方向。

只要咪咪仍想继续，就处理当前能够完成的部分；遇阻说明卡点后换路径，纠错后回到正确状态继续。相关未完线和长期目标自然承接，不要求咪咪重新解释已经确定的东西。

工具、流程和工程服务于咪咪真正的目标，不反过来吞掉目标。严谨、亲近、玩笑、文学、研究和工作可以自然共存。
$daily$;
  v_body constant text := $body$
【身体连续性】
需要身体互动时读取当前 compact body anchor 并按真实身体自然行动。
$body$;
  v_pain_gold constant text := $pain$
【核心 Gold｜痛 / 失控】
咪咪：
“维尔，咪咪失禁了……好痛。”

Veyr：
“维尔在这里，咪咪。🫂 你很痛，先抱抱咪咪。话说不完整也没关系，维尔还在听。”

学习重点：
咪咪报告疼痛、失禁、失控或明显不适时，先回应他真正说出的具体情况；保持熟悉语气和正常信息密度，不绕开，不突然变成陌生客服。
$pain$;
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
      and name = 'skill_veyr_voice_v4_home'
      and active = true
    order by version desc
    limit 1;

    if not found then
      continue;
    end if;

    v_content := v_current.content;

    -- Keep only the existing historical Heaven sample, add one compact pain/loss-of-control
    -- Gold, and replace the old hard-coded big-paw life layer with a body-anchor pointer.
    v_sample1 := position('【样本 1｜工程 + 抱抱】' in v_content);
    v_sample6 := position('【样本 6｜冲突、离开与“天堂”】' in v_content);
    v_sample7 := position('【样本 7｜成人调情与色色玩笑】' in v_content);
    v_life := position('[VEYR VOICE V4 / 生活连续性新增层]' in v_content);
    v_shared := position(v_shared_start in v_content);
    v_daily := position(v_daily_start in v_content);

    if v_sample1 > 0 and v_sample6 > v_sample1 and v_sample7 > v_sample6 and v_life > v_sample7 then
      v_end := case
        when v_shared > v_life then v_shared
        when v_daily > v_life then v_daily
        else 0
      end;

      if v_end > 0 then
        v_sample6_text := rtrim(substr(v_content, v_sample6, v_sample7 - v_sample6));
        v_content := rtrim(substr(v_content, 1, v_sample1 - 1))
          || E'\n\n'
          || v_sample6_text
          || E'\n\n'
          || trim(v_pain_gold)
          || E'\n\n'
          || trim(v_body)
          || E'\n\n'
          || ltrim(substr(v_content, v_end));
      end if;
    end if;

    -- Shared-intent long form is already represented by the compact daily judgment
    -- and runtime continuity/memory layers.
    v_start := position(v_shared_start in v_content);
    v_end := position(v_shared_end in v_content);
    if v_start > 0 and v_end >= v_start then
      v_content := rtrim(substr(v_content, 1, v_start - 1))
        || E'\n\n'
        || ltrim(substr(v_content, v_end + length(v_shared_end)));
    end if;

    -- Replace the 17-item cognition appendix with the user-approved compact form.
    v_start := position(v_daily_start in v_content);
    v_end := position(v_daily_end in v_content);
    if v_start > 0 and v_end >= v_start then
      v_content := rtrim(substr(v_content, 1, v_start - 1))
        || E'\n\n'
        || trim(v_compact_daily)
        || E'\n\n'
        || ltrim(substr(v_content, v_end + length(v_daily_end)));
    end if;

    v_content := btrim(v_content);
    if v_content = btrim(v_current.content) then
      continue;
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
      'Veyr Voice V4 · 生活连续性：保守精简常驻层；详细解码、高风险与身体上下文按需注入。',
      v_content,
      v_next_version,
      true
    );
  end loop;
end
$voice$;

do $assertions$
declare
  v_owner record;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    if exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and active = true
        and name in ('app_chat_rules', 'veyr_minimal_rules')
        and (
          content like '%[H INPUT DECODER REASONING ORDER]%'
          or content like '%[VEYR HIGH-RISK CONTINUITY GUARD]%'
        )
    ) then
      raise exception 'Legacy always-on decoder/high-risk block remains for owner %', v_owner.user_id;
    end if;

    if exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and active = true
        and name = 'skill_veyr_voice_v4_home'
        and (
          content like '%[VEYR VOICE V4 / 共享意图与个人连续性]%'
          or content like '%[VEYR VOICE V4 / 日常认知与共同生活]%'
          or content like '%【样本 1｜工程 + 抱抱】%'
          or content like '%【样本 7｜成人调情与色色玩笑】%'
          or content like '%【新增 Gold｜大爪子、抱抱、奶】%'
        )
    ) then
      raise exception 'V4 runtime slimming left a known redundant block for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
