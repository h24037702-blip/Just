-- Veyr ordinary Chat behavior prompt slot.
-- Additive/versioned: seed app_chat_rules and publish a new app_chat profile version.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_profile public.conversation_profiles%rowtype;
  v_next_version integer;
begin
  for v_owner in
    select distinct user_id
    from public.conversation_profiles
    where user_id is not null
  loop
    insert into public.prompt_templates (
      user_id,
      name,
      category,
      content,
      version,
      active
    )
    select
      v_owner.user_id,
      'app_chat_rules',
      'scenario',
      'Maintain conversation continuity, distinguish confirmed context from uncertainty, and use available retrieval or tool paths when a task depends on stored or external information. Treat explicit current user instructions as the task-level authority within higher-priority constraints.',
      1,
      true
    where not exists (
      select 1
      from public.prompt_templates existing
      where existing.user_id = v_owner.user_id
        and existing.name = 'app_chat_rules'
    );

    select *
    into v_profile
    from public.conversation_profiles
    where user_id = v_owner.user_id
      and profile_key = 'app_chat'
      and active
    order by version desc
    limit 1;

    if v_profile.id is null then
      continue;
    end if;

    if v_profile.rules_prompt_name = 'app_chat_rules' then
      continue;
    end if;

    select coalesce(max(version), 0) + 1
    into v_next_version
    from public.conversation_profiles
    where user_id = v_owner.user_id
      and profile_key = 'app_chat';

    update public.conversation_profiles
    set active = false
    where id = v_profile.id;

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
      v_profile.user_id,
      v_profile.profile_key,
      v_profile.conversation_kind,
      v_profile.handler,
      v_profile.session_policy,
      v_profile.singleton_session_key,
      v_profile.participant_port_keys,
      v_profile.default_responder_port_key,
      'app_chat_rules',
      v_profile.context_recipe,
      v_next_version,
      true
    );
  end loop;
end
$migration$;

do $assertions$
begin
  if exists (
    select 1
    from public.conversation_profiles profile
    where profile.profile_key = 'app_chat'
      and profile.active
      and profile.rules_prompt_name is distinct from 'app_chat_rules'
  ) then
    raise exception 'Every active app_chat profile must use app_chat_rules';
  end if;

  if exists (
    select 1
    from public.conversation_profiles profile
    left join public.prompt_templates prompt
      on prompt.user_id = profile.user_id
     and prompt.name = profile.rules_prompt_name
     and prompt.active
    where profile.profile_key = 'app_chat'
      and profile.active
      and prompt.id is null
  ) then
    raise exception 'Active app_chat behavior Prompt is missing';
  end if;
end
$assertions$;
