-- Veyr canonical provider catalog migration.
-- llm_providers + enabled_models are the Veyr frontend source of truth.
-- Legacy providers/provider_models are retained for Mini Runtime compatibility.

insert into public.llm_providers (
  user_id,
  name,
  display_name,
  base_url,
  secret_name,
  active,
  priority
)
select
  p.user_id,
  p.name,
  p.name,
  p.api_base_url,
  p.secret_name,
  false,
  p.priority
from public.providers p
on conflict (user_id, name) do nothing;

-- If a user has no canonical active provider yet, activate exactly one by priority.
with ranked as (
  select
    lp.id,
    lp.user_id,
    row_number() over (
      partition by lp.user_id
      order by lp.priority asc, lp.created_at asc, lp.id asc
    ) as rn
  from public.llm_providers lp
), candidates as (
  select r.id, r.user_id
  from ranked r
  where r.rn = 1
    and not exists (
      select 1
      from public.llm_providers active_lp
      where active_lp.user_id = r.user_id
        and active_lp.active = true
    )
)
update public.llm_providers lp
set active = true
from candidates c
where lp.id = c.id;

insert into public.enabled_models (
  user_id,
  provider_id,
  model_id,
  display_name,
  is_default
)
select
  pm.user_id,
  lp.id,
  pm.model_id,
  pm.model_id,
  pm.is_default
from public.provider_models pm
join public.providers legacy_provider
  on legacy_provider.id = pm.provider_id
 and legacy_provider.user_id = pm.user_id
join public.llm_providers lp
  on lp.user_id = legacy_provider.user_id
 and lp.name = legacy_provider.name
where pm.enabled = true
on conflict (user_id, provider_id, model_id) do update
set
  display_name = coalesce(public.enabled_models.display_name, excluded.display_name),
  is_default = public.enabled_models.is_default or excluded.is_default;

comment on table public.providers is
  'Legacy Mini Runtime compatibility table. Veyr frontend uses llm_providers as the canonical provider catalog.';
comment on table public.provider_models is
  'Legacy Mini Runtime compatibility table. Veyr frontend uses llm_providers/enabled_models as the canonical model catalog.';
