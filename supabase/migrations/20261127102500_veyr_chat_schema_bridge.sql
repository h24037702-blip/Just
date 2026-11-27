-- Veyr production chat-schema bridge.
-- Add only the additive continuity fields required by the browser chat tree/RPC.
-- Existing sessions, message ids and message contents are preserved.

alter table public.sessions
  add column if not exists import_source text,
  add column if not exists external_conversation_id text,
  add column if not exists imported_at timestamptz,
  add column if not exists current_message_id uuid,
  add column if not exists root_message_id uuid,
  add column if not exists source_metadata jsonb not null default '{}'::jsonb;

alter table public.messages
  add column if not exists parent_message_id uuid,
  add column if not exists external_message_id text,
  add column if not exists external_parent_message_id text,
  add column if not exists branch_position integer,
  add column if not exists import_source text,
  add column if not exists source_metadata jsonb not null default '{}'::jsonb;

create unique index if not exists uq_messages_owner_session_id
  on public.messages(user_id, session_id, id);

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_parent_same_session_fkey'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_parent_same_session_fkey
      foreign key (user_id, session_id, parent_message_id)
      references public.messages(user_id, session_id, id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_parent_not_self_check'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_parent_not_self_check
      check (parent_message_id is null or parent_message_id <> id);
  end if;
end
$constraints$;

create index if not exists idx_messages_parent
  on public.messages(user_id, session_id, parent_message_id, created_at);

create unique index if not exists uq_sessions_import_source_external
  on public.sessions(user_id, import_source, external_conversation_id)
  where import_source is not null and external_conversation_id is not null;

create unique index if not exists uq_messages_import_source_external
  on public.messages(user_id, session_id, import_source, external_message_id)
  where import_source is not null and external_message_id is not null;

-- Backfill a safe linear parent chain for legacy messages only when no branch
-- information exists yet. Existing parent links are left untouched.
with ordered as (
  select
    m.id,
    lag(m.id) over (
      partition by m.user_id, m.session_id
      order by m.created_at, coalesce(m.client_created_at, m.created_at), m.id
    ) as inferred_parent,
    row_number() over (
      partition by m.user_id, m.session_id
      order by m.created_at, coalesce(m.client_created_at, m.created_at), m.id
    ) - 1 as inferred_position
  from public.messages m
),
patched as (
  update public.messages m
  set parent_message_id = coalesce(m.parent_message_id, o.inferred_parent),
      branch_position = coalesce(m.branch_position, o.inferred_position::integer)
  from ordered o
  where m.id = o.id
    and (m.parent_message_id is null or m.branch_position is null)
  returning m.user_id, m.session_id
),
ranked as (
  select
    m.user_id,
    m.session_id,
    first_value(m.id) over (
      partition by m.user_id, m.session_id
      order by m.created_at, coalesce(m.client_created_at, m.created_at), m.id
    ) as root_id,
    first_value(m.id) over (
      partition by m.user_id, m.session_id
      order by m.created_at desc, coalesce(m.client_created_at, m.created_at) desc, m.id desc
    ) as tip_id
  from public.messages m
),
one_per_session as (
  select distinct user_id, session_id, root_id, tip_id
  from ranked
)
update public.sessions s
set root_message_id = coalesce(s.root_message_id, r.root_id),
    current_message_id = coalesce(s.current_message_id, r.tip_id)
from one_per_session r
where s.user_id = r.user_id and s.id = r.session_id;

notify pgrst, 'reload schema';
