-- Veyr user-visible credentials and explicit model-role routing.
-- Provider and Web Search keys are intentionally user-readable/editable product data.

alter table public.llm_providers
  add column if not exists api_key text not null default '';

comment on column public.llm_providers.api_key is
  'User-visible Provider API key. Owner-scoped by llm_providers RLS; Veyr UI may display and edit the full value.';

create table if not exists public.veyr_model_role_settings (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null check (role in ('vision')),
  provider_id uuid references public.llm_providers(id) on delete set null,
  model_id text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, role)
);

alter table public.veyr_model_role_settings enable row level security;

drop policy if exists veyr_model_role_settings_select_own on public.veyr_model_role_settings;
create policy veyr_model_role_settings_select_own
on public.veyr_model_role_settings for select to authenticated
using (user_id = auth.uid());

drop policy if exists veyr_model_role_settings_insert_own on public.veyr_model_role_settings;
create policy veyr_model_role_settings_insert_own
on public.veyr_model_role_settings for insert to authenticated
with check (user_id = auth.uid());

drop policy if exists veyr_model_role_settings_update_own on public.veyr_model_role_settings;
create policy veyr_model_role_settings_update_own
on public.veyr_model_role_settings for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists veyr_model_role_settings_delete_own on public.veyr_model_role_settings;
create policy veyr_model_role_settings_delete_own
on public.veyr_model_role_settings for delete to authenticated
using (user_id = auth.uid());

grant select, insert, update, delete on table public.veyr_model_role_settings to authenticated;
grant all on table public.veyr_model_role_settings to service_role;

alter table public.veyr_web_search_settings
  add column if not exists api_key text not null default '';

comment on column public.veyr_web_search_settings.api_key is
  'User-visible Web Search API key. Owner-scoped by RLS and editable from Veyr settings.';

create or replace function public.veyr_create_provider_v2(
  p_name text,
  p_display_name text,
  p_base_url text,
  p_api_key text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_active boolean;
  v_name text := lower(regexp_replace(coalesce(nullif(btrim(p_name), ''), 'provider'), '[^a-zA-Z0-9_-]+', '_', 'g'));
  v_secret text;
begin
  if v_user is null then raise exception using errcode='42501', message='authentication required'; end if;
  if nullif(btrim(p_display_name), '') is null then
    raise exception using errcode='22023', message='provider display name required';
  end if;
  if btrim(coalesce(p_base_url, '')) !~* '^https://[^[:space:]]+$' then
    raise exception using errcode='22023', message='provider base_url must use https';
  end if;
  if nullif(btrim(p_api_key), '') is null then
    raise exception using errcode='22023', message='provider api key required';
  end if;

  v_secret := 'VEYR_PROVIDER_' || upper(regexp_replace(v_name, '[^A-Z0-9]+', '_', 'g')) || '_API_KEY';

  perform pg_advisory_xact_lock(hashtext(v_user::text));
  select not exists(
    select 1 from public.llm_providers where user_id = v_user and active = true
  ) into v_active;

  insert into public.llm_providers(user_id,name,display_name,base_url,secret_name,api_key,active,priority)
  values(v_user,v_name,btrim(p_display_name),btrim(p_base_url),v_secret,btrim(p_api_key),v_active,1000)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.veyr_create_provider_v2(text,text,text,text) from public, anon;
grant execute on function public.veyr_create_provider_v2(text,text,text,text) to authenticated;
