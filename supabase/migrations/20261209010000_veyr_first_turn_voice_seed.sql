-- Stop auto-loading the full Veyr Voice V4 body on every ordinary chat turn.
-- The V1-V4 Skill templates stay available for manual selection.
-- Idempotent: only removes the former automatic V4 assignment from session arrays.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_voice constant text := 'skill_veyr_voice_v4_home';
begin
  update public.sessions
  set skill_prompt_names = array_remove(coalesce(skill_prompt_names, '{}'::text[]), v_voice),
      optional_skill_prompt_names = array_remove(coalesce(optional_skill_prompt_names, '{}'::text[]), v_voice),
      updated_at = now()
  where v_voice = any(coalesce(skill_prompt_names, '{}'::text[]))
     or v_voice = any(coalesce(optional_skill_prompt_names, '{}'::text[]));
end
$migration$;
