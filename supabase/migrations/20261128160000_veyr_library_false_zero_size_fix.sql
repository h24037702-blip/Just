-- Repair Library files whose R2 size was falsely recorded as 0 when HEAD omitted
-- content-length. Only zero-chunk supported files are reconsidered; successfully
-- parsed files are left untouched.
-- Release retrigger: prior database workflow stopped at a stale frontend regression test before preflight.

with affected as (
  select f.id, f.user_id, f.parser
  from public.veyr_library_files f
  where lower(coalesce(f.storage_provider, '')) = 'r2'
    and f.size_bytes = 0
    and lower(coalesce(f.parser, '')) = any(array['text','markdown','pdf','docx','epub'])
    and not exists (
      select 1
      from public.veyr_library_chunks c
      where c.user_id = f.user_id and c.file_id = f.id
    )
)
update public.veyr_library_files f
set size_bytes = null,
    parse_status = 'pending',
    metadata = coalesce(f.metadata, '{}'::jsonb) || jsonb_build_object('size_repair', 'false_zero')
from affected a
where f.id = a.id and f.user_id = a.user_id;

with affected as (
  select f.id, f.user_id
  from public.veyr_library_files f
  where lower(coalesce(f.storage_provider, '')) = 'r2'
    and f.size_bytes is null
    and f.parse_status = 'pending'
    and f.metadata ->> 'size_repair' = 'false_zero'
    and lower(coalesce(f.parser, '')) = any(array['text','markdown','pdf','docx','epub'])
    and not exists (
      select 1
      from public.veyr_library_chunks c
      where c.user_id = f.user_id and c.file_id = f.id
    )
)
update public.veyr_parse_jobs j
set status = 'cancelled',
    finished_at = now(),
    last_error = coalesce(j.last_error, 'Superseded after repairing false zero-byte R2 metadata')
from affected a
where j.file_id = a.id
  and j.user_id = a.user_id
  and j.status = 'completed'
  and coalesce(j.completed_units, 0) = 0;

insert into public.veyr_parse_jobs (
  user_id, file_id, parser, status, metadata
)
select
  f.user_id,
  f.id,
  f.parser,
  'queued',
  jsonb_build_object(
    'storage_provider', f.storage_provider,
    'storage_bucket', f.storage_bucket,
    'storage_path', f.storage_path,
    'repair', 'false_zero_size'
  )
from public.veyr_library_files f
where lower(coalesce(f.storage_provider, '')) = 'r2'
  and f.size_bytes is null
  and f.parse_status = 'pending'
  and lower(coalesce(f.parser, '')) = any(array['text','markdown','pdf','docx','epub'])
  and not exists (
    select 1
    from public.veyr_library_chunks c
    where c.user_id = f.user_id and c.file_id = f.id
  )
  and not exists (
    select 1
    from public.veyr_parse_jobs j
    where j.user_id = f.user_id
      and j.file_id = f.id
      and j.status = any(array['queued','running','paused'])
  );
