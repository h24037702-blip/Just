-- Retire a Skill from the active library while preserving immutable Prompt history.
-- The active version becomes inactive and every session binding is removed atomically.

set lock_timeout = '5s';
set statement_timeout = '2min';

create or replace function private.veyr_skill_retire_core(
  p_name text,
  p_expected_active_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := (select auth.uid());
  v_name text := lower(btrim(p_name));
  v_active_version integer;
  v_unbound_sessions integer := 0;
begin
  if v_owner_id is null then raise exception 'Authentication required'; end if;
  if v_name !~ '^skill_[a-z0-9_]+$' then raise exception 'Invalid Skill name'; end if;

  perform pg_advisory_xact_lock(
    hashtextextended('veyr:skill-template:' || v_owner_id::text || ':' || v_name, 0)
  );

  select version
    into v_active_version
  from public.prompt_templates
  where user_id = v_owner_id
    and name = v_name
    and category = 'scenario'
    and active
  for update;

  if v_active_version is null then
    raise exception 'Active Skill not found: %', v_name;
  end if;

  if p_expected_active_version is not null
     and p_expected_active_version is distinct from v_active_version then
    raise exception
      'Skill active version changed (expected %, actual %)',
      p_expected_active_version,
      v_active_version;
  end if;

  update public.sessions
  set skill_prompt_names = array_remove(skill_prompt_names, v_name),
      optional_skill_prompt_names = array_remove(optional_skill_prompt_names, v_name),
      updated_at = now()
  where user_id = v_owner_id
    and (
      v_name = any(skill_prompt_names)
      or v_name = any(optional_skill_prompt_names)
    );

  get diagnostics v_unbound_sessions = row_count;

  update public.prompt_templates
  set active = false
  where user_id = v_owner_id
    and name = v_name
    and category = 'scenario'
    and active;

  return jsonb_build_object(
    'name', v_name,
    'retired_version', v_active_version,
    'unbound_sessions', v_unbound_sessions
  );
end
$function$;

revoke all on function private.veyr_skill_retire_core(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function private.veyr_skill_retire_core(text, integer)
  to authenticated;

create or replace function public.veyr_skill_retire(
  p_name text,
  p_expected_active_version integer default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.veyr_skill_retire_core(p_name, p_expected_active_version)
$function$;

revoke all on function public.veyr_skill_retire(text, integer)
  from public, anon, service_role;
grant execute on function public.veyr_skill_retire(text, integer)
  to authenticated;

comment on function public.veyr_skill_retire(text, integer) is
  'Retires one active owner Skill, preserves Prompt history, and removes that Skill from every owner session required/optional binding.';
