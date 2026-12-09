create table if not exists public.workflow_instruction_configs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  config jsonb not null default '{"schemaVersion":1,"items":[],"presets":[],"defaultPresetId":null,"sessionPresetIds":{}}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.workflow_instruction_configs enable row level security;

drop policy if exists "workflow_instruction_configs_select_own" on public.workflow_instruction_configs;
create policy "workflow_instruction_configs_select_own"
  on public.workflow_instruction_configs
  for select
  using (auth.uid() = user_id);

drop policy if exists "workflow_instruction_configs_insert_own" on public.workflow_instruction_configs;
create policy "workflow_instruction_configs_insert_own"
  on public.workflow_instruction_configs
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "workflow_instruction_configs_update_own" on public.workflow_instruction_configs;
create policy "workflow_instruction_configs_update_own"
  on public.workflow_instruction_configs
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "workflow_instruction_configs_delete_own" on public.workflow_instruction_configs;
create policy "workflow_instruction_configs_delete_own"
  on public.workflow_instruction_configs
  for delete
  using (auth.uid() = user_id);
