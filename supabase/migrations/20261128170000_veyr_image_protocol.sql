-- Veyr image media protocol selection.
-- Keep Provider identity canonical in llm_providers; this is only the image transport preference.

alter table public.veyr_image_settings
  add column if not exists image_protocol text not null default 'auto';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'veyr_image_settings_image_protocol_check'
      and conrelid = 'public.veyr_image_settings'::regclass
  ) then
    alter table public.veyr_image_settings
      add constraint veyr_image_settings_image_protocol_check
      check (image_protocol in ('auto', 'openrouter', 'openai', 'task'));
  end if;
end
$$;

comment on column public.veyr_image_settings.image_protocol is
  'Image media transport preference only: auto, openrouter, openai, or task. Provider identity remains in llm_providers.';
