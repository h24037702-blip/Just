-- Fix supported Library extensions being misclassified as parser=unknown.
-- The original registration function used an over-escaped regular expression,
-- so filenames such as *.epub could fall through to the unknown parser.
-- Keep this additive: production has already applied the historical migration.
-- Release retrigger: this migration previously never reached preflight because an unrelated workflow test failed.

create or replace function public.veyr_register_library_file(
  p_storage_provider text,
  p_storage_bucket text,
  p_storage_path text,
  p_file_name text,
  p_mime_type text default null,
  p_size_bytes bigint default null,
  p_etag text default null,
  p_source_modified_at timestamptz default null,
  p_sha256 text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns table (
  file_id uuid,
  parse_job_id uuid,
  changed boolean,
  parse_status text
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  v_provider text := lower(btrim(coalesce(p_storage_provider, '')));
  v_bucket text := btrim(coalesce(p_storage_bucket, ''));
  v_object_path text := btrim(coalesce(p_storage_path, ''));
  v_file_name text := btrim(coalesce(p_file_name, ''));
  existing public.veyr_library_files%rowtype;
  target public.veyr_library_files%rowtype;
  v_changed boolean := false;
  v_active_job uuid;
  v_parser_name text;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if v_provider = '' then raise exception 'storage provider is required' using errcode = '22023'; end if;
  if v_bucket = '' then raise exception 'storage bucket is required' using errcode = '22023'; end if;
  if v_object_path = '' then raise exception 'storage path is required' using errcode = '22023'; end if;
  if v_file_name = '' then raise exception 'file name is required' using errcode = '22023'; end if;
  if p_size_bytes is not null and p_size_bytes < 0 then
    raise exception 'size must be non-negative' using errcode = '22023';
  end if;

  -- Use suffix matching instead of regex escaping so the file-type contract is
  -- obvious and cannot regress through SQL string/backslash semantics.
  v_parser_name := case
    when lower(v_file_name) like '%.txt' then 'text'
    when lower(v_file_name) like '%.md' or lower(v_file_name) like '%.markdown' then 'markdown'
    when lower(v_file_name) like '%.pdf' then 'pdf'
    when lower(v_file_name) like '%.docx' then 'docx'
    when lower(v_file_name) like '%.epub' then 'epub'
    else 'unknown'
  end;

  select * into existing
  from public.veyr_library_files f
  where f.user_id = owner_id
    and f.storage_provider = v_provider
    and f.storage_bucket = v_bucket
    and f.storage_path = v_object_path
  for update;

  if found then
    v_changed :=
      existing.file_name is distinct from v_file_name
      or existing.mime_type is distinct from p_mime_type
      or existing.size_bytes is distinct from p_size_bytes
      or existing.etag is distinct from p_etag
      or existing.source_modified_at is distinct from p_source_modified_at
      or (p_sha256 is not null and existing.sha256 is distinct from p_sha256);

    update public.veyr_library_files f
    set file_name = v_file_name,
        mime_type = p_mime_type,
        size_bytes = p_size_bytes,
        etag = p_etag,
        source_modified_at = p_source_modified_at,
        sha256 = coalesce(p_sha256, f.sha256),
        metadata = coalesce(p_metadata, '{}'::jsonb),
        parser = v_parser_name,
        parse_status = case when v_changed then 'pending' else f.parse_status end
    where f.user_id = owner_id and f.id = existing.id
    returning * into target;
  else
    insert into public.veyr_library_files (
      user_id, file_name, mime_type, storage_provider, storage_bucket, storage_path,
      size_bytes, etag, source_modified_at, sha256, metadata, parser, parse_status
    ) values (
      owner_id, v_file_name, p_mime_type, v_provider, v_bucket, v_object_path,
      p_size_bytes, p_etag, p_source_modified_at, p_sha256,
      coalesce(p_metadata, '{}'::jsonb), v_parser_name, 'pending'
    )
    returning * into target;
    v_changed := true;
  end if;

  if v_changed and existing.id is not null then
    delete from public.veyr_library_chunks c
    where c.user_id = owner_id and c.file_id = target.id;

    update public.veyr_parse_jobs j
    set status = 'cancelled',
        finished_at = now(),
        last_error = 'Superseded by a newer source object'
    where j.user_id = owner_id
      and j.file_id = target.id
      and j.status = any(array['queued'::text, 'running'::text, 'paused'::text]);
  end if;

  select j.id into v_active_job
  from public.veyr_parse_jobs j
  where j.user_id = owner_id
    and j.file_id = target.id
    and j.status = any(array['queued'::text, 'running'::text, 'paused'::text])
  order by j.created_at desc
  limit 1;

  if v_active_job is null and (v_changed or target.parse_status = any(array['pending'::text, 'failed'::text, 'partial'::text])) then
    insert into public.veyr_parse_jobs (
      user_id, file_id, parser, status, metadata
    ) values (
      owner_id, target.id, v_parser_name, 'queued',
      jsonb_build_object('storage_provider', v_provider, 'storage_bucket', v_bucket, 'storage_path', v_object_path)
    )
    returning id into v_active_job;
  end if;

  return query
  select target.id, v_active_job, v_changed, target.parse_status;
end
$function$;

revoke all on function public.veyr_register_library_file(text, text, text, text, text, bigint, text, timestamptz, text, jsonb) from public, anon;
grant execute on function public.veyr_register_library_file(text, text, text, text, text, bigint, text, timestamptz, text, jsonb) to authenticated, service_role;

comment on function public.veyr_register_library_file(text, text, text, text, text, bigint, text, timestamptz, text, jsonb) is
  'Atomically registers an uploaded library object, infers supported parsers from filename suffixes, and queues parsing only when new/changed or when retryable work is missing.';

-- Repair already-registered supported files that were misclassified as unknown.
with inferred as (
  select
    id,
    user_id,
    case
      when lower(file_name) like '%.txt' then 'text'
      when lower(file_name) like '%.md' or lower(file_name) like '%.markdown' then 'markdown'
      when lower(file_name) like '%.pdf' then 'pdf'
      when lower(file_name) like '%.docx' then 'docx'
      when lower(file_name) like '%.epub' then 'epub'
      else null
    end as parser_name
  from public.veyr_library_files
  where parser is null or lower(parser) = 'unknown'
)
update public.veyr_library_files f
set parser = inferred.parser_name,
    parser_version = null,
    parse_status = case when f.parse_status = 'unsupported' then 'pending' else f.parse_status end
from inferred
where f.id = inferred.id
  and f.user_id = inferred.user_id
  and inferred.parser_name is not null;

-- The parser worker prefers job.parser over file.parser, so repair the matching
-- paused unknown jobs too. Only the specific unsupported-parser pause is requeued.
with inferred as (
  select
    id,
    user_id,
    case
      when lower(file_name) like '%.txt' then 'text'
      when lower(file_name) like '%.md' or lower(file_name) like '%.markdown' then 'markdown'
      when lower(file_name) like '%.pdf' then 'pdf'
      when lower(file_name) like '%.docx' then 'docx'
      when lower(file_name) like '%.epub' then 'epub'
      else null
    end as parser_name
  from public.veyr_library_files
)
update public.veyr_parse_jobs j
set parser = inferred.parser_name,
    parser_version = null,
    status = case
      when j.status = 'paused'
        and coalesce(j.last_error, '') like 'Parser unknown is not implemented yet%'
        then 'queued'
      else j.status
    end,
    last_error = case
      when j.status = 'paused'
        and coalesce(j.last_error, '') like 'Parser unknown is not implemented yet%'
        then null
      else j.last_error
    end,
    finished_at = case
      when j.status = 'paused'
        and coalesce(j.last_error, '') like 'Parser unknown is not implemented yet%'
        then null
      else j.finished_at
    end
from inferred
where j.file_id = inferred.id
  and j.user_id = inferred.user_id
  and inferred.parser_name is not null
  and (j.parser is null or lower(j.parser) = 'unknown')
  and j.status <> all(array['completed'::text, 'cancelled'::text]);
