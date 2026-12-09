create table if not exists public.workflow_instruction_configs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  config jsonb not null default '{"schemaVersion":1,"items":[],"presets":[],"defaultPresetId":null,"sessionPresetIds":{}}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.workflow_instruction_configs enable row level security;

drop policy if exists workflow_instruction_configs_owner_all on public.workflow_instruction_configs;
create policy workflow_instruction_configs_owner_all
on public.workflow_instruction_configs for all to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

revoke all on table public.workflow_instruction_configs from public, anon;
grant select, insert, update, delete on table public.workflow_instruction_configs to authenticated;
grant all on table public.workflow_instruction_configs to service_role;
