-- Optional generation controls.
-- Per-model send/omit state lives in enabled_models.capabilities so unsupported
-- providers can receive no parameter at all.
alter table public.user_settings
  add column if not exists frequency_penalty numeric not null default 0;
