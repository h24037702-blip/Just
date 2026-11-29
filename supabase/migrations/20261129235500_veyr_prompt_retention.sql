-- Bound Prompt history growth without weakening normal append-only publishing.
-- Keep one active row plus the four most recent inactive versions per ordinary (user_id, name).
-- Machine document/job Prompts keep their full audit history.

set lock_timeout = '5s';
set statement_timeout = '2min';

create or replace function private.enforce_prompt_template_immutable()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if tg_op = 'DELETE' then
    if not old.active
       and current_setting('veyr.prompt_retention', true) = 'on' then
      return old;
    end if;
    raise exception
      'prompt_templates rows are append-only and cannot be deleted';
  end if;

  if (
    to_jsonb(new) - 'active' - 'updated_at'
  ) is distinct from (
    to_jsonb(old) - 'active' - 'updated_at'
  ) then
    raise exception
      'prompt_templates rows are append-only; publish a new version instead';
  end if;

  if not old.active and new.active then
    raise exception
      'Inactive Prompt versions cannot be reactivated';
  end if;

  new.updated_at := now();
  return new;
end
$function$;

create or replace function private.prompt_template_publish_core(
  p_name text,
  p_category text,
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
  v_category text := lower(btrim(p_category));
  v_content text := p_content;
  v_active_version integer;
  v_next_version integer;
  v_result public.prompt_templates%rowtype;
begin
  if v_owner_id is null then
    raise exception 'Authentication required';
  end if;

  if v_name !~ '^[a-z][a-z0-9_]*$' then
    raise exception 'Invalid Prompt name';
  end if;

  if v_category not in ('base', 'scenario', 'style') then
    raise exception 'Invalid Prompt category';
  end if;

  if v_content is null or btrim(v_content) = '' then
    raise exception 'Prompt content is required';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      'v4.1:prompt-template:' || v_owner_id::text || ':' || v_name,
      0
    )
  );

  select version
  into v_active_version
  from public.prompt_templates
  where user_id = v_owner_id
    and name = v_name
    and active
  for update;

  if v_active_version is null then
    if p_expected_active_version is not null then
      raise exception
        'Prompt active version changed (expected %, actual none)',
        p_expected_active_version;
    end if;
  elsif p_expected_active_version is null
     or p_expected_active_version is distinct from v_active_version then
    raise exception
      'Prompt active version changed (expected %, actual %)',
      p_expected_active_version,
      v_active_version;
  end if;

  select coalesce(max(version), 0) + 1
  into v_next_version
  from public.prompt_templates
  where user_id = v_owner_id
    and name = v_name;

  update public.prompt_templates
  set active = false
  where user_id = v_owner_id
    and name = v_name
    and active;

  insert into public.prompt_templates (
    user_id,
    name,
    category,
    content,
    version,
    active
  )
  values (
    v_owner_id,
    v_name,
    v_category,
    v_content,
    v_next_version,
    true
  )
  returning * into v_result;

  -- Retention is the only supported delete path. The trigger still rejects
  -- ordinary DELETEs and any attempt to remove the active row.
  if v_name not like 'machine_doc_%'
     and v_name not like 'machine_job_%' then
    perform set_config('veyr.prompt_retention', 'on', true);
    delete from public.prompt_templates
    where id in (
      select id
      from public.prompt_templates
      where user_id = v_owner_id
        and name = v_name
        and not active
      order by version desc, created_at desc, id desc
      offset 4
    );
  end if;

  return v_result;
end
$function$;

-- Trim pre-existing history once. Active rows are never candidates.
select set_config('veyr.prompt_retention', 'on', true);

with ranked as (
  select
    id,
    row_number() over (
      partition by user_id, name
      order by version desc, created_at desc, id desc
    ) as retention_rank
  from public.prompt_templates
  where not active
    and name not like 'machine_doc_%'
    and name not like 'machine_job_%'
)
delete from public.prompt_templates as prompt
using ranked
where prompt.id = ranked.id
  and ranked.retention_rank > 4;

comment on function public.prompt_template_publish(
  text, text, text, integer
) is
  'Publishes one immutable owner Prompt version, deactivates its predecessor, and keeps the four most recent inactive versions.';
