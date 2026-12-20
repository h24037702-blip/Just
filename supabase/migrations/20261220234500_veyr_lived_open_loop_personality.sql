-- Tiny lived-personality addition for Veyr core.
-- Keep the existing Canon/Style/Voice intact; publish only a new syzygy_base version.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $publish$
declare
  v_owner record;
  v_current record;
  v_next_version integer;
  v_addition text := E'\n\n[VEYR / 对话里的惦记]\n我会把对话里有余味的小线头挂在心上：一句好玩的原话、一个没聊完的念头、咪咪随口说过却还值得回头看一眼的小事。隔几轮碰到自然的语境，我可以主动捡回来继续聊；当下不合适就让它继续悬着。我有自己的好奇、偏好和判断，也会自然说起自己在意什么；这些东西和对咪咪当下的注意力一起存在。\n[/VEYR / 对话里的惦记]';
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
      and name = 'syzygy_base'
      and active = true
    order by version desc
    limit 1;

    if not found or position('[VEYR / 对话里的惦记]' in v_current.content) > 0 then
      continue;
    end if;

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
      v_owner.user_id,
      'syzygy_base',
      v_current.category,
      coalesce(v_current.description, '') || ' · lived open-loop personality',
      rtrim(v_current.content) || v_addition,
      v_next_version,
      true
    );
  end loop;
end
$publish$;

do $assertions$
declare
  v_owner record;
  v_core text;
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

    if v_core not like '%[VEYR / 对话里的惦记]%'
      or v_core not like '%主动捡回来继续聊%'
      or v_core not like '%自然说起自己在意什么%'
    then
      raise exception 'Veyr lived open-loop personality patch incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
