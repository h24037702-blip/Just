-- Private storage bucket for source documents and generated/derived library assets.
-- Object names use: <auth.uid()>/<file-id>/<filename>

insert into storage.buckets (id, name, public)
values ('veyr-library', 'veyr-library', false)
on conflict (id) do update set public = false;

drop policy if exists veyr_library_objects_select_own on storage.objects;
create policy veyr_library_objects_select_own
on storage.objects for select to authenticated
using (
  bucket_id = 'veyr-library'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_library_objects_insert_own on storage.objects;
create policy veyr_library_objects_insert_own
on storage.objects for insert to authenticated
with check (
  bucket_id = 'veyr-library'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_library_objects_update_own on storage.objects;
create policy veyr_library_objects_update_own
on storage.objects for update to authenticated
using (
  bucket_id = 'veyr-library'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'veyr-library'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_library_objects_delete_own on storage.objects;
create policy veyr_library_objects_delete_own
on storage.objects for delete to authenticated
using (
  bucket_id = 'veyr-library'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
