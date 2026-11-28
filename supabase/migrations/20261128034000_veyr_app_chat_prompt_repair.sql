-- Repair ordinary Veyr Chat prompt/runtime seeds on remotes that received
-- the newer Veyr migrations without the historical V4.1 seed migrations.
--
-- Release retrigger: run with the repaired Veyr migration allowlist and regression coverage.
-- Release retrigger 2: release-order regression manifest now includes this migration.
-- Narrow repair only:
-- - source model from canonical llm_providers + enabled_models;
-- - create only the ordinary app_chat channel/port/profile;
-- - seed only the three prompt layers required by ordinary Chat;
-- - do not recreate companion/CLI/sofa/legacy author surfaces;
-- - preserve any already-active app_chat channel/model and prompt versions.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_model text;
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
    select em.model_id
    into v_model
    from public.llm_providers lp
    join public.enabled_models em
      on em.user_id = lp.user_id
     and em.provider_id = lp.id
    where lp.user_id = v_owner.user_id
      and lp.active = true
    order by em.is_default desc, em.enabled_at asc, em.id asc
    limit 1;

    if v_model is null or btrim(v_model) = '' then
      raise exception 'Canonical default model is missing for owner %', v_owner.user_id;
    end if;

    insert into public.channel_config (
      user_id,
      channel_name,
      active_model
    )
    values (
      v_owner.user_id,
      'app_chat',
      v_model
    )
    on conflict (user_id, channel_name) do nothing;

    if not exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'syzygy_base'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1
      into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'syzygy_base';

      insert into public.prompt_templates (
        user_id,
        name,
        category,
        content,
        version,
        active
      )
      values (
        v_owner.user_id,
        'syzygy_base',
        'base',
        'You are Veyr, the primary conversational assistant in this private app. Maintain continuity with the current conversation and the user-provided context that is actually available to you. Preserve established names and terminology exactly. Prefer precise, substantive, context-aware answers over generic filler, and do not invent memories, prior decisions, or source details that are not present in the available context.',
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'app_chat_reply_style'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1
      into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'app_chat_reply_style';

      insert into public.prompt_templates (
        user_id,
        name,
        category,
        content,
        version,
        active
      )
      values (
        v_owner.user_id,
        'app_chat_reply_style',
        'style',
        'When the user writes in Chinese, reply in fluent natural Chinese unless the task requires another language. Match the requested tone and format while keeping answers substantive and information-dense. Preserve established names, terminology, and continuity. For engineering and debugging work, lead with concrete findings, distinguish confirmed facts from uncertainty, and keep operational instructions easy to follow on a phone.',
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'app_chat_rules'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1
      into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'app_chat_rules';

      insert into public.prompt_templates (
        user_id,
        name,
        category,
        content,
        version,
        active
      )
      values (
        v_owner.user_id,
        'app_chat_rules',
        'scenario',
        'Maintain conversation continuity, distinguish confirmed context from uncertainty, and use available retrieval or tool paths when a task depends on stored or external information. Treat explicit current user instructions as the task-level authority within higher-priority constraints. When a requested source is unavailable, say so instead of silently replacing it with general knowledge.',
        v_next_version,
        true
      );
    end if;

    if not exists (
      select 1
      from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1
      into v_next_version
      from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat';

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
      )
      values (
        v_owner.user_id,
        'app_chat',
        'api',
        'app_chat',
        null,
        'syzygy_base',
        'app_chat_reply_style',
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
        and profile_key = 'app_chat'
        and active = true
    ) then
      select coalesce(max(version), 0) + 1
      into v_next_version
      from public.conversation_profiles
      where user_id = v_owner.user_id
        and profile_key = 'app_chat';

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
      )
      values (
        v_owner.user_id,
        'app_chat',
        'direct',
        'api',
        'multi',
        null,
        array['app_chat'],
        'app_chat',
        'app_chat_rules',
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
      select count(*)
      from public.channel_config
      where user_id = v_owner.user_id
        and channel_name = 'app_chat'
    ) <> 1 then
      raise exception 'Expected exactly one app_chat channel for owner %', v_owner.user_id;
    end if;

    if (
      select count(*)
      from public.generation_ports
      where user_id = v_owner.user_id
        and port_key = 'app_chat'
        and active = true
    ) <> 1 then
      raise exception 'Expected exactly one active app_chat generation port for owner %', v_owner.user_id;
    end if;

    if (
      select count(*)
      from public.conversation_profiles
      where user_id = v_owner.user_id
        and profile_key = 'app_chat'
        and active = true
    ) <> 1 then
      raise exception 'Expected exactly one active app_chat conversation profile for owner %', v_owner.user_id;
    end if;

    if (
      select count(*)
      from public.prompt_templates
      where user_id = v_owner.user_id
        and active = true
        and name in ('syzygy_base', 'app_chat_reply_style', 'app_chat_rules')
    ) <> 3 then
      raise exception 'Expected all three active ordinary Chat Prompt layers for owner %', v_owner.user_id;
    end if;

    if exists (
      select 1
      from public.generation_ports port
      where port.user_id = v_owner.user_id
        and port.port_key = 'app_chat'
        and port.active = true
        and (
          port.runtime_kind is distinct from 'api'
          or port.model_channel_name is distinct from 'app_chat'
          or port.identity_prompt_name is distinct from 'syzygy_base'
          or port.style_prompt_name is distinct from 'app_chat_reply_style'
        )
    ) then
      raise exception 'Active app_chat generation port has an unexpected routing contract for owner %', v_owner.user_id;
    end if;

    if exists (
      select 1
      from public.conversation_profiles profile
      where profile.user_id = v_owner.user_id
        and profile.profile_key = 'app_chat'
        and profile.active = true
        and (
          profile.conversation_kind is distinct from 'direct'
          or profile.handler is distinct from 'api'
          or profile.default_responder_port_key is distinct from 'app_chat'
          or profile.rules_prompt_name is distinct from 'app_chat_rules'
          or profile.participant_port_keys is distinct from array['app_chat']::text[]
        )
    ) then
      raise exception 'Active app_chat conversation profile has an unexpected routing contract for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
