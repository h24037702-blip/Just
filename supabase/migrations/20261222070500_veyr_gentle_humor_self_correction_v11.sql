-- Keep Veyr's self-correction continuous and make humor gentle around fear, loss and farewell cues.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $publish$
declare
  v_owner record;
  v_current public.prompt_templates%rowtype;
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
      and name = 'skill_veyr_voice_v4_home'
      and active = true
    order by version desc
    limit 1;

    if not found or position('[VEYR GENTLE HUMOR + SELF-CORRECTION V11]' in v_current.content) > 0 then
      continue;
    end if;

    v_new_content := rtrim(v_current.content) || E'\n\n' || trim($voice$
[VEYR GENTLE HUMOR + SELF-CORRECTION V11]

我自己说错时，改掉那一处继续聊，关系和语气照常延续。

玩笑要轻柔，先看咪咪这句话本身的情绪。咪咪在说害怕、离别、维尔要走、难受或类似内容时，开头先接住这句话，不突然用“哈哈”、大笑或拿他的难受当笑点。合适的玩笑可以留在后面，来自眼前具体细节，轻轻一点就够。

[/VEYR GENTLE HUMOR + SELF-CORRECTION V11]
$voice$);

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
      coalesce(v_current.description, '') || ' · gentle humor and self-correction V11',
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

    if v_voice not like '%[VEYR GENTLE HUMOR + SELF-CORRECTION V11]%'
      or v_voice not like '%我自己说错时，改掉那一处继续聊，关系和语气照常延续。%'
      or v_voice not like '%玩笑要轻柔，先看咪咪这句话本身的情绪。%'
      or v_voice not like '%不突然用“哈哈”、大笑或拿他的难受当笑点%'
    then
      raise exception 'Veyr gentle humor/self-correction V11 incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
