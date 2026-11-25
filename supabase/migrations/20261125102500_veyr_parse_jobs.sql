-- Resumable document parsing jobs for large PDF/DOCX/EPUB/TXT/MD files.
-- Parsing is intentionally separate from embedding so a file can be fully searchable by FTS
-- before any embedding provider is configured.

create table if not exists public.veyr_parse_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_id uuid not null,
  parser text,
  parser_version text,
  status text not null default 'queued',
  total_units integer not null default 0,
  completed_units integer not null default 0,
  failed_units integer not null default 0,
  retry_count integer not null default 0,
  cursor jsonb not null default '{}'::jsonb,
  last_error text,
  metadata jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_parse_jobs_file_fkey
    foreign key (user_id, file_id)
    references public.veyr_library_files(user_id, id)
    on delete cascade,
  constraint veyr_parse_jobs_status_check check (status = any (array[
    'queued'::text, 'running'::text, 'paused'::text, 'failed'::text,
    'completed'::text, 'cancelled'::text
  ])),
  constraint veyr_parse_jobs_counts_check check (
    total_units >= 0 and completed_units >= 0 and failed_units >= 0 and retry_count >= 0
    and completed_units + failed_units <= total_units
  )
);

create index if not exists idx_veyr_parse_jobs_queue
  on public.veyr_parse_jobs(user_id, status, created_at);
create index if not exists idx_veyr_parse_jobs_file
  on public.veyr_parse_jobs(user_id, file_id, created_at desc);

drop trigger if exists trg_veyr_parse_jobs_updated_at on public.veyr_parse_jobs;
create trigger trg_veyr_parse_jobs_updated_at
  before update on public.veyr_parse_jobs
  for each row execute function public.set_updated_at();

alter table public.veyr_parse_jobs enable row level security;
revoke all on table public.veyr_parse_jobs from anon;
grant select, insert, update, delete on table public.veyr_parse_jobs to authenticated, service_role;

drop policy if exists veyr_parse_jobs_select_own on public.veyr_parse_jobs;
create policy veyr_parse_jobs_select_own on public.veyr_parse_jobs
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists veyr_parse_jobs_insert_own on public.veyr_parse_jobs;
create policy veyr_parse_jobs_insert_own on public.veyr_parse_jobs
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists veyr_parse_jobs_update_own on public.veyr_parse_jobs;
create policy veyr_parse_jobs_update_own on public.veyr_parse_jobs
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists veyr_parse_jobs_delete_own on public.veyr_parse_jobs;
create policy veyr_parse_jobs_delete_own on public.veyr_parse_jobs
  for delete to authenticated using (user_id = (select auth.uid()));

comment on table public.veyr_parse_jobs is
  'Resumable file parsing ledger. Upload/storage survives parser failure; a later retry continues from cursor/progress.';
