-- Veyr runtime foundation: incremental context snapshots, durable generation state,
-- cross-chat handoff, visual digest reuse and cost/performance telemetry.
-- Additive and idempotent; no existing history, summary, memory or asset row is reset.

alter table public.sessions
  add column if not exists cross_thread_handoff_enabled boolean not null default true,
  add column if not exists context_revision bigint not null default 0;

alter table public.veyr_branch_compression_cache
  add column if not exists summary_refresh_count integer not null default 0;

alter table public.veyr_chat_assets
  add column if not exists visual_digest text,
  add column if not exists visual_digest_content_hash text,
  add column if not exists visual_digest_model text,
  add column if not exists visual_digest_updated_at timestamptz,
  add column if not exists visual_visible_until_turn integer not null default 0;

alter table public.llm_usage
  add column if not exists provider text,
  add column if not exists success boolean,
  add column if not exists request_payload_bytes integer,
  add column if not exists history_bytes integer,
  add column if not exists system_prompt_bytes integer,
  add column if not exists tool_schema_bytes integer,
  add column if not exists retrieval_bytes integer,
  add column if not exists tool_rounds integer,
  add column if not exists context_build_ms integer,
  add column if not exists db_fetch_ms integer,
  add column if not exists retrieval_ms integer,
  add column if not exists provider_ttft_ms integer,
  add column if not exists stream_duration_ms integer,
  add column if not exists final_persistence_ms integer,
  add column if not exists total_latency_ms integer,
  add column if not exists duplicate_tool_calls_prevented integer not null default 0,
  add column if not exists duplicate_search_calls_prevented integer not null default 0,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create table if not exists public.veyr_chat_handoffs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_session_id uuid not null,
  source_branch_tip_message_id uuid,
  summary_refresh_count integer not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint veyr_chat_handoffs_session_fkey
    foreign key (user_id, source_session_id)
    references public.sessions(user_id, id) on delete cascade,
  constraint veyr_chat_handoffs_body_check check (btrim(body) <> ''),
  constraint veyr_chat_handoffs_refresh_check check (summary_refresh_count > 0)
);

create unique index if not exists uq_veyr_chat_handoff_refresh
  on public.veyr_chat_handoffs(user_id, source_session_id, summary_refresh_count);
create index if not exists idx_veyr_chat_handoffs_latest
  on public.veyr_chat_handoffs(user_id, created_at desc);

alter table public.user_settings
  add column if not exists latest_chat_handoff_id uuid;

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_settings_latest_chat_handoff_fkey'
      and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_latest_chat_handoff_fkey
      foreign key (latest_chat_handoff_id)
      references public.veyr_chat_handoffs(id)
      on delete set null;
  end if;
end
$constraints$;

create table if not exists public.veyr_context_runtime_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  branch_tip_message_id uuid not null,
  context_revision bigint not null,
  config_fingerprint text not null,
  runtime_fingerprint text not null,
  history_payload jsonb not null,
  token_estimate integer not null default 0,
  message_count integer not null default 0,
  payload_bytes integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_context_runtime_session_fkey
    foreign key (user_id, session_id)
    references public.sessions(user_id, id) on delete cascade,
  constraint veyr_context_runtime_tip_fkey
    foreign key (user_id, session_id, branch_tip_message_id)
    references public.messages(user_id, session_id, id) on delete cascade,
  constraint veyr_context_runtime_payload_object_check
    check (jsonb_typeof(history_payload) = 'array'),
  constraint veyr_context_runtime_payload_size_check
    check (payload_bytes between 0 and 524288),
  constraint veyr_context_runtime_counts_check
    check (token_estimate >= 0 and message_count >= 0)
);

create unique index if not exists uq_veyr_context_runtime_snapshot
  on public.veyr_context_runtime_snapshots(
    user_id, session_id, branch_tip_message_id, context_revision, config_fingerprint
  );
create index if not exists idx_veyr_context_runtime_recent
  on public.veyr_context_runtime_snapshots(user_id, session_id, updated_at desc);

create table if not exists public.veyr_chat_generations (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  user_message_id uuid,
  assistant_message_id uuid,
  assistant_client_id text not null,
  attempt integer not null default 1,
  state text not null,
  request_fingerprint text not null,
  request_snapshot jsonb not null default '{}'::jsonb,
  partial_content text not null default '',
  partial_reasoning text not null default '',
  provider text,
  model text,
  tool_rounds integer not null default 0,
  stop_requested boolean not null default false,
  error_code text,
  error_message text,
  provider_started_at timestamptz,
  provider_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_chat_generations_session_fkey
    foreign key (user_id, session_id)
    references public.sessions(user_id, id) on delete cascade,
  constraint veyr_chat_generations_user_message_fkey
    foreign key (user_id, session_id, user_message_id)
    references public.messages(user_id, session_id, id) on delete cascade,
  constraint veyr_chat_generations_state_check check (
    state in ('draft','saving_user','user_saved','generating','interrupted','completed','failed','stopped')
  ),
  constraint veyr_chat_generations_attempt_check check (attempt > 0),
  constraint veyr_chat_generations_tool_rounds_check check (tool_rounds >= 0)
);

create unique index if not exists uq_veyr_chat_generation_attempt
  on public.veyr_chat_generations(user_id, session_id, user_message_id, attempt)
  where user_message_id is not null;
create index if not exists idx_veyr_chat_generations_recovery
  on public.veyr_chat_generations(user_id, session_id, state, updated_at desc);

create table if not exists public.veyr_chat_generation_rounds (
  generation_id uuid not null references public.veyr_chat_generations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  round_index integer not null,
  request_fingerprint text not null,
  state text not null default 'processing',
  response_status integer,
  response_content_type text,
  response_body text,
  response_headers jsonb not null default '{}'::jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (generation_id, round_index),
  constraint veyr_chat_generation_rounds_state_check check (state in ('processing','completed','failed')),
  constraint veyr_chat_generation_rounds_index_check check (round_index >= 0),
  constraint veyr_chat_generation_rounds_body_size_check check (octet_length(coalesce(response_body, '')) <= 4194304)
);

alter table public.veyr_chat_handoffs enable row level security;
alter table public.veyr_context_runtime_snapshots enable row level security;
alter table public.veyr_chat_generations enable row level security;
alter table public.veyr_chat_generation_rounds enable row level security;

revoke all on table public.veyr_chat_handoffs from anon;
revoke all on table public.veyr_context_runtime_snapshots from anon;
revoke all on table public.veyr_chat_generations from anon;
revoke all on table public.veyr_chat_generation_rounds from anon;
grant select, insert, update, delete on table public.veyr_chat_handoffs to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_context_runtime_snapshots to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_chat_generations to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_chat_generation_rounds to authenticated, service_role;

drop policy if exists veyr_chat_handoffs_owner_all on public.veyr_chat_handoffs;
create policy veyr_chat_handoffs_owner_all on public.veyr_chat_handoffs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists veyr_context_runtime_owner_all on public.veyr_context_runtime_snapshots;
create policy veyr_context_runtime_owner_all on public.veyr_context_runtime_snapshots
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists veyr_chat_generations_owner_all on public.veyr_chat_generations;
create policy veyr_chat_generations_owner_all on public.veyr_chat_generations
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists veyr_chat_generation_rounds_owner_all on public.veyr_chat_generation_rounds;
create policy veyr_chat_generation_rounds_owner_all on public.veyr_chat_generation_rounds
  for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function private.veyr_bump_chat_context_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.sessions
  set context_revision = context_revision + 1
  where user_id = case when tg_op = 'DELETE' then old.user_id else new.user_id end
    and id = case when tg_op = 'DELETE' then old.session_id else new.session_id end;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$function$;

drop trigger if exists veyr_messages_context_revision_update on public.messages;
create trigger veyr_messages_context_revision_update
after update of content, role, parent_message_id, meta on public.messages
for each row execute function private.veyr_bump_chat_context_revision();

drop trigger if exists veyr_messages_context_revision_delete on public.messages;
create trigger veyr_messages_context_revision_delete
after delete on public.messages
for each row execute function private.veyr_bump_chat_context_revision();

-- Returns only the delta after p_from_tip when it is an ancestor of p_to_tip.
-- base_found=false means the caller must fall back to full canonical reconstruction.
create or replace function public.veyr_chat_branch_delta(
  p_session_id uuid,
  p_from_tip uuid,
  p_to_tip uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
  with recursive path as (
    select m.id, m.role, m.content, m.meta, m.parent_message_id, m.created_at, 0 as depth
    from public.messages m
    where m.user_id = auth.uid()
      and m.session_id = p_session_id
      and m.id = p_to_tip
    union all
    select parent.id, parent.role, parent.content, parent.meta,
           parent.parent_message_id, parent.created_at, path.depth + 1
    from public.messages parent
    join path on path.parent_message_id = parent.id
    where parent.user_id = auth.uid()
      and parent.session_id = p_session_id
      and path.id <> p_from_tip
      and path.depth < 10000
  ), selected as (
    select * from path where id <> p_from_tip
  )
  select jsonb_build_object(
    'base_found', exists(select 1 from path where id = p_from_tip),
    'messages', coalesce(
      (select jsonb_agg(to_jsonb(selected) - 'depth' order by selected.depth desc) from selected),
      '[]'::jsonb
    )
  );
$function$;

revoke all on function public.veyr_chat_branch_delta(uuid, uuid, uuid) from public, anon;
grant execute on function public.veyr_chat_branch_delta(uuid, uuid, uuid) to authenticated, service_role;

create or replace view public.llm_usage_daily
with (security_invoker = true) as
select
  (created_at at time zone 'Asia/Shanghai')::date as day,
  module,
  model,
  count(*) as calls,
  sum(prompt_tokens) as prompt_tokens,
  sum(completion_tokens) as completion_tokens,
  sum(total_tokens) as total_tokens,
  sum(cached_tokens) as cached_tokens,
  sum(cache_write_tokens) as cache_write_tokens,
  sum(cost_usd) as cost_usd,
  provider,
  success,
  sum(tool_rounds) as tool_rounds,
  sum(request_payload_bytes) as request_payload_bytes,
  sum(history_bytes) as history_bytes,
  sum(system_prompt_bytes) as system_prompt_bytes,
  sum(tool_schema_bytes) as tool_schema_bytes,
  sum(retrieval_bytes) as retrieval_bytes,
  avg(context_build_ms) as avg_context_build_ms,
  avg(db_fetch_ms) as avg_db_fetch_ms,
  avg(retrieval_ms) as avg_retrieval_ms,
  avg(provider_ttft_ms) as avg_provider_ttft_ms,
  avg(stream_duration_ms) as avg_stream_duration_ms,
  avg(total_latency_ms) as avg_total_latency_ms
from public.llm_usage
group by (created_at at time zone 'Asia/Shanghai')::date, module, model, provider, success;

comment on table public.veyr_context_runtime_snapshots is
  'Bounded, rebuildable branch context snapshots. Cache loss falls back to canonical history reconstruction.';
comment on table public.veyr_chat_generations is
  'Durable visible-reply generation state. Recovery reads never imply a new Provider call.';
comment on table public.veyr_chat_handoffs is
  'Previous-chat continuity notes emitted by an existing Summary refresh; separate from Summary and Memory.';
comment on column public.veyr_chat_assets.visual_digest is
  'Reusable vision description bound to content_hash; ordinary later turns use this instead of resending pixels.';
