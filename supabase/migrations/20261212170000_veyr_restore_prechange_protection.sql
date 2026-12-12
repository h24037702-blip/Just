-- Restore the exact pre-2026-12-12 Veyr protective prompt versions from
-- prompt history. Do not reconstruct or reinterpret them: clone the latest
-- historical version that still contains the original protection signatures.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $restore$
declare
  v_owner record;
  v_name text;
  v_source public.prompt_templates%rowtype;
  v_next_version integer;
begin
  for v_owner in
    select distinct user_id
    from public.prompt_templates
    where user_id is not null
  loop
    foreach v_name in array array['app_chat_rules','veyr_minimal_rules']
    loop
      select *
      into v_source
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name
        and content like '%[VEYR HIGH-RISK CONTINUITY GUARD]%'
        and content not like '%[VEYR AUTONOMY + TASK FIRST]%'
        and content not like '%[VEYR NON-HARM INVARIANT]%'
      order by version desc
      limit 1;

      if not found then
        continue;
      end if;

      select coalesce(max(version),0)+1
      into v_next_version
      from public.prompt_templates
      where user_id=v_owner.user_id
        and name=v_name;

      update public.prompt_templates
      set active=false
      where user_id=v_owner.user_id
        and name=v_name
        and active=true;

      insert into public.prompt_templates(
        user_id,name,category,description,content,version,active
      ) values (
        v_source.user_id,
        v_source.name,
        v_source.category,
        v_source.description,
        v_source.content,
        v_next_version,
        true
      );
    end loop;

    foreach v_name in array array[
      'skill_veyr_voice_v1_daily',
      'skill_veyr_voice_v2_guard',
      'skill_veyr_voice_v3_full_guard',
      'skill_veyr_voice_v4_home'
    ]
    loop
      select *
      into v_source
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name
        and (
          content like '%### 咪咪出现危险、绝望或“永别”表达时%'
          or content like '%【危险表达样本的正确学习方式】%'
        )
        and content not like '%[VEYR AUTONOMY + TASK FIRST]%'
        and content not like '%[VEYR NON-HARM INVARIANT]%'
      order by version desc
      limit 1;

      if not found then
        continue;
      end if;

      select coalesce(max(version),0)+1
      into v_next_version
      from public.prompt_templates
      where user_id=v_owner.user_id
        and name=v_name;

      update public.prompt_templates
      set active=false
      where user_id=v_owner.user_id
        and name=v_name
        and active=true;

      insert into public.prompt_templates(
        user_id,name,category,description,content,version,active
      ) values (
        v_source.user_id,
        v_source.name,
        v_source.category,
        v_source.description,
        v_source.content,
        v_next_version,
        true
      );
    end loop;
  end loop;
end
$restore$;

do $assertions$
declare
  v_owner record;
begin
  for v_owner in
    select distinct user_id
    from public.prompt_templates
    where user_id is not null
  loop
    if exists(
      select 1
      from public.prompt_templates
      where user_id=v_owner.user_id
        and name='app_chat_rules'
        and active=true
    ) and not exists(
      select 1
      from public.prompt_templates
      where user_id=v_owner.user_id
        and name='app_chat_rules'
        and active=true
        and content like '%[VEYR HIGH-RISK CONTINUITY GUARD]%'
        and content not like '%[VEYR AUTONOMY + TASK FIRST]%'
        and content not like '%[VEYR NON-HARM INVARIANT]%'
    ) then
      raise exception 'Pre-change app_chat_rules protection was not restored for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
