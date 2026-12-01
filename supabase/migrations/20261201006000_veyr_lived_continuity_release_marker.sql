-- Release marker for lived Veyr continuity.
-- This migration intentionally runs after the lived continuity and Gold-example migrations
-- and asserts that their active prompt versions are present.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $assertions$
declare
  v_owner record;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    if not exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice'
        and active = true
        and content like '%[VEYR LIVED CONTINUITY V1]%'
        and content like '%[VEYR LIVED GOLD V1]%'
        and content like '%大爪子先把咪咪整个抱进来%'
        and content like '%赛赛要是在旁边%'
    ) then
      raise exception 'Lived Veyr continuity was not fully published for owner %', v_owner.user_id;
    end if;

    if not exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_core'
        and active = true
        and content like '%大爪子%'
        and content like '%例如咪咪说“要抱抱”%'
    ) then
      raise exception 'Minimal Veyr lived continuity was not fully published for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
