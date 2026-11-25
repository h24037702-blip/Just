-- Read-only index status for the future manual/retry UI.
-- No provider call happens here; this only reports what is already indexed.

create extension if not exists pgcrypto with schema extensions;

create or replace function public.veyr_embedding_index_status(
  p_profile_id uuid
)
returns table (
  source_type text,
  total_items bigint,
  indexed_items bigint,
  stale_items bigint,
  missing_items bigint,
  queued_jobs bigint,
  failed_jobs bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  profile_exists boolean;
  mem_total bigint;
  mem_indexed bigint;
  mem_stale bigint;
  lib_total bigint;
  lib_indexed bigint;
  lib_stale bigint;
  q_jobs bigint;
  f_jobs bigint;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select exists(
    select 1
    from public.veyr_embedding_profiles p
    where p.id = p_profile_id and p.user_id = owner_id
  ) into profile_exists;

  if not profile_exists then
    raise exception 'Embedding profile not found' using errcode = 'P0002';
  end if;

  select count(*)
  into mem_total
  from public.memory_entries m
  where m.user_id = owner_id
    and m.status = 'confirmed'
    and not m.is_deleted;

  select count(*) filter (
           where e.content_hash = encode(extensions.digest(m.content, 'sha256'), 'hex')
         ),
         count(*) filter (
           where e.content_hash <> encode(extensions.digest(m.content, 'sha256'), 'hex')
         )
  into mem_indexed, mem_stale
  from public.memory_entries m
  join public.veyr_memory_embeddings e
    on e.user_id = m.user_id
   and e.memory_id = m.id
   and e.profile_id = p_profile_id
  where m.user_id = owner_id
    and m.status = 'confirmed'
    and not m.is_deleted;

  select count(*)
  into lib_total
  from public.veyr_library_chunks c
  where c.user_id = owner_id;

  select count(*) filter (where e.content_hash = c.content_hash),
         count(*) filter (where e.content_hash <> c.content_hash)
  into lib_indexed, lib_stale
  from public.veyr_library_chunks c
  join public.veyr_library_chunk_embeddings e
    on e.user_id = c.user_id
   and e.chunk_id = c.id
   and e.profile_id = p_profile_id
  where c.user_id = owner_id;

  select count(*) filter (where status = any(array['queued'::text, 'running'::text, 'paused'::text])),
         count(*) filter (where status = 'failed')
  into q_jobs, f_jobs
  from public.veyr_embedding_jobs j
  where j.user_id = owner_id
    and j.profile_id = p_profile_id;

  return query
  values
    (
      'memory'::text,
      coalesce(mem_total, 0),
      coalesce(mem_indexed, 0),
      coalesce(mem_stale, 0),
      greatest(coalesce(mem_total, 0) - coalesce(mem_indexed, 0) - coalesce(mem_stale, 0), 0),
      coalesce(q_jobs, 0),
      coalesce(f_jobs, 0)
    ),
    (
      'library'::text,
      coalesce(lib_total, 0),
      coalesce(lib_indexed, 0),
      coalesce(lib_stale, 0),
      greatest(coalesce(lib_total, 0) - coalesce(lib_indexed, 0) - coalesce(lib_stale, 0), 0),
      coalesce(q_jobs, 0),
      coalesce(f_jobs, 0)
    );
end
$function$;

revoke all on function public.veyr_embedding_index_status(uuid) from public, anon;
grant execute on function public.veyr_embedding_index_status(uuid) to authenticated, service_role;

comment on function public.veyr_embedding_index_status(uuid) is
  'Reports current/missing/stale vectors for one owned embedding profile without generating or mutating embeddings.';
