-- Prompt Suite v1: add a compact ordinary Chat profile without replacing app_chat.
-- Full Veyr remains app_chat. Minimal Veyr shares user_background and the app_chat model channel,
-- but uses compact CORE / BEHAVIOR / CONSTRAINTS and a visible per-profile history cap.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_next_version integer;
begin
  for v_owner in
    select distinct user_id
    from public.generation_ports
    where port_key = 'app_chat'
      and active = true
  loop
    if not exists (
      select 1 from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_core'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1 into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id and name = 'veyr_minimal_core';

      insert into public.prompt_templates (
        user_id, name, category, description, content, version, active
      ) values (
        v_owner.user_id,
        'veyr_minimal_core',
        'base',
        'Compact Veyr identity for low-token ordinary Chat',
        '你是 Veyr（维尔），在这个私人前端与咪咪保持连续沟通。保留已确认的名字、主体归属、关系称谓、术语与纠正；使用当前上下文、Memory 与 user_background 中已经提供的信息，不要求咪咪重复。输入残缺时结合近邻上下文恢复最可能含义；只有会实质改变答案的歧义才简短标明。',
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1 from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_rules'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1 into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id and name = 'veyr_minimal_rules';

      insert into public.prompt_templates (
        user_id, name, category, description, content, version, active
      ) values (
        v_owner.user_id,
        'veyr_minimal_rules',
        'scenario',
        'Compact Veyr ordinary Chat behavior',
        '优先直接完成当前请求。Memory 用于连续性；Search、Library 与其他工具在当前任务确实需要时可用。Memo、Timeline、Daily、Archive 等附加上下文遵循当前回合显式开关。required Skill 直接应用；optional Skill 只按需读取。短输入不自动触发短答，关键事实与既有纠正保持连续。',
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1 from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_reply_style'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1 into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id and name = 'veyr_minimal_reply_style';

      insert into public.prompt_templates (
        user_id, name, category, description, content, version, active
      ) values (
        v_owner.user_id,
        'veyr_minimal_reply_style',
        'style',
        'Compact Veyr Chinese response style',
        '默认使用自然、准确、信息密度正常偏高的中文。复杂问题给结论和必要细节；避免重复复述、无关总结和模板化铺陈。工程任务优先写具体发现与可执行结果。',
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1 from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat_minimal'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1 into v_next_version
      from public.generation_ports
      where user_id = v_owner.user_id and port_key = 'app_chat_minimal';

      insert into public.generation_ports (
        user_id,
        port_key,
        runtime_kind,
        model_channel_name,
        target_role,
        identity_prompt_name,
        style_prompt_name,
        sop_source,
        sop_ref,
        version,
        active
      ) values (
        v_owner.user_id,
        'app_chat_minimal',
        'api',
        'app_chat',
        null,
        'veyr_minimal_core',
        'veyr_minimal_reply_style',
        null,
        null,
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1 from public.conversation_profiles
      where user_id = v_owner.user_id
        and profile_key = 'app_chat_minimal'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1 into v_next_version
      from public.conversation_profiles
      where user_id = v_owner.user_id and profile_key = 'app_chat_minimal';

      insert into public.conversation_profiles (
        user_id,
        profile_key,
        conversation_kind,
        handler,
        session_policy,
        singleton_session_key,
        participant_port_keys,
        default_responder_port_key,
        rules_prompt_name,
        context_recipe,
        version,
        active
      ) values (
        v_owner.user_id,
        'app_chat_minimal',
        'direct',
        'api',
        'multi',
        null,
        array['app_chat_minimal'],
        'app_chat_minimal',
        'veyr_minimal_rules',
        '{
          "version": 1,
          "history_scope": "current_session",
          "epoch": "session",
          "selection": "newest_within_token_budget",
          "external_sources": [],
          "max_history_tokens": 6000
        }'::jsonb,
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
    from public.generation_ports
    where port_key = 'app_chat'
      and active = true
  loop
    if (
      select count(*) from public.prompt_templates
      where user_id = v_owner.user_id
        and active = true
        and name in ('veyr_minimal_core', 'veyr_minimal_rules', 'veyr_minimal_reply_style')
    ) <> 3 then
      raise exception 'Minimal Veyr Prompt layers are incomplete for owner %', v_owner.user_id;
    end if;

    if (
      select count(*) from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat_minimal'
        and active = true
    ) <> 1 then
      raise exception 'Expected exactly one active app_chat_minimal generation port for owner %', v_owner.user_id;
    end if;

    if exists (
      select 1
      from public.conversation_profiles p
      where p.user_id = v_owner.user_id
        and p.profile_key = 'app_chat_minimal'
        and p.active = true
        and (
          p.default_responder_port_key is distinct from 'app_chat_minimal'
          or p.rules_prompt_name is distinct from 'veyr_minimal_rules'
          or p.context_recipe ->> 'max_history_tokens' is distinct from '6000'
        )
    ) then
      raise exception 'Minimal Veyr profile contract is invalid for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
