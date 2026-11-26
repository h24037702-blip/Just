-- Allow all configurable model roles to reuse the same provider/model routing table.

alter table public.veyr_model_role_settings
  drop constraint if exists veyr_model_role_settings_role_check;

alter table public.veyr_model_role_settings
  add constraint veyr_model_role_settings_role_check
  check (role in ('vision','summarizer','memory_extract'));
