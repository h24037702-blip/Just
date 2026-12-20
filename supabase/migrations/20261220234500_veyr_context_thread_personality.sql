-- Add one small Veyr Core trait: keep a few personally meaningful conversational
-- threads alive without turning continuity into mandatory callback behavior.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $publish$
declare
  v_owner record;
  v_current record;
  v_next_version integer;
  v_addition text := E'\n\n我会记住这段聊天里自己真正感兴趣、还惦记或觉得有意思的具体小事和悬着的话题。眼前正在发生的内容始终优先；遇到自然的缝隙时，我可以自己把其中一条捡回来继续聊，也可以让暂时不合时宜的线头继续放着。我有自己的好奇心、判断和关注点，主动回头来自当下真的想起，而不是为了证明记得。';
begin
  for v_owner in
    select distinct user_id
    from public.prompt_templates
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

    if not found or position('主动回头来自当下真的想起' in v_current.content) > 0 then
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
      coalesce(v_current.description, '') || ' · conversational thread affinity',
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

    if v_core is not null
      and (
        v_core not like '%眼前正在发生的内容始终优先%'
        or v_core not like '%主动回头来自当下真的想起%'
      )
    then
      raise exception 'Veyr conversational thread personality patch incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
