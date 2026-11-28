-- Provider deletion safety: non-destructive detach + recoverable trash.
-- Canonical llm_providers remains the runtime source of truth. A trashed provider
-- is removed from runtime tables but can be restored from an owner-scoped snapshot.

create table if not exists public.veyr_provider_trash (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  original_provider_id uuid not null,
  provider_name text not null,
  display_name text not null,
  provider_snapshot jsonb not null,
  enabled_models_snapshot jsonb not null default '[]'::jsonb,
  role_settings_snapshot jsonb not null default '[]'::jsonb,
  image_settings_snapshot jsonb,
  embedding_profiles_snapshot jsonb not null default '[]'::jsonb,
  chat_asset_ids jsonb not null default '[]'::jsonb,
  trashed_at timestamptz not null default now()
);

create index if not exists idx_veyr_provider_trash_user_time
  on public.veyr_provider_trash(user_id, trashed_at desc);

alter table public.veyr_provider_trash enable row level security;

drop policy if exists veyr_provider_trash_select_own on public.veyr_provider_trash;
create policy veyr_provider_trash_select_own
  on public.veyr_provider_trash
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.veyr_provider_trash from public, anon;
revoke insert, update, delete on table public.veyr_provider_trash from authenticated;
grant select on table public.veyr_provider_trash to authenticated;
grant all on table public.veyr_provider_trash to service_role;

-- Direct authenticated DELETE is intentionally removed. Destructive operations
-- must pass through the recoverable RPC below.
drop policy if exists llm_providers_delete_own on public.llm_providers;
revoke delete on table public.llm_providers from authenticated;

create or replace function public.veyr_provider_dependency_report(p_provider_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_active boolean;
begin
  if v_user is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  select active into v_active
    from public.llm_providers
   where id = p_provider_id and user_id = v_user;
  if not found then
    raise exception using errcode='P0002', message='provider not found';
  end if;

  return jsonb_build_object(
    'active_chat', v_active,
    'enabled_models', (
      select count(*) from public.enabled_models
       where user_id=v_user and provider_id=p_provider_id
    ),
    'model_roles', coalesce((
      select jsonb_agg(role order by role)
        from public.veyr_model_role_settings
       where user_id=v_user and provider_id=p_provider_id
    ), '[]'::jsonb),
    'image_generation', exists(
      select 1 from public.veyr_image_settings
       where user_id=v_user and provider_id=p_provider_id
    ),
    'embedding_profiles', (
      select count(*) from public.veyr_embedding_profiles
       where user_id=v_user and provider_id=p_provider_id
    ),
    'historical_chat_assets', (
      select count(*) from public.veyr_chat_assets
       where user_id=v_user and provider_id=p_provider_id
    )
  );
end;
$$;

create or replace function public.veyr_detach_provider_usage(p_provider_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_was_active boolean;
  v_next uuid;
  v_report jsonb;
begin
  if v_user is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select active into v_was_active
    from public.llm_providers
   where id=p_provider_id and user_id=v_user
   for update;
  if not found then
    raise exception using errcode='P0002', message='provider not found';
  end if;

  v_report := public.veyr_provider_dependency_report(p_provider_id);

  if v_was_active then
    select id into v_next
      from public.llm_providers
     where user_id=v_user and id<>p_provider_id
     order by priority asc, created_at asc, id asc
     limit 1;
    if v_next is null then
      raise exception using errcode='P0001',
        message='cannot stop using the only active provider; add another provider first';
    end if;
    update public.llm_providers set active=false where id=p_provider_id and user_id=v_user;
    update public.llm_providers set active=true where id=v_next and user_id=v_user;
  end if;

  update public.veyr_model_role_settings
     set provider_id=null, updated_at=now()
   where user_id=v_user and provider_id=p_provider_id;

  update public.veyr_image_settings
     set provider_id=null, enabled=false, updated_at=now()
   where user_id=v_user and provider_id=p_provider_id;

  update public.veyr_embedding_profiles
     set provider_id=null, updated_at=now()
   where user_id=v_user and provider_id=p_provider_id;

  return v_report;
end;
$$;

create or replace function public.veyr_trash_provider(p_provider_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_provider jsonb;
  v_was_active boolean;
  v_trash_id uuid;
  v_next uuid;
begin
  if v_user is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select to_jsonb(p), p.active
    into v_provider, v_was_active
    from public.llm_providers p
   where p.id=p_provider_id and p.user_id=v_user
   for update;
  if not found then
    raise exception using errcode='P0002', message='provider not found';
  end if;

  insert into public.veyr_provider_trash(
    user_id,
    original_provider_id,
    provider_name,
    display_name,
    provider_snapshot,
    enabled_models_snapshot,
    role_settings_snapshot,
    image_settings_snapshot,
    embedding_profiles_snapshot,
    chat_asset_ids
  )
  values (
    v_user,
    p_provider_id,
    coalesce(v_provider->>'name', ''),
    coalesce(v_provider->>'display_name', v_provider->>'name', ''),
    v_provider,
    coalesce((
      select jsonb_agg(to_jsonb(m) order by m.enabled_at asc, m.id asc)
        from public.enabled_models m
       where m.user_id=v_user and m.provider_id=p_provider_id
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(to_jsonb(r) order by r.role asc)
        from public.veyr_model_role_settings r
       where r.user_id=v_user and r.provider_id=p_provider_id
    ), '[]'::jsonb),
    (
      select to_jsonb(i)
        from public.veyr_image_settings i
       where i.user_id=v_user and i.provider_id=p_provider_id
       limit 1
    ),
    coalesce((
      select jsonb_agg(to_jsonb(e) order by e.created_at asc, e.id asc)
        from public.veyr_embedding_profiles e
       where e.user_id=v_user and e.provider_id=p_provider_id
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(to_jsonb(a.id) order by a.created_at asc, a.id asc)
        from public.veyr_chat_assets a
       where a.user_id=v_user and a.provider_id=p_provider_id
    ), '[]'::jsonb)
  )
  returning id into v_trash_id;

  -- Detach live references before removing the canonical Provider.
  update public.veyr_model_role_settings
     set provider_id=null, updated_at=now()
   where user_id=v_user and provider_id=p_provider_id;

  update public.veyr_image_settings
     set provider_id=null, enabled=false, updated_at=now()
   where user_id=v_user and provider_id=p_provider_id;

  update public.veyr_embedding_profiles
     set provider_id=null, updated_at=now()
   where user_id=v_user and provider_id=p_provider_id;

  update public.veyr_chat_assets
     set provider_id=null
   where user_id=v_user and provider_id=p_provider_id;

  delete from public.enabled_models
   where user_id=v_user and provider_id=p_provider_id;

  delete from public.llm_providers
   where id=p_provider_id and user_id=v_user;

  if v_was_active then
    select id into v_next
      from public.llm_providers
     where user_id=v_user
     order by priority asc, created_at asc, id asc
     limit 1;
    if v_next is not null then
      update public.llm_providers set active=true
       where id=v_next and user_id=v_user;
    end if;
  end if;

  return v_trash_id;
end;
$$;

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
    active,priority,created_at,updated_at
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

create or replace function public.veyr_purge_provider_trash(p_trash_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  delete from public.veyr_provider_trash
   where id=p_trash_id and user_id=v_user;
  if not found then
    raise exception using errcode='P0002', message='provider trash entry not found';
  end if;
end;
$$;

-- Legacy callers still using veyr_delete_provider are made safe by routing the
-- operation through the recoverable trash flow.
create or replace function public.veyr_delete_provider(p_provider_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_next uuid;
begin
  if v_user is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  perform public.veyr_trash_provider(p_provider_id);
  select id into v_next
    from public.llm_providers
   where user_id=v_user and active=true
   order by priority asc, created_at asc, id asc
   limit 1;
  return v_next;
end;
$$;

revoke all on function public.veyr_provider_dependency_report(uuid) from public, anon;
revoke all on function public.veyr_detach_provider_usage(uuid) from public, anon;
revoke all on function public.veyr_trash_provider(uuid) from public, anon;
revoke all on function public.veyr_restore_provider(uuid) from public, anon;
revoke all on function public.veyr_purge_provider_trash(uuid) from public, anon;
revoke all on function public.veyr_delete_provider(uuid) from public, anon;

grant execute on function public.veyr_provider_dependency_report(uuid) to authenticated;
grant execute on function public.veyr_detach_provider_usage(uuid) to authenticated;
grant execute on function public.veyr_trash_provider(uuid) to authenticated;
grant execute on function public.veyr_restore_provider(uuid) to authenticated;
grant execute on function public.veyr_purge_provider_trash(uuid) to authenticated;
grant execute on function public.veyr_delete_provider(uuid) to authenticated;
