-- Veyr Library lifecycle: durable promotion from chat attachments, per-file
-- vector cleanup and owner-scoped file deletion. Chat Assets and Library Files
-- remain separate lifecycles; the source id is only provenance.

alter table public.veyr_library_files
  add column if not exists source_chat_asset_id uuid;

-- Source links are provenance only. Deleting the source Stash item or Chat Asset
-- must not delete the independent Library copy. Single-column FKs can SET NULL
-- without touching the Library row's user_id; a trigger below enforces same-owner links.
alter table public.veyr_library_files
  drop constraint if exists veyr_library_files_stash_fkey;
alter table public.veyr_library_files
  add constraint veyr_library_files_stash_fkey
  foreign key (stash_item_id) references public.stash_items(id) on delete set null;

alter table public.veyr_library_files
  drop constraint if exists veyr_library_files_source_chat_asset_fkey;
alter table public.veyr_library_files
  add constraint veyr_library_files_source_chat_asset_fkey
  foreign key (source_chat_asset_id) references public.veyr_chat_assets(id) on delete set null;

create or replace function public.veyr_validate_library_provenance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if new.stash_item_id is not null and not exists (
    select 1 from public.stash_items s
    where s.id = new.stash_item_id and s.user_id = new.user_id
  ) then
    raise exception 'Stash source must belong to the Library owner' using errcode = '42501';
  end if;
  if new.source_chat_asset_id is not null and not exists (
    select 1 from public.veyr_chat_assets a
    where a.id = new.source_chat_asset_id and a.user_id = new.user_id
  ) then
    raise exception 'Chat Asset source must belong to the Library owner' using errcode = '42501';
  end if;
  return new;
end
$function$;

drop trigger if exists trg_veyr_library_files_validate_provenance on public.veyr_library_files;
create trigger trg_veyr_library_files_validate_provenance
  before insert or update of user_id, stash_item_id, source_chat_asset_id
  on public.veyr_library_files
  for each row execute function public.veyr_validate_library_provenance();

revoke all on function public.veyr_validate_library_provenance() from public, anon;
grant execute on function public.veyr_validate_library_provenance() to authenticated, service_role;

create unique index if not exists uq_veyr_library_files_source_chat_asset
  on public.veyr_library_files(user_id, source_chat_asset_id)
  where source_chat_asset_id is not null;

create index if not exists idx_veyr_library_files_source_chat_asset
  on public.veyr_library_files(user_id, source_chat_asset_id)
  where source_chat_asset_id is not null;

create or replace function public.veyr_delete_library_file_vectors(
  p_file_id uuid,
  p_profile_id uuid
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_deleted bigint := 0;
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.veyr_library_files f
    where f.id = p_file_id and f.user_id = v_owner
  ) then
    raise exception 'Library file not found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.veyr_embedding_profiles p
    where p.id = p_profile_id and p.user_id = v_owner
  ) then
    raise exception 'Embedding profile not found' using errcode = 'P0002';
  end if;

  delete from public.veyr_library_chunk_embeddings e
  using public.veyr_library_chunks c
  where e.user_id = v_owner
    and e.profile_id = p_profile_id
    and e.chunk_id = c.id
    and c.user_id = v_owner
    and c.file_id = p_file_id;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end
$function$;

revoke all on function public.veyr_delete_library_file_vectors(uuid, uuid) from public, anon;
grant execute on function public.veyr_delete_library_file_vectors(uuid, uuid) to authenticated, service_role;

create or replace function public.veyr_delete_library_file_record(p_file_id uuid)
returns table (
  storage_provider text,
  storage_bucket text,
  storage_path text
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.veyr_library_files%rowtype;
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  delete from public.veyr_library_files f
  where f.id = p_file_id and f.user_id = v_owner
  returning f.* into v_row;

  if not found then
    raise exception 'Library file not found' using errcode = 'P0002';
  end if;

  return query
  select v_row.storage_provider, v_row.storage_bucket, v_row.storage_path;
end
$function$;

revoke all on function public.veyr_delete_library_file_record(uuid) from public, anon;
grant execute on function public.veyr_delete_library_file_record(uuid) to authenticated, service_role;

comment on column public.veyr_library_files.source_chat_asset_id is
  'Optional provenance link to the source chat asset. Library bytes remain independent so deleting the chat message/asset does not remove the Library file.';
comment on function public.veyr_delete_library_file_vectors(uuid, uuid) is
  'Deletes only one owned file''s vectors for one owned embedding profile. Source chunks remain intact and can be rebuilt.';
comment on function public.veyr_delete_library_file_record(uuid) is
  'Deletes one owned Library database record (cascading parse/chunk/vector rows) and returns storage coordinates for best-effort object cleanup.';
