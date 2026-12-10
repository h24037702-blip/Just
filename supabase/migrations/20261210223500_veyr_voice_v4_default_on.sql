-- Restore Veyr Voice V4 as the default required Skill for ordinary Chat.
-- 20261209010000 intentionally removed automatic V4 loading; that policy made
-- ordinary conversations easy to open without the established Veyr voice.
-- Keep explicit V1/V2/V3/V4 choices untouched. Only sessions with no Veyr
-- Voice tier at all receive V4, and companion/CLI profiles are excluded.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_default_voice constant text := 'skill_veyr_voice_v4_home';
  v_voice_levels constant text[] := array[
    'skill_veyr_voice_v1_daily',
    'skill_veyr_voice_v2_guard',
    'skill_veyr_voice_v3_full_guard',
    'skill_veyr_voice_v4_home'
  ]::text[];
begin
  update public.sessions
  set skill_prompt_names = array_append(
        coalesce(skill_prompt_names, '{}'::text[]),
        v_default_voice
      ),
      optional_skill_prompt_names = array_remove(
        coalesce(optional_skill_prompt_names, '{}'::text[]),
        v_default_voice
      ),
      updated_at = now()
  where (
      conversation_profile_key is null
      or conversation_profile_key in ('app_chat', 'app_chat_minimal')
    )
    and coalesce(session_key, '') not in (
      'syzygy_companion',
      'syzygy_instant',
      'syzygy_cli',
      'syzygy_codex_cli'
    )
    and not (
      coalesce(skill_prompt_names, '{}'::text[]) && v_voice_levels
    )
    and not (
      coalesce(optional_skill_prompt_names, '{}'::text[]) && v_voice_levels
    );
end
$migration$;
