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
