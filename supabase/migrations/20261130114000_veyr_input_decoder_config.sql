-- Shared H Input Decoder configuration.
-- Keep the small learned-pattern state inside user_settings; no new language table.

alter table public.user_settings
  add column if not exists input_decoder_config jsonb not null default '{
    "confirmed_patterns": [],
    "candidate_patterns": [],
    "disabled_patterns": []
  }'::jsonb;

alter table public.user_settings
  drop constraint if exists user_settings_input_decoder_config_object_check;

alter table public.user_settings
  add constraint user_settings_input_decoder_config_object_check
  check (jsonb_typeof(input_decoder_config) = 'object') not valid;

alter table public.user_settings
  validate constraint user_settings_input_decoder_config_object_check;

comment on column public.user_settings.input_decoder_config is
  'Small shared H input-decoder pattern state: confirmed, candidate, and disabled patterns. Raw conversational input remains in messages.';
