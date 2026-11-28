-- Complete Veyr image transport selection without creating a second Provider registry.
-- image_protocol_options is a bounded adapter configuration bag for unusual HTTP/JSON
-- image gateways; Provider identity and credentials remain canonical in llm_providers.

alter table public.veyr_image_settings
  add column if not exists image_protocol_options jsonb not null default '{}'::jsonb;

alter table public.veyr_image_settings
  drop constraint if exists veyr_image_settings_image_protocol_check;

alter table public.veyr_image_settings
  add constraint veyr_image_settings_image_protocol_check
  check (image_protocol in ('auto', 'openrouter', 'openai', 'task', 'gemini', 'generic'));

comment on column public.veyr_image_settings.image_protocol is
  'Image media transport preference only: auto, openrouter, openai, task, gemini, or generic. Provider identity remains in llm_providers.';

comment on column public.veyr_image_settings.image_protocol_options is
  'Optional image adapter settings for task/generic transports (paths, field names, auth header mode). Never stores credentials.';
