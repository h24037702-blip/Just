-- Veyr release hardening: provider atomicity, RP ownership isolation and
-- deployment-neutral database webhooks. Idempotent and safe to re-run.

-- ---------------------------------------------------------------------------
-- Canonical provider invariants
-- ---------------------------------------------------------------------------

-- Normalize any historical duplicate active/default flags before adding the
-- partial uniqueness constraints.
with ranked as (
  select id,
         row_number() over (
           partition by user_id
           order by active desc, priority asc, created_at asc, id asc
         ) as rn
  from public.llm_providers
)
update public.llm_providers p
set active = (r.rn = 1)
from ranked r
where p.id = r.id
  and p.active is distinct from (r.rn = 1);

with ranked as (
  select id,
         row_number() over (
           partition by user_id, provider_id
           order by is_default desc, enabled_at asc, id asc
         ) as rn
  from public.enabled_models
)
update public.enabled_models m
set is_default = (r.rn = 1)
from ranked r
where m.id = r.id
  and m.is_default is distinct from (r.rn = 1);

create unique index if not exists uq_llm_providers_one_active_per_user
  on public.llm_providers(user_id)
  where active = true;

create unique index if not exists uq_enabled_models_one_default_per_provider
  on public.enabled_models(user_id, provider_id)
  where is_default = true;

-- Keep provider tables authenticated-only even though auth.uid() already makes
-- the old PUBLIC policies inert for anon.
drop policy if exists llm_providers_select_own on public.llm_providers;
drop policy if exists llm_providers_insert_own on public.llm_providers;
drop policy if exists llm_providers_update_own on public.llm_providers;
drop policy if exists llm_providers_delete_own on public.llm_providers;
create policy llm_providers_select_own on public.llm_providers
  for select to authenticated using (user_id = (select auth.uid()));
create policy llm_providers_insert_own on public.llm_providers
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy llm_providers_update_own on public.llm_providers
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy llm_providers_delete_own on public.llm_providers
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists enabled_models_select_own on public.enabled_models;
drop policy if exists enabled_models_insert_own on public.enabled_models;
drop policy if exists enabled_models_update_own on public.enabled_models;
drop policy if exists enabled_models_delete_own on public.enabled_models;
create policy enabled_models_select_own on public.enabled_models
  for select to authenticated using (user_id = (select auth.uid()));
create policy enabled_models_insert_own on public.enabled_models
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy enabled_models_update_own on public.enabled_models
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy enabled_models_delete_own on public.enabled_models
  for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.veyr_create_provider(
  p_name text,
  p_display_name text,
  p_base_url text,
  p_secret_name text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_active boolean;
  v_secret text := btrim(coalesce(p_secret_name, ''));
begin
  if v_user is null then raise exception using errcode='42501', message='authentication required'; end if;
  if nullif(btrim(p_name), '') is null or nullif(btrim(p_display_name), '') is null then
    raise exception using errcode='22023', message='provider name/display name required';
  end if;
  if btrim(coalesce(p_base_url, '')) !~* '^https://[^[:space:]]+$' then
    raise exception using errcode='22023', message='provider base_url must use https';
  end if;
  if v_secret !~ '^VEYR_PROVIDER_[A-Z0-9_]+_API_KEY$'
     and v_secret not in (
       'OPENROUTER_API_KEY','AIHUBMIX_API_KEY','OPENAI_API_KEY','ANTHROPIC_API_KEY',
       'GEMINI_API_KEY','GOOGLE_API_KEY','DEEPSEEK_API_KEY','GROQ_API_KEY',
       'MISTRAL_API_KEY','TOGETHER_API_KEY','XAI_API_KEY','COHERE_API_KEY',
       'PERPLEXITY_API_KEY','MOONSHOT_API_KEY','QWEN_API_KEY'
     ) then
    raise exception using errcode='22023', message='provider secret_name is not allowed';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user::text));
  select not exists(
    select 1 from public.llm_providers
    where user_id = v_user and active = true
  ) into v_active;

  insert into public.llm_providers(user_id,name,display_name,base_url,secret_name,active,priority)
  values(v_user,btrim(p_name),btrim(p_display_name),btrim(p_base_url),v_secret,v_active,1000)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.veyr_set_active_provider(p_provider_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception using errcode='42501', message='authentication required'; end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));
  if not exists(select 1 from public.llm_providers where id=p_provider_id and user_id=v_user) then
    raise exception using errcode='P0002', message='provider not found';
  end if;
  update public.llm_providers set active=false where user_id=v_user and active=true and id<>p_provider_id;
  update public.llm_providers set active=true where id=p_provider_id and user_id=v_user;
end;
$$;

create or replace function public.veyr_set_default_model(p_provider_id uuid, p_model_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception using errcode='42501', message='authentication required'; end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text || ':' || p_provider_id::text));
  if not exists(
    select 1 from public.enabled_models
    where user_id=v_user and provider_id=p_provider_id and model_id=p_model_id
  ) then
    raise exception using errcode='P0002', message='enabled model not found';
  end if;
  update public.enabled_models
     set is_default = (model_id = p_model_id)
   where user_id=v_user and provider_id=p_provider_id;
end;
$$;

create or replace function public.veyr_delete_provider(p_provider_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_was_active boolean;
  v_next uuid;
begin
  if v_user is null then raise exception using errcode='42501', message='authentication required'; end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));
  select active into v_was_active from public.llm_providers where id=p_provider_id and user_id=v_user for update;
  if not found then raise exception using errcode='P0002', message='provider not found'; end if;
  delete from public.llm_providers where id=p_provider_id and user_id=v_user;
  if v_was_active then
    select id into v_next
      from public.llm_providers
     where user_id=v_user
     order by priority asc, created_at asc, id asc
     limit 1;
    if v_next is not null then
      update public.llm_providers set active=true where id=v_next and user_id=v_user;
    end if;
  end if;
  return v_next;
end;
$$;

revoke all on function public.veyr_create_provider(text,text,text,text) from public, anon;
revoke all on function public.veyr_set_active_provider(uuid) from public, anon;
revoke all on function public.veyr_set_default_model(uuid,text) from public, anon;
revoke all on function public.veyr_delete_provider(uuid) from public, anon;
grant execute on function public.veyr_create_provider(text,text,text,text) to authenticated;
grant execute on function public.veyr_set_active_provider(uuid) to authenticated;
grant execute on function public.veyr_set_default_model(uuid,text) to authenticated;
grant execute on function public.veyr_delete_provider(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Other user-owned tables that still had authenticated-wide policies.
-- ---------------------------------------------------------------------------

drop policy if exists authenticated_all on public.agent_council;
create policy agent_council_own on public.agent_council
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists authenticated_select on public.outbound_messages;
drop policy if exists authenticated_update on public.outbound_messages;
create policy outbound_messages_select_own on public.outbound_messages
  for select to authenticated using (user_id = (select auth.uid()));
create policy outbound_messages_update_own on public.outbound_messages
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- RP data is user-owned. The old authenticated USING(true) policies allowed
-- account A to read/edit account B rows when multiple accounts shared a DB.
-- Also bind child rows to a session owned by the same user.
-- ---------------------------------------------------------------------------

drop policy if exists authenticated_select on public.rp_sessions;
drop policy if exists authenticated_update on public.rp_sessions;
drop policy if exists authenticated_delete on public.rp_sessions;
drop policy if exists rp_sessions_insert on public.rp_sessions;
create policy rp_sessions_select_own on public.rp_sessions for select to authenticated
  using (user_id = (select auth.uid()));
create policy rp_sessions_insert_own on public.rp_sessions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy rp_sessions_update_own on public.rp_sessions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy rp_sessions_delete_own on public.rp_sessions for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists authenticated_select on public.rp_messages;
drop policy if exists authenticated_update on public.rp_messages;
drop policy if exists authenticated_delete on public.rp_messages;
drop policy if exists rp_messages_insert on public.rp_messages;
create policy rp_messages_select_own on public.rp_messages for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists(select 1 from public.rp_sessions s where s.id = rp_messages.session_id and s.user_id = (select auth.uid()))
  );
create policy rp_messages_insert_own on public.rp_messages for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists(select 1 from public.rp_sessions s where s.id = rp_messages.session_id and s.user_id = (select auth.uid()))
  );
create policy rp_messages_update_own on public.rp_messages for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists(select 1 from public.rp_sessions s where s.id = rp_messages.session_id and s.user_id = (select auth.uid()))
  );
create policy rp_messages_delete_own on public.rp_messages for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists authenticated_select on public.rp_npc_cards;
drop policy if exists authenticated_update on public.rp_npc_cards;
drop policy if exists authenticated_delete on public.rp_npc_cards;
drop policy if exists rp_npc_cards_insert on public.rp_npc_cards;
create policy rp_npc_cards_select_own on public.rp_npc_cards for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists(select 1 from public.rp_sessions s where s.id = rp_npc_cards.session_id and s.user_id = (select auth.uid()))
  );
create policy rp_npc_cards_insert_own on public.rp_npc_cards for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists(select 1 from public.rp_sessions s where s.id = rp_npc_cards.session_id and s.user_id = (select auth.uid()))
  );
create policy rp_npc_cards_update_own on public.rp_npc_cards for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists(select 1 from public.rp_sessions s where s.id = rp_npc_cards.session_id and s.user_id = (select auth.uid()))
  );
create policy rp_npc_cards_delete_own on public.rp_npc_cards for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Remove original-project URLs from live database callbacks. The deployment
-- sets one Vault entry, veyr_functions_base_url, e.g. https://<ref>.supabase.co
-- ---------------------------------------------------------------------------

create or replace function public.notify_push_dispatch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_base_url text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name='push_dispatch_secret' limit 1;
  select decrypted_secret into v_base_url from vault.decrypted_secrets where name='veyr_functions_base_url' limit 1;
  if v_secret is null then raise warning 'notify_push_dispatch: push_dispatch_secret missing, skip'; return new; end if;
  if v_base_url is null or v_base_url !~* '^https://[^[:space:]]+$' then
    raise warning 'notify_push_dispatch: veyr_functions_base_url missing/invalid, skip'; return new;
  end if;
  perform net.http_post(
    url := rtrim(v_base_url,'/') || '/functions/v1/push-dispatch',
    headers := jsonb_build_object('Content-Type','application/json','x-push-dispatch-secret',v_secret),
    body := jsonb_build_object('record',to_jsonb(new)),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'notify_push_dispatch failed: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.notify_push_dispatch() from public, anon, authenticated;

create or replace function private.lounge_kick() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_base_url text;
begin
  if not exists(
    select 1 from public.messages
    where meta->>'api_queue'='pending'
       or (meta->>'api_queue'='running' and (meta->>'api_started_at')::timestamptz < now()-interval '150 seconds')
  ) then return; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name='push_dispatch_secret' limit 1;
  select decrypted_secret into v_base_url from vault.decrypted_secrets where name='veyr_functions_base_url' limit 1;
  if v_secret is null then raise warning 'lounge worker secret unavailable'; return; end if;
  if v_base_url is null or v_base_url !~* '^https://[^[:space:]]+$' then
    raise warning 'lounge worker base URL unavailable'; return;
  end if;
  perform net.http_post(
    url := rtrim(v_base_url,'/') || '/functions/v1/conversation-dispatch',
    headers := jsonb_build_object('Content-Type','application/json','x-lounge-worker-secret',v_secret),
    body := '{"action":"lounge_worker"}'::jsonb,
    timeout_milliseconds := 5000
  );
exception when others then
  raise warning 'lounge worker kick unavailable: %', sqlerrm;
end;
$$;
revoke all on function private.lounge_kick() from public, anon, authenticated;
grant execute on function private.lounge_kick() to service_role;
