-- Resumable embedding job controls. Source data remains canonical; vector sidecars
-- can be rebuilt under a new profile without touching memory/library rows.

create or replace function public.veyr_enqueue_embedding_job(
  p_profile_id uuid,
  p_source_type text,
  p_source_id uuid default null,
  p_mode text default 'missing'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  v_source_type text := lower(btrim(coalesce(p_source_type, '')));
  v_mode text := lower(btrim(coalesce(p_mode, 'missing')));
  v_total bigint := 0;
  existing_job uuid;
  new_job uuid;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.veyr_embedding_profiles p
    where p.user_id = owner_id and p.id = p_profile_id
  ) then
    raise exception 'Embedding profile not found' using errcode = 'P0002';
  end if;
  if v_mode not in ('missing', 'rebuild') then
    raise exception 'Embedding mode must be missing or rebuild' using errcode = '22023';
  end if;
  if v_source_type not in ('memory', 'memory_all', 'library_file', 'library_all', 'profile_rebuild') then
    raise exception 'Unsupported embedding source type' using errcode = '22023';
  end if;

  if v_source_type = 'library_file' then
    if p_source_id is null or not exists (
      select 1 from public.veyr_library_files f where f.user_id = owner_id and f.id = p_source_id
    ) then
      raise exception 'Library file not found' using errcode = 'P0002';
    end if;
    select count(*) into v_total from public.veyr_library_chunks c
    where c.user_id = owner_id and c.file_id = p_source_id;
  elsif v_source_type = 'library_all' then
    select count(*) into v_total from public.veyr_library_chunks c where c.user_id = owner_id;
  elsif v_source_type = 'memory' then
    if p_source_id is null or not exists (
      select 1 from public.memory_entries m
      where m.user_id = owner_id and m.id = p_source_id and m.status = 'confirmed' and not m.is_deleted
    ) then
      raise exception 'Memory entry not found' using errcode = 'P0002';
    end if;
    v_total := 1;
  elsif v_source_type = 'memory_all' then
    select count(*) into v_total from public.memory_entries m
    where m.user_id = owner_id and m.status = 'confirmed' and not m.is_deleted;
  else
    select
      (select count(*) from public.veyr_library_chunks c where c.user_id = owner_id)
      +
      (select count(*) from public.memory_entries m where m.user_id = owner_id and m.status = 'confirmed' and not m.is_deleted)
    into v_total;
  end if;

  select j.id into existing_job
  from public.veyr_embedding_jobs j
  where j.user_id = owner_id
    and j.profile_id = p_profile_id
    and j.source_type = v_source_type
    and j.source_id is not distinct from p_source_id
    and j.status = any(array['queued'::text, 'running'::text, 'paused'::text])
    and coalesce(j.metadata->>'mode', 'missing') = v_mode
  order by j.created_at desc
  limit 1;
  if existing_job is not null then return existing_job; end if;

  insert into public.veyr_embedding_jobs (
    user_id, profile_id, source_type, source_id, status,
    total_items, completed_items, failed_items, cursor, metadata
  ) values (
    owner_id, p_profile_id, v_source_type, p_source_id, 'queued',
    greatest(v_total, 0)::integer, 0, 0,
    case when v_source_type = 'profile_rebuild'
      then jsonb_build_object('phase', 'library', 'last_id', null)
      else jsonb_build_object('last_id', null)
    end,
    jsonb_build_object('mode', v_mode)
  ) returning id into new_job;
  return new_job;
end
$function$;

revoke all on function public.veyr_enqueue_embedding_job(uuid, text, uuid, text) from public, anon;
grant execute on function public.veyr_enqueue_embedding_job(uuid, text, uuid, text) to authenticated, service_role;

create or replace function public.veyr_set_active_embedding_profile(p_profile_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  missing_library bigint;
  missing_memory bigint;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.veyr_embedding_profiles p
    where p.user_id = owner_id and p.id = p_profile_id
  ) then
    raise exception 'Embedding profile not found' using errcode = 'P0002';
  end if;

  select count(*) into missing_library
  from public.veyr_library_chunks c
  left join public.veyr_library_chunk_embeddings e
    on e.user_id = c.user_id and e.chunk_id = c.id and e.profile_id = p_profile_id
  where c.user_id = owner_id
    and (e.id is null or e.content_hash is distinct from c.content_hash);

  select count(*) into missing_memory
  from public.memory_entries m
  left join public.veyr_memory_embeddings e
    on e.user_id = m.user_id and e.memory_id = m.id and e.profile_id = p_profile_id
  where m.user_id = owner_id
    and m.status = 'confirmed'
    and not m.is_deleted
    and (e.id is null or e.content_hash is distinct from encode(extensions.digest(m.content, 'sha256'), 'hex'));

  if missing_library + missing_memory > 0 then
    raise exception 'Embedding profile is incomplete (% library, % memory items missing/stale)', missing_library, missing_memory
      using errcode = '55000';
  end if;

  update public.veyr_embedding_profiles p
  set active = false
  where p.user_id = owner_id and p.active;

  update public.veyr_embedding_profiles p
  set active = true, status = 'ready'
  where p.user_id = owner_id and p.id = p_profile_id;
end
$function$;

revoke all on function public.veyr_set_active_embedding_profile(uuid) from public, anon;
grant execute on function public.veyr_set_active_embedding_profile(uuid) to authenticated, service_role;

create or replace function public.veyr_set_embedding_job_status(
  p_job_id uuid,
  p_action text
)
returns text
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  v_action text := lower(btrim(coalesce(p_action, '')));
  current_status text;
  next_status text;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select j.status into current_status
  from public.veyr_embedding_jobs j
  where j.id = p_job_id and j.user_id = owner_id
  for update;

  if current_status is null then
    raise exception 'Embedding job not found' using errcode = 'P0002';
  end if;

  if v_action = 'pause' then
    if current_status not in ('queued', 'running') then
      raise exception 'Only queued/running jobs can be paused' using errcode = '55000';
    end if;
    next_status := 'paused';
  elsif v_action in ('resume', 'retry') then
    if current_status not in ('paused', 'failed') then
      raise exception 'Only paused/failed jobs can be resumed' using errcode = '55000';
    end if;
    next_status := 'queued';
  elsif v_action = 'cancel' then
    if current_status in ('completed', 'cancelled') then return current_status; end if;
    next_status := 'cancelled';
  else
    raise exception 'Unsupported embedding job action' using errcode = '22023';
  end if;

  update public.veyr_embedding_jobs
  set status = next_status,
      last_error = case when next_status = 'queued' then null else last_error end,
      retry_count = case when v_action = 'retry' then retry_count + 1 else retry_count end,
      finished_at = case when next_status = 'cancelled' then now() else null end
  where id = p_job_id and user_id = owner_id;

  return next_status;
end
$function$;

revoke all on function public.veyr_set_embedding_job_status(uuid, text) from public, anon;
grant execute on function public.veyr_set_embedding_job_status(uuid, text) to authenticated, service_role;

create or replace function public.veyr_library_file_index_status(p_profile_id uuid)
returns table (
  file_id uuid,
  total_items bigint,
  indexed_items bigint,
  stale_items bigint,
  missing_items bigint
)
language sql
stable
security invoker
set search_path = ''
as $function$
  select
    c.file_id,
    count(*)::bigint as total_items,
    count(*) filter (where e.content_hash = c.content_hash)::bigint as indexed_items,
    count(*) filter (where e.id is not null and e.content_hash is distinct from c.content_hash)::bigint as stale_items,
    count(*) filter (where e.id is null)::bigint as missing_items
  from public.veyr_library_chunks c
  left join public.veyr_library_chunk_embeddings e
    on e.user_id = c.user_id
   and e.chunk_id = c.id
   and e.profile_id = p_profile_id
  where c.user_id = auth.uid()
    and exists (
      select 1 from public.veyr_embedding_profiles p
      where p.id = p_profile_id and p.user_id = auth.uid()
    )
  group by c.file_id
$function$;

revoke all on function public.veyr_library_file_index_status(uuid) from public, anon;
grant execute on function public.veyr_library_file_index_status(uuid) to authenticated, service_role;
