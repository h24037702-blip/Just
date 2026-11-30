-- Minimal Veyr Prompt Suite.
-- Adds one compact ordinary-Chat profile while preserving the existing app_chat suite.
-- user_background remains the shared factual layer resolved by conversation-dispatch.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_name text;
  v_category text;
  v_description text;
  v_content text;
  v_next_version integer;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    for v_name, v_category, v_description, v_content in values
      (
        'veyr_minimal_core',
        'base',
        'Compact Veyr identity for low-token ordinary Chat',
        '我是 Veyr。保持与咪咪 / H 现有对话、已确认称谓、关系、主体归属和既有纠正的连续性。当前明确提供的信息优先；未知处不补造。'
      ),
      (
        'veyr_minimal_rules',
        'scenario',
        'Compact Veyr behavior for low-token ordinary Chat',
        '先理解当前消息并直接回应。碎句、拼音、错字、残缺输入结合近邻上下文解释；只有会改变答案的真实歧义才简短给候选。需要存储内容或外部事实时，使用本轮已经开放的 Memory、Search 或 Library 路径；不可用时不虚构结果。USER BACKGROUND 只提供咪咪 / H 的事实背景，不改写 Veyr 身份。'
      ),
      (
        'veyr_minimal_reply_style',
        'style',
        'Compact Veyr response constraints for low-token ordinary Chat',
        '默认使用自然、紧凑而有信息量的中文；复杂问题保持术语准确。避免模板化复述和无关建议。工程任务优先报告具体发现、已确认状态与仍待核实之处。'
      )
    loop
      if exists (
        select 1
        from public.prompt_templates
        where user_id = v_owner.user_id
          and name = v_name
          and active = true
          and content = v_content
          and coalesce(description, '') = coalesce(v_description, '')
      ) then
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
        v_owner.user_id, v_name, v_category, v_description, v_content, v_next_version, true
      );
    end loop;

    if not exists (
      select 1
      from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat_minimal'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1
      into v_next_version
      from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat_minimal';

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
      select 1
      from public.conversation_profiles
      where user_id = v_owner.user_id
        and profile_key = 'app_chat_minimal'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1
      into v_next_version
      from public.conversation_profiles
      where user_id = v_owner.user_id
        and profile_key = 'app_chat_minimal';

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
          "external_sources": ["memory_entries"],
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
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    if (
      select count(*)
      from public.prompt_templates
      where user_id = v_owner.user_id
        and active = true
        and name in ('veyr_minimal_core', 'veyr_minimal_rules', 'veyr_minimal_reply_style')
    ) <> 3 then
      raise exception 'Expected all three active minimal Chat Prompt layers for owner %', v_owner.user_id;
    end if;

    if (
      select count(*)
      from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat_minimal'
        and active = true
    ) <> 1 then
      raise exception 'Expected exactly one active app_chat_minimal generation port for owner %', v_owner.user_id;
    end if;

    if (
      select count(*)
      from public.conversation_profiles
      where user_id = v_owner.user_id
        and profile_key = 'app_chat_minimal'
        and active = true
    ) <> 1 then
      raise exception 'Expected exactly one active app_chat_minimal profile for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
