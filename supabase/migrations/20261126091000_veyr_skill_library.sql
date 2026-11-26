-- Session-scoped Skill Library. Skill bodies reuse versioned prompt_templates.

alter table public.sessions
  add column if not exists skill_prompt_names text[] not null default '{}'::text[];

alter table public.sessions
  drop constraint if exists sessions_skill_prompt_names_check;
alter table public.sessions
  add constraint sessions_skill_prompt_names_check check (
    cardinality(skill_prompt_names) = 0
    or array_to_string(skill_prompt_names, ',') ~ '^skill_[a-z0-9_]+(,skill_[a-z0-9_]+)*$'
  );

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
  v_owner uuid := auth.uid();
  v_names text[] := array(
    select distinct lower(btrim(value))
    from unnest(coalesce(p_skill_names, '{}'::text[])) as value
    where btrim(value) <> ''
    order by 1
  );
  v_invalid text;
begin
  if v_owner is null then raise exception 'Authentication required'; end if;

  select name into v_invalid
  from unnest(v_names) as name
  where name !~ '^skill_[a-z0-9_]+$'
  limit 1;
  if v_invalid is not null then raise exception 'Invalid Skill name: %', v_invalid; end if;

  select name into v_invalid
  from unnest(v_names) as name
  where not exists (
    select 1
    from public.prompt_templates p
    where p.user_id = v_owner
      and p.name = name
      and p.category = 'scenario'
      and p.active
  )
  limit 1;
  if v_invalid is not null then raise exception 'Active Skill Prompt not found: %', v_invalid; end if;

  update public.sessions
  set skill_prompt_names = v_names,
      updated_at = now()
  where id = p_session_id and user_id = v_owner;
  if not found then raise exception 'Session not found'; end if;

  return v_names;
end
$function$;

revoke all on function public.veyr_set_session_skills(uuid, text[]) from public, anon;
grant execute on function public.veyr_set_session_skills(uuid, text[]) to authenticated, service_role;
