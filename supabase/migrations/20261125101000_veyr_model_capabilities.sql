-- Additive model metadata for future vision/image/embedding/rerank support.
-- Existing model selection remains unchanged: all existing rows default to text-capable.

alter table public.enabled_models
  add column if not exists capabilities jsonb not null default '{"text":true}'::jsonb,
  add column if not exists context_length integer,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.enabled_models
  drop constraint if exists enabled_models_capabilities_object_check,
  add constraint enabled_models_capabilities_object_check
    check (jsonb_typeof(capabilities) = 'object'),
  drop constraint if exists enabled_models_metadata_object_check,
  add constraint enabled_models_metadata_object_check
    check (jsonb_typeof(metadata) = 'object'),
  drop constraint if exists enabled_models_context_length_check,
  add constraint enabled_models_context_length_check
    check (context_length is null or context_length > 0);

comment on column public.enabled_models.capabilities is
  'Optional capability flags, e.g. text/vision/tools/image_generation/embedding/rerank. Existing rows remain text-capable.';
comment on column public.enabled_models.context_length is
  'Provider-advertised or user-supplied context length; nullable when unknown.';
comment on column public.enabled_models.metadata is
  'Provider-specific model metadata. UI/runtime must ignore unknown keys.';
