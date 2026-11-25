-- Storage identity must include the backend provider.
-- Without this, an R2 object and a Supabase object with the same bucket/path collide.

drop index if exists public.uq_veyr_library_files_user_path;

create unique index if not exists uq_veyr_library_files_user_provider_path
  on public.veyr_library_files(user_id, storage_provider, storage_bucket, storage_path);

comment on index public.uq_veyr_library_files_user_provider_path is
  'A physical library object is unique within one user + provider + bucket + path.';
