-- Chat Summary V2: configurable refresh cadence and branch-scoped manual controls.
alter table public.user_settings
  add column if not exists compression_refresh_messages integer not null default 12;

alter table public.user_settings
  drop constraint if exists user_settings_compression_refresh_messages_check;

alter table public.user_settings
  add constraint user_settings_compression_refresh_messages_check
  check (compression_refresh_messages between 0 and 200);

alter table public.veyr_branch_compression_cache
  add column if not exists summary_paused boolean not null default false,
  add column if not exists previous_summary_text text,
  add column if not exists previous_compressed_up_to_message_id uuid,
  add column if not exists previous_saved_at timestamptz;

comment on column public.user_settings.compression_refresh_messages is
  'Number of newly compressible messages before refreshing an existing runtime summary; 0 pauses interval refresh while manual summary remains available.';
comment on column public.veyr_branch_compression_cache.summary_paused is
  'Branch-scoped Chat summary auto-refresh pause flag.';
comment on column public.veyr_branch_compression_cache.previous_summary_text is
  'Single-step previous Chat summary backup for restore.';
