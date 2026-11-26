-- Atomic parser-version reset for resumable Library jobs.
-- Keeps a parser upgrade from mixing old-version chunks/cursors with new output.

create or replace function public.veyr_reset_library_parse_for_version(
  p_job_id uuid,
  p_expected_updated_at timestamptz,
  p_parser_version text
)
returns table(updated_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  target public.veyr_parse_jobs%rowtype;
  next_updated_at timestamptz;
begin
  if owner_id is null then
    raise exception 'Authentication required';
  end if;
  if nullif(btrim(p_parser_version), '') is null then
    raise exception 'Parser version is required';
  end if;

  select * into target
  from public.veyr_parse_jobs j
  where j.id = p_job_id
    and j.user_id = owner_id
  for update;

  if not found then
    return;
  end if;
  if target.updated_at is distinct from p_expected_updated_at then
    return;
  end if;

  delete from public.veyr_library_chunks c
  where c.user_id = owner_id
    and c.file_id = target.file_id;

  update public.veyr_parse_jobs j
  set status = 'queued',
      parser_version = p_parser_version,
      total_units = 0,
      completed_units = 0,
      failed_units = 0,
      cursor = '{}'::jsonb,
      metadata = coalesce(j.metadata, '{}'::jsonb)
        || jsonb_build_object(
          'parser_upgraded_from', target.parser_version,
          'parser_upgraded_at', now()
        ),
      started_at = null,
      finished_at = null,
      last_error = null
  where j.id = target.id
    and j.user_id = owner_id
  returning j.updated_at into next_updated_at;

  update public.veyr_library_files f
  set parse_status = 'pending',
      parser_version = p_parser_version
  where f.id = target.file_id
    and f.user_id = owner_id;

  return query select next_updated_at;
end
$function$;

revoke all on function public.veyr_reset_library_parse_for_version(uuid, timestamptz, text) from public, anon;
grant execute on function public.veyr_reset_library_parse_for_version(uuid, timestamptz, text) to authenticated;
