-- Remove tool-specific Library patch instructions from always-on Veyr prompts.
-- The Library MCP already carries these instructions next to the tools that need
-- them, so keeping another copy in Voice/Minimal wastes prompt tokens.
-- Additive/idempotent: historical prompt versions remain auditable.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_name text;
  v_current record;
  v_next_version integer;
  v_clean text;
  v_start_marker constant text := '[VEYR / 局部文件编辑默认]';
  v_end_marker constant text := '[/VEYR / 局部文件编辑默认]';
  v_start integer;
  v_end integer;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    foreach v_name in array array['veyr_minimal_core'::text, 'skill_veyr_voice_v4_home'::text]
    loop
      select *
        into v_current
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name
        and active = true
      order by version desc
      limit 1;

      if not found then
        continue;
      end if;

      v_start := position(v_start_marker in v_current.content);
      v_end := position(v_end_marker in v_current.content);

      if v_start = 0 or v_end = 0 or v_end < v_start then
        continue;
      end if;

      v_clean := rtrim(
        substring(v_current.content from 1 for v_start - 1)
        || substring(v_current.content from v_end + length(v_end_marker))
      );

      select coalesce(max(version), 0) + 1
        into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name;

      update public.prompt_templates
      set active = false
      where user_id = v_owner.user_id
        and name = v_name
        and active = true;

      insert into public.prompt_templates(
        user_id, name, category, description, content, version, active
      ) values (
        v_owner.user_id,
        v_current.name,
        v_current.category,
        v_current.description,
        v_clean,
        v_next_version,
        true
      );
    end loop;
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
    if exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and active = true
        and name in ('veyr_minimal_core', 'skill_veyr_voice_v4_home')
        and content like '%[VEYR / 局部文件编辑默认]%'
    ) then
      raise exception 'Tool-specific Library patch instructions remain in an always-on Veyr prompt for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
