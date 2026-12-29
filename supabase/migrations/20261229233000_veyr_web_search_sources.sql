-- Fixed-endpoint search providers; preserve the existing selected credential.
alter table public.veyr_web_search_settings
  add column if not exists api_keys jsonb not null default '{}'::jsonb,
  add column if not exists research_sources_only boolean not null default false;

update public.veyr_web_search_settings
set api_keys = jsonb_set(api_keys, array[provider], to_jsonb(api_key), true)
where nullif(btrim(api_key), '') is not null
  and provider in ('brave', 'tavily', 'exa')
  and not (api_keys ? provider);

alter table public.veyr_web_search_settings
  drop constraint if exists veyr_web_search_settings_provider_check;
alter table public.veyr_web_search_settings
  add constraint veyr_web_search_settings_provider_check
  check (provider in ('brave', 'tavily', 'exa', 'duckduckgo', 'keenable', 'serpapi'));
alter table public.veyr_web_search_settings alter column provider set default 'keenable';
comment on column public.veyr_web_search_settings.api_keys is
  'Owner-scoped credentials keyed by provider; never forwarded to another provider.';
comment on column public.veyr_web_search_settings.research_sources_only is
  'Account-wide Web provider selection; does not enable search or change upstream content filters.';
