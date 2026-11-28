-- Expand the existing thin Web Search adapter selector.
-- No new tables/columns and no credential duplication.
-- Selector-only migration: runtime adapters remain in the existing veyr-web-search-mcp.
-- Release-order regression list updated in the same release line.

alter table public.veyr_web_search_settings
  drop constraint if exists veyr_web_search_settings_provider_check;

alter table public.veyr_web_search_settings
  add constraint veyr_web_search_settings_provider_check
  check (provider in ('brave', 'tavily', 'exa', 'duckduckgo'));

comment on column public.veyr_web_search_settings.provider is
  'Selected Web Search adapter: brave, tavily, exa, or duckduckgo.';
