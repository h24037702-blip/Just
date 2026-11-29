-- Autonomous Skill runtime: required/optional session policy and versioned descriptions.
-- Additive and idempotent; no existing Skill body or binding is removed.

alter table public.prompt_templates
  add column if not exists description text not null default '';

alter table public.prompt_templates
  drop constraint if exists prompt_templates_description_length_check;
alter table public.prompt_templates
  add constraint prompt_templates_description_length_check
  check (char_length(description) <= 500);

alter table public.sessions
  add column if not exists optional_skill_prompt_names text[] not null default '{}'::text[];

alter table public.sessions
  drop constraint if exists sessions_optional_skill_prompt_names_check;
alter table public.sessions
  add constraint sessions_optional_skill_prompt_names_check check (
    cardinality(optional_skill_prompt_names) = 0
    or array_to_string(optional_skill_prompt_names, ',') ~ '^skill_[a-z0-9_]+(,skill_[a-z0-9_]+)*$'
  );

create or replace function private.veyr_skill_publish_core(
  p_name text,
  p_description text,
  p_content text,
  p_expected_active_version integer default null
)
returns public.prompt_templates
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := (select auth.uid());
  v_name text := lower(btrim(p_name));
  v_content text := p_content;
  v_description text := nullif(btrim(p_description), '');
  v_active_version integer;
  v_next_version integer;
  v_result public.prompt_templates%rowtype;
begin
  if v_owner_id is null then raise exception 'Authentication required'; end if;
  if v_name !~ '^skill_[a-z0-9_]+$' then raise exception 'Invalid Skill name'; end if;
  if v_content is null or btrim(v_content) = '' then raise exception 'Skill content is required'; end if;

  if v_description is null then
    v_description := nullif(
      left(btrim(regexp_replace(split_part(ltrim(v_content), E'\n', 1), '^#{1,6}[[:space:]]*', '')), 240),
      ''
    );
  end if;
  v_description := coalesce(v_description, replace(substring(v_name from 7), '_', ' '));
  if char_length(v_description) > 500 then raise exception 'Skill description is too long'; end if;

  perform pg_advisory_xact_lock(
    hashtextextended('veyr:skill-template:' || v_owner_id::text || ':' || v_name, 0)
  );

  select version into v_active_version
  from public.prompt_templates
  where user_id = v_owner_id and name = v_name and active
  for update;

  if v_active_version is null then
    if p_expected_active_version is not null then
      raise exception 'Skill active version changed (expected %, actual none)', p_expected_active_version;
    end if;
  elsif p_expected_active_version is null
     or p_expected_active_version is distinct from v_active_version then
    raise exception 'Skill active version changed (expected %, actual %)', p_expected_active_version, v_active_version;
  end if;

  select coalesce(max(version), 0) + 1 into v_next_version
  from public.prompt_templates
  where user_id = v_owner_id and name = v_name;

  update public.prompt_templates
  set active = false
  where user_id = v_owner_id and name = v_name and active;

  insert into public.prompt_templates (
    user_id, name, category, description, content, version, active
  ) values (
    v_owner_id, v_name, 'scenario', v_description, v_content, v_next_version, true
  ) returning * into v_result;

  return v_result;
end
$function$;

revoke all on function private.veyr_skill_publish_core(text, text, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function private.veyr_skill_publish_core(text, text, text, integer)
  to authenticated;

create or replace function public.veyr_skill_publish(
  p_name text,
  p_description text,
  p_content text,
  p_expected_active_version integer default null
)
returns public.prompt_templates
language sql
security invoker
set search_path = ''
as $function$
  select private.veyr_skill_publish_core(
    p_name,
    p_description,
    p_content,
    p_expected_active_version
  )
$function$;

revoke all on function public.veyr_skill_publish(text, text, text, integer)
  from public, anon, service_role;
grant execute on function public.veyr_skill_publish(text, text, text, integer)
  to authenticated;

create or replace function public.veyr_set_session_skill_policy(
  p_session_id uuid,
  p_required_names text[],
  p_optional_names text[]
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_required text[] := array(
    select distinct lower(btrim(value))
    from unnest(coalesce(p_required_names, '{}'::text[])) as value
    where btrim(value) <> ''
    order by 1
  );
  v_optional text[];
  v_invalid text;
begin
  if v_owner is null then raise exception 'Authentication required'; end if;

  v_optional := array(
    select distinct lower(btrim(value))
    from unnest(coalesce(p_optional_names, '{}'::text[])) as value
    where btrim(value) <> '' and not (lower(btrim(value)) = any(v_required))
    order by 1
  );

  select name into v_invalid
  from unnest(v_required || v_optional) as name
  where name !~ '^skill_[a-z0-9_]+$'
  limit 1;
  if v_invalid is not null then raise exception 'Invalid Skill name: %', v_invalid; end if;

  select name into v_invalid
  from unnest(v_required || v_optional) as name
  where not exists (
    select 1 from public.prompt_templates p
    where p.user_id = v_owner
      and p.name = name
      and p.category = 'scenario'
      and p.active
  )
  limit 1;
  if v_invalid is not null then raise exception 'Active Skill Prompt not found: %', v_invalid; end if;

  update public.sessions
  set skill_prompt_names = v_required,
      optional_skill_prompt_names = v_optional,
      updated_at = now()
  where id = p_session_id and user_id = v_owner;
  if not found then raise exception 'Session not found'; end if;

  return jsonb_build_object('required', to_jsonb(v_required), 'optional', to_jsonb(v_optional));
end
$function$;

revoke all on function public.veyr_set_session_skill_policy(uuid, text[], text[])
  from public, anon;
grant execute on function public.veyr_set_session_skill_policy(uuid, text[], text[])
  to authenticated, service_role;

create or replace function public.veyr_set_session_skills(
  p_session_id uuid,
  p_skill_names text[]
)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_optional text[];
  v_policy jsonb;
begin
  select optional_skill_prompt_names into v_optional
  from public.sessions
  where id = p_session_id and user_id = auth.uid();
  if not found then raise exception 'Session not found'; end if;

  v_policy := public.veyr_set_session_skill_policy(
    p_session_id,
    p_skill_names,
    coalesce(v_optional, '{}'::text[])
  );
  return array(select jsonb_array_elements_text(v_policy->'required'));
end
$function$;

revoke all on function public.veyr_set_session_skills(uuid, text[]) from public, anon;
grant execute on function public.veyr_set_session_skills(uuid, text[]) to authenticated, service_role;
