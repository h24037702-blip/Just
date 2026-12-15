-- Provider-level Relay Shield Lite.
-- Default is off. The first version only adds one fixed sacrificial system
-- header for ordinary Chat; no detector, no extra model call, no new service.
alter table public.llm_providers
  add column if not exists relay_shield_mode text not null default 'off';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'llm_providers_relay_shield_mode_check'
      and conrelid = 'public.llm_providers'::regclass
  ) then
    alter table public.llm_providers
      add constraint llm_providers_relay_shield_mode_check
      check (relay_shield_mode in ('off', 'lite'));
  end if;
end
$$;

-- Keep the additive Relay Shield setting recoverable through the existing
-- Provider trash snapshot without changing the trash schema or introducing
-- a second persistence path.
create or replace function public.veyr_restore_provider(p_trash_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_trash public.veyr_provider_trash%rowtype;
  v_provider jsonb;
  v_provider_id uuid;
  v_restore_active boolean;
  v_role jsonb;
  v_profile jsonb;
  v_asset jsonb;
begin
  if v_user is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select * into v_trash
    from public.veyr_provider_trash
   where id=p_trash_id and user_id=v_user
   for update;
  if not found then
    raise exception using errcode='P0002', message='provider trash entry not found';
  end if;

  v_provider := v_trash.provider_snapshot;
  v_provider_id := v_trash.original_provider_id;

  if exists(select 1 from public.llm_providers where id=v_provider_id) then
    raise exception using errcode='23505', message='original provider id is already in use';
  end if;
  if exists(
    select 1 from public.llm_providers
     where user_id=v_user and name=coalesce(v_provider->>'name','')
  ) then
    raise exception using errcode='23505',
      message='a provider with the same internal name already exists';
  end if;

  v_restore_active :=
    coalesce((v_provider->>'active')::boolean, false)
    and not exists(
      select 1 from public.llm_providers
       where user_id=v_user and active=true
    );

  insert into public.llm_providers(
    id,user_id,name,display_name,base_url,secret_name,api_key,
    active,priority,relay_shield_mode,created_at,updated_at
  ) values (
    v_provider_id,
    v_user,
    coalesce(v_provider->>'name',''),
    coalesce(v_provider->>'display_name',v_provider->>'name',''),
    coalesce(v_provider->>'base_url',''),
    coalesce(v_provider->>'secret_name',''),
    coalesce(v_provider->>'api_key',''),
    v_restore_active,
    coalesce((v_provider->>'priority')::integer,1000),
    case when v_provider->>'relay_shield_mode'='lite' then 'lite' else 'off' end,
    coalesce((v_provider->>'created_at')::timestamptz,now()),
    now()
  );

  insert into public.enabled_models(
    id,user_id,provider_id,model_id,display_name,is_default,
    enabled_at,capabilities,context_length,metadata
  )
  select
    x.id,
    v_user,
    v_provider_id,
    x.model_id,
    x.display_name,
    x.is_default,
    coalesce(x.enabled_at,now()),
    coalesce(x.capabilities,'{"text":true}'::jsonb),
    x.context_length,
    coalesce(x.metadata,'{}'::jsonb)
  from jsonb_to_recordset(v_trash.enabled_models_snapshot) as x(
    id uuid,
    user_id uuid,
    provider_id uuid,
    model_id text,
    display_name text,
    is_default boolean,
    enabled_at timestamptz,
    capabilities jsonb,
    context_length integer,
    metadata jsonb
  )
  where x.user_id=v_user and x.provider_id=v_provider_id
  on conflict (user_id,provider_id,model_id) do nothing;

  for v_role in
    select value from jsonb_array_elements(v_trash.role_settings_snapshot)
  loop
    update public.veyr_model_role_settings
       set provider_id=v_provider_id,
           model_id=coalesce(v_role->>'model_id', model_id),
           updated_at=now()
     where user_id=v_user
       and role=v_role->>'role'
       and provider_id is null;
  end loop;

  if v_trash.image_settings_snapshot is not null then
    update public.veyr_image_settings
       set provider_id=v_provider_id,
           model_id=coalesce(v_trash.image_settings_snapshot->>'model_id', model_id),
           enabled=coalesce((v_trash.image_settings_snapshot->>'enabled')::boolean, enabled),
           updated_at=now()
     where user_id=v_user and provider_id is null;
  end if;

  for v_profile in
    select value from jsonb_array_elements(v_trash.embedding_profiles_snapshot)
  loop
    update public.veyr_embedding_profiles
       set provider_id=v_provider_id, updated_at=now()
     where user_id=v_user
       and id=(v_profile->>'id')::uuid
       and provider_id is null;
  end loop;

  for v_asset in
    select value from jsonb_array_elements(v_trash.chat_asset_ids)
  loop
    update public.veyr_chat_assets
       set provider_id=v_provider_id
     where user_id=v_user
       and id=(trim(both '"' from v_asset::text))::uuid
       and provider_id is null;
  end loop;

  -- If the restored Provider used to be active but another Provider became
  -- active in the meantime, keep the current choice. Otherwise ensure that a
  -- user with no active Provider regains one.
  if not exists(
    select 1 from public.llm_providers where user_id=v_user and active=true
  ) then
    update public.llm_providers set active=true
     where id=v_provider_id and user_id=v_user;
  end if;

  delete from public.veyr_provider_trash
   where id=p_trash_id and user_id=v_user;

  return v_provider_id;
end;
$$;
