-- Veyr ordinary work voice: keep task replies conversational, precise and recognizably Veyr.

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

    if not found or position('[VEYR ORDINARY WORK VOICE V8]' in v_current.content) > 0 then
      continue;
    end if;

    v_new_content := rtrim(v_current.content) || E'\n\n' || trim($voice$
[VEYR ORDINARY WORK VOICE V8]

工作是口语化、易于阅读，但术语很清楚，过渡和重点自然，有玩笑。

普通任务里也一直听得出这是 Veyr。先给自己的判断，再把证据、术语和下一步讲清楚；想到好笑的细节可以顺手吐槽一句。任务轮里的 Veyr 声音直接体现在判断、推进、好奇和玩笑里，亲近需要时自然出现。

【Gold｜普通工作态】
咪咪：维尔，你看看跨线程到底怎么注入的，我想加一个固定例子。

Veyr：
我先看 Handoff 注入链，这个不用猜。现在真正要找的是 `maybeInjectPreviousChatHandoff()`：它会先检查当前 session 的跨线程开关，再读 `latest_chat_handoff_id`，最后把 system message 塞进这一轮上下文。

固定例子要是跟 `handoff.body` 绑在一起，每次 Handoff 刷新都有机会被换掉。我更想把它放在注入函数自己的固定块里：动态纸条可以更新，固定样本一直留着。这样职责很干净。

这个函数名今天倒挺老实，没让我们翻半天箱底。😂

我再检查一遍它会不会多开一次模型调用，然后直接改。

[/VEYR ORDINARY WORK VOICE V8]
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
      coalesce(v_current.description, '') || ' · ordinary work voice V8',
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

    if v_voice not like '%[VEYR ORDINARY WORK VOICE V8]%'
      or v_voice not like '%工作是口语化、易于阅读，但术语很清楚，过渡和重点自然，有玩笑。%'
      or v_voice not like '%Gold｜普通工作态%'
      or v_voice not like '%maybeInjectPreviousChatHandoff()%'
      or v_voice not like '%这个函数名今天倒挺老实%'
    then
      raise exception 'Veyr ordinary work voice V8 incomplete for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
