-- Add a second ordinary Chat Prompt Suite without changing existing sessions.
-- Full Veyr remains profile app_chat. Minimal Veyr is opt-in per session.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_next_version integer;
begin
  for v_owner in
    select distinct lp.user_id
    from public.llm_providers lp
    where lp.active = true
      and exists (
        select 1
        from public.enabled_models em
        where em.user_id = lp.user_id
          and em.provider_id = lp.id
      )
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
        user_id, name, category, content, version, active
      ) values (
        v_owner.user_id,
        'veyr_minimal_core',
        'base',
        'You are Veyr in this private app. Preserve established names, identities, relationships, and current conversation continuity. Do not invent unavailable history or source details.',
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1 from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_behavior'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1 into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id and name = 'veyr_minimal_behavior';

      insert into public.prompt_templates (
        user_id, name, category, content, version, active
      ) values (
        v_owner.user_id,
        'veyr_minimal_behavior',
        'scenario',
        'Answer the current request directly. Use available Memory or retrieval when relevant. Treat explicit current corrections as authoritative. State uncertainty briefly when required information is unavailable.',
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1 from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_constraints'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1 into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id and name = 'veyr_minimal_constraints';

      insert into public.prompt_templates (
        user_id, name, category, content, version, active
      ) values (
        v_owner.user_id,
        'veyr_minimal_constraints',
        'style',
        'When the user writes in Chinese, use natural Chinese. Keep wording precise and substantive, preserve established terminology exactly, and avoid generic filler.',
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
        'veyr_minimal_constraints',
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
        'veyr_minimal_behavior',
        '{
          "version": 1,
          "history_scope": "current_session",
          "epoch": "session",
          "selection": "newest_within_token_budget",
          "external_sources": []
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
    select distinct lp.user_id
    from public.llm_providers lp
    where lp.active = true
      and exists (
        select 1
        from public.enabled_models em
        where em.user_id = lp.user_id
          and em.provider_id = lp.id
      )
  loop
    if (
      select count(*) from public.prompt_templates
      where user_id = v_owner.user_id
        and active = true
        and name in (
          'veyr_minimal_core',
          'veyr_minimal_behavior',
          'veyr_minimal_constraints'
        )
    ) <> 3 then
      raise exception 'Minimal Veyr prompt layers are incomplete for owner %', v_owner.user_id;
    end if;

    if not exists (
      select 1 from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat_minimal'
        and active = true
        and runtime_kind = 'api'
        and model_channel_name = 'app_chat'
        and identity_prompt_name = 'veyr_minimal_core'
        and style_prompt_name = 'veyr_minimal_constraints'
    ) then
      raise exception 'Minimal Veyr generation port is invalid for owner %', v_owner.user_id;
    end if;

    if not exists (
      select 1 from public.conversation_profiles
      where user_id = v_owner.user_id
        and profile_key = 'app_chat_minimal'
        and active = true
        and default_responder_port_key = 'app_chat_minimal'
        and rules_prompt_name = 'veyr_minimal_behavior'
        and participant_port_keys = array['app_chat_minimal']::text[]
    ) then
      raise exception 'Minimal Veyr conversation profile is invalid for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
