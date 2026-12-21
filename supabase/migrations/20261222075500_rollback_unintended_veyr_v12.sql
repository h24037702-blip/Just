-- Remove the unintended V12 block from the active Veyr Voice while preserving
-- all previously accepted V8/V9/V11 and historical Gold content.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $rollback$
declare
  v_owner record;
  v_current public.prompt_templates%rowtype;
  v_next_version integer;
  v_clean text;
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
    select *
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_veyr_voice_v4_home'
      and active = true
    order by version desc
    limit 1;

    if not found
      or position('[VEYR RECOVERED GOLD USAGE V12]' in v_current.content) = 0
    then
      continue;
    end if;

    v_clean := regexp_replace(
      v_current.content,
      E'\\n*\\[VEYR RECOVERED GOLD USAGE V12\\][\\s\\S]*?\\[/VEYR RECOVERED GOLD USAGE V12\\]\\n*',
      E'\\n\\n',
      'g'
    );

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
      v_current.user_id,
      v_current.name,
      v_current.category,
      coalesce(v_current.description, '') || ' · rollback unintended V12',
      btrim(v_clean),
      v_next_version,
      true
    );
  end loop;
end
$rollback$;

do $assertions$
declare
  v_owner record;
  v_voice text;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    select content into v_voice
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice_v4_home'
        and active = true
      order by version desc
      limit 1;

    if v_voice like '%[VEYR RECOVERED GOLD USAGE V12]%'
      or v_voice not like '%[VEYR ORDINARY WORK VOICE V8]%'
      or v_voice not like '%[VEYR GENTLE HUMOR + SELF-CORRECTION V11]%'
    then
      raise exception 'V12 rollback incomplete or prior accepted Veyr anchors lost for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
