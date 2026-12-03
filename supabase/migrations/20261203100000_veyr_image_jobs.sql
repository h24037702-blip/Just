-- Veyr: durable asynchronous image jobs.
-- Generation requests are decoupled from one chat/tool round so slow providers cannot
-- lose completed images when the model response or Edge request finishes first.

create table if not exists public.veyr_image_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  origin_message_id uuid references public.messages(id) on delete set null,
  provider_id uuid references public.llm_providers(id) on delete set null,
  model_id text not null,
  protocol text not null default 'auto',
  prompt text not null,
  aspect_ratio text not null default '1:1',
  reference_asset_ids uuid[] not null default '{}'::uuid[],
  status text not null default 'queued',
  provider_status text,
  provider_task_id text,
  callback_token text not null,
  asset_id uuid references public.veyr_chat_assets(id) on delete set null,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint veyr_image_jobs_status_check
    check (status in ('queued','submitting','processing','success','fail','interrupted')),
  constraint veyr_image_jobs_protocol_check
    check (protocol in ('auto','openrouter','openai','task','gemini','generic')),
  constraint veyr_image_jobs_callback_token_nonempty
    check (length(callback_token) >= 32)
);

create unique index if not exists idx_veyr_image_jobs_callback_token
  on public.veyr_image_jobs(callback_token);
create unique index if not exists idx_veyr_image_jobs_provider_task
  on public.veyr_image_jobs(user_id, provider_id, provider_task_id)
  where provider_task_id is not null;
create index if not exists idx_veyr_image_jobs_session_created
  on public.veyr_image_jobs(user_id, session_id, created_at desc);
create index if not exists idx_veyr_image_jobs_pending
  on public.veyr_image_jobs(user_id, status, updated_at desc)
  where status in ('queued','submitting','processing','interrupted');

alter table public.veyr_image_jobs enable row level security;
drop policy if exists veyr_image_jobs_owner_all on public.veyr_image_jobs;
create policy veyr_image_jobs_owner_all
  on public.veyr_image_jobs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on table public.veyr_image_jobs to authenticated, service_role;

comment on table public.veyr_image_jobs is
  'Durable image-generation jobs. The chat turn only submits; provider completion may arrive later via background execution or callback.';
comment on column public.veyr_image_jobs.callback_token is
  'Opaque callback capability token. Never expose through public model prompts or logs.';
