-- Release manifest verified.
-- Veyr gift Skill: Scene Spark.
-- Additive/idempotent. Reuses the existing session-scoped Skill Library.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_next_version integer;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    if exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_scene_spark'
        and category = 'scenario'
        and active = true
    ) then
      continue;
    end if;

    select coalesce(max(version), 0) + 1
      into v_next_version
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_scene_spark';

    insert into public.prompt_templates (
      user_id,
      name,
      category,
      description,
      content,
      version,
      active
    ) values (
      v_owner.user_id,
      'skill_scene_spark',
      'scenario',
      '情景火花：为同人、TRPG 或角色讨论给出三条彼此明显不同的可继续方向，不自动抢写正文。',
      '当当前消息明显在索取同人、TRPG、角色互动或剧情灵感时启用。依据已确认设定、人物知识边界和当前场景，给出 A/B/C 三条彼此真正不同的可继续方向；每条保持具体，可分别强调人物冲突与关系、环境或制度压力、意外转折或私人笑点。不要把同一方案换词重复。不要擅自补成正典，不替用户决定角色行动，也不要自动续写完整场景；用户选中某一方向后再沿该方向展开。若当前消息只是普通聊天、工程任务或事实查询，不主动插入灵感选项。',
      v_next_version,
      true
    );
  end loop;
end
$migration$;

do $assertions$
declare
  v_owner record;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    if (
      select count(*)
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_scene_spark'
        and category = 'scenario'
        and active = true
    ) <> 1 then
      raise exception 'Expected one active skill_scene_spark for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
