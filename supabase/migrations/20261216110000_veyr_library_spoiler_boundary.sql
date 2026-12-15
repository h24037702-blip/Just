-- Library Reader spoiler boundary.
-- Progress is canonical per file, while the browser may keep a local cache for instant resume.

create table if not exists public.veyr_library_reading_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  file_id uuid not null,
  max_chunk_index integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, file_id),
  constraint veyr_library_reading_progress_file_fkey
    foreign key (user_id, file_id)
    references public.veyr_library_files(user_id, id)
    on delete cascade,
  constraint veyr_library_reading_progress_nonnegative
    check (max_chunk_index >= 0)
);

alter table public.veyr_library_reading_progress enable row level security;

revoke all on table public.veyr_library_reading_progress from public, anon, authenticated;
grant all on table public.veyr_library_reading_progress to service_role;

create index if not exists idx_veyr_library_reading_progress_recent
  on public.veyr_library_reading_progress(user_id, updated_at desc);

create or replace function public.veyr_library_mark_reading_progress(
  p_file_id uuid,
  p_max_chunk_index integer,
  p_user_id uuid default null
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid;
  requested integer := greatest(coalesce(p_max_chunk_index, 0), 0);
  available_max integer;
  bounded integer;
  final_progress integer;
begin
  owner_id := case
    when auth.role() = 'service_role' then p_user_id
    else auth.uid()
  end;

  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.veyr_library_files f
    where f.user_id = owner_id and f.id = p_file_id
  ) then
    raise exception 'Library file not found' using errcode = 'P0002';
  end if;

  select max(c.chunk_index)
  into available_max
  from public.veyr_library_chunks c
  where c.user_id = owner_id and c.file_id = p_file_id;

  if available_max is null then
    return 0;
  end if;

  bounded := least(requested, available_max);

  insert into public.veyr_library_reading_progress (
    user_id,
    file_id,
    max_chunk_index,
    updated_at
  ) values (
    owner_id,
    p_file_id,
    bounded,
    now()
  )
  on conflict (user_id, file_id) do update
  set max_chunk_index = greatest(
        public.veyr_library_reading_progress.max_chunk_index,
        excluded.max_chunk_index
      ),
      updated_at = case
        when excluded.max_chunk_index > public.veyr_library_reading_progress.max_chunk_index
          then now()
        else public.veyr_library_reading_progress.updated_at
      end
  returning max_chunk_index into final_progress;

  return final_progress;
end
$function$;

revoke all on function public.veyr_library_mark_reading_progress(uuid, integer, uuid)
from public, anon, authenticated;
grant execute on function public.veyr_library_mark_reading_progress(uuid, integer, uuid)
to service_role;
