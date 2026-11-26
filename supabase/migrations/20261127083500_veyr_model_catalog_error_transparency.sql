-- Veyr model-catalog runtime hardening.
-- Safe to apply to databases where older provider migrations were applied by a different CLI/history.

alter table public.enabled_models
  add column if not exists capabilities jsonb not null default '{"text":true}'::jsonb,
  add column if not exists context_length integer,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create unique index if not exists uq_enabled_models_user_provider_model
  on public.enabled_models(user_id, provider_id, model_id);

alter table public.enabled_models enable row level security;

drop policy if exists enabled_models_select_own on public.enabled_models;
drop policy if exists enabled_models_insert_own on public.enabled_models;
drop policy if exists enabled_models_update_own on public.enabled_models;
drop policy if exists enabled_models_delete_own on public.enabled_models;
create policy enabled_models_select_own on public.enabled_models
  for select to authenticated using (user_id = auth.uid());
create policy enabled_models_insert_own on public.enabled_models
  for insert to authenticated with check (user_id = auth.uid());
create policy enabled_models_update_own on public.enabled_models
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy enabled_models_delete_own on public.enabled_models
  for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on table public.enabled_models to authenticated;
grant all on table public.enabled_models to service_role;

create or replace function public.veyr_enable_model_v2(
  p_provider_id uuid,
  p_model_id text,
  p_display_name text,
  p_capabilities jsonb default '{"text":true}'::jsonb,
  p_context_length integer default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_model text := btrim(coalesce(p_model_id, ''));
begin
  if v_user is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  if v_model = '' then
    raise exception using errcode='22023', message='model_id required';
  end if;
  if not exists (
    select 1 from public.llm_providers
    where id = p_provider_id and user_id = v_user
  ) then
    raise exception using errcode='P0002', message='provider not found for current user';
  end if;

  insert into public.enabled_models(
    user_id, provider_id, model_id, display_name, is_default,
    capabilities, context_length, metadata
  ) values (
    v_user, p_provider_id, v_model,
    coalesce(nullif(btrim(p_display_name), ''), v_model), false,
    coalesce(p_capabilities, '{"text":true}'::jsonb), p_context_length, '{}'::jsonb
  )
  on conflict (user_id, provider_id, model_id) do update set
    display_name = excluded.display_name,
    capabilities = excluded.capabilities,
    context_length = excluded.context_length;
end;
$$;

revoke all on function public.veyr_enable_model_v2(uuid,text,text,jsonb,integer) from public, anon;
grant execute on function public.veyr_enable_model_v2(uuid,text,text,jsonb,integer) to authenticated;
