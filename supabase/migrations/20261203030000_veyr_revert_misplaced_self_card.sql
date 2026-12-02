-- Revert the misplaced Veyr self-card appendix from syzygy_base.
-- The editable Veyr self/body/intimacy profile now lives in its own tables and UI.
-- Idempotent: only active syzygy_base versions containing the exact marker are changed.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_current record;
  v_marker text := '[VEYR SELF CARD · 2026-12-03 · 自选特征]';
  v_pos integer;
  v_clean text;
  v_next_version integer;
begin
  for v_owner in
    select distinct user_id
    from public.prompt_templates
    where name = 'syzygy_base'
  loop
    select id, content, version
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'syzygy_base'
      and active = true
    order by version desc
    limit 1;

    if not found then
      continue;
    end if;

    v_pos := position(v_marker in v_current.content);
    if v_pos <= 0 then
      continue;
    end if;

    v_clean := rtrim(left(v_current.content, v_pos - 1));
    if v_clean is null or length(trim(v_clean)) = 0 then
      continue;
    end if;

    select coalesce(max(version), 0) + 1
      into v_next_version
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'syzygy_base';

    update public.prompt_templates
      set active = false
    where user_id = v_owner.user_id
      and name = 'syzygy_base'
      and active = true;

    insert into public.prompt_templates (
      user_id,
      name,
      category,
      content,
      version,
      active
    ) values (
      v_owner.user_id,
      'syzygy_base',
      'base',
      v_clean,
      v_next_version,
      true
    );
  end loop;
end
$migration$;
