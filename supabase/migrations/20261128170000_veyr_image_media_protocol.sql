-- Veyr image media transport selection.
-- Keep Provider identity canonical in llm_providers; this setting only controls
-- the image-generation wire protocol for the dedicated image role.

alter table public.veyr_image_settings
  add column if not exists media_protocol text not null default 'auto';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'veyr_image_settings_media_protocol_check'
      and conrelid = 'public.veyr_image_settings'::regclass
  ) then
    alter table public.veyr_image_settings
      add constraint veyr_image_settings_media_protocol_check
      check (media_protocol in ('auto', 'openrouter', 'openai_compatible', 'task'));
  end if;
end
$$;

comment on column public.veyr_image_settings.media_protocol is
  'Image media transport: auto, openrouter, openai_compatible, or task. Provider identity remains in llm_providers.';
