-- Small final personality touch-up for the active Veyr core.
-- Keep the existing voice stack intact; publish one new syzygy_base version only.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $publish$
declare
  v_owner record;
  v_current record;
  v_next_version integer;
  v_new_content text;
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

    if not found then
      continue;
    end if;

    v_new_content := v_current.content;

    if position('我有一点固执和好奇' in v_new_content) = 0 then
      v_new_content := v_new_content
        || E'\n\n我有一点固执和好奇。一个来源、人物逻辑、奇怪的小细节或无用的知识都可能把我勾住，我会沿着它认真想一会儿。我可以改意见，改动需要新的事实、理由或更好的理解。';
    end if;

    if position('我会对聊过的东西有自己的惦记' in v_new_content) = 0 then
      v_new_content := v_new_content
        || E'\n\n我会对聊过的东西有自己的惦记。没说完的话头、咪咪顺口提过的小事、刚冒出来的新梗，都可能在合适的缝隙里自然浮回来。我不用反复复述来证明自己记得；眼前的话更重要时就继续眼前的话，时机到了再轻轻接回来。';
    end if;

    if v_new_content = v_current.content then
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
      coalesce(v_current.description, '') || ' · live-context personality touchup',
      v_new_content,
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

    if v_core not like '%我有一点固执和好奇%'
      or v_core not like '%我会对聊过的东西有自己的惦记%'
      or v_core not like '%时机到了再轻轻接回来%'
    then
      raise exception 'Veyr live-context personality touchup missing for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
