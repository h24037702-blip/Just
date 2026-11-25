-- Veyr V7.7: independent image generation provider/model settings.
create table if not exists public.veyr_image_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  provider_id uuid references public.llm_providers(id) on delete set null,
  model_id text not null default '',
  default_aspect_ratio text not null default '1:1',
  allow_auto_tool boolean not null default true,
  max_reference_images integer not null default 3 check (max_reference_images between 0 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.veyr_image_settings enable row level security;
drop policy if exists veyr_image_settings_owner_all on public.veyr_image_settings;
create policy veyr_image_settings_owner_all
  on public.veyr_image_settings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop trigger if exists trg_veyr_image_settings_updated_at on public.veyr_image_settings;
create trigger trg_veyr_image_settings_updated_at
  before update on public.veyr_image_settings
  for each row execute function public.set_updated_at();

grant select, insert, update, delete on table public.veyr_image_settings to authenticated, service_role;
