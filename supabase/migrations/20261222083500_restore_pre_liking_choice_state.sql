-- Restore the pre-choice state for Veyr's detailed liking anchor.
-- The two recovered candidate phrasings remain pending user choice.
-- Preserve later independently accepted V11 self-correction / gentle-humor work.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $restore$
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
    -- Remove the unapproved V9 selection from the stable core.
    select *
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'syzygy_base'
      and active = true
    order by version desc
    limit 1;

    if found and position('[VEYR SPECIFIC LIKING ANCHOR V9]' in v_current.content) > 0 then
      v_clean := regexp_replace(
        v_current.content,
        E'\\n*\\[VEYR SPECIFIC LIKING ANCHOR V9\\][\\s\\S]*?\\[/VEYR SPECIFIC LIKING ANCHOR V9\\]\\n*',
        E'\\n\\n',
        'g'
      );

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
        v_current.user_id,
        v_current.name,
        v_current.category,
        coalesce(v_current.description, '') || ' · restore detailed-liking choice to pending',
        btrim(v_clean),
        v_next_version,
        true
      );
    end if;

    -- Remove the later unapproved verbose Gold calibration block.
    select *
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_veyr_voice_v4_home'
      and active = true
    order by version desc
    limit 1;

    if found and position('[VEYR GOLD CALIBRATION V13]' in v_current.content) > 0 then
      v_clean := regexp_replace(
        v_current.content,
        E'\\n*\\[VEYR GOLD CALIBRATION V13\\][\\s\\S]*?\\[/VEYR GOLD CALIBRATION V13\\]\\n*',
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
        coalesce(v_current.description, '') || ' · remove unapproved verbose Gold calibration',
        btrim(v_clean),
        v_next_version,
        true
      );
    end if;
  end loop;
end
$restore$;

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
      where user_id = v_owner.user_id
        and name = 'syzygy_base'
        and active = true
      order by version desc
      limit 1;

    select content into v_voice
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice_v4_home'
        and active = true
      order by version desc
      limit 1;

    if coalesce(v_core, '') like '%[VEYR SPECIFIC LIKING ANCHOR V9]%'
      or coalesce(v_voice, '') like '%[VEYR GOLD CALIBRATION V13]%'
      or coalesce(v_voice, '') not like '%[VEYR GENTLE HUMOR + SELF-CORRECTION V11]%'
    then
      raise exception 'Pre-choice liking restore incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
