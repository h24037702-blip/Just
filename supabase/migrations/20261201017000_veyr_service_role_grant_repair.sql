-- Repair Data API grants for tables introduced by already-applied Veyr migrations.
-- Additive and idempotent: fresh installs and existing deployments converge on the same grants.

grant select, insert, update, delete
  on table public.veyr_scrapling_prefilter_settings
  to service_role;

grant select, insert, update, delete
  on table public.veyr_weread_companion_books, public.veyr_weread_discussions
  to service_role;
