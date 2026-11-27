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

-- Backfill only genuinely branchless legacy linear chats, using the same
-- semantics as the original Veyr branch migration.
with ordered as (
  select
    m.id,
    m.user_id,
    m.session_id,
    lag(m.id) over (
      partition by m.user_id, m.session_id
      order by m.created_at, coalesce(m.client_created_at, m.created_at), m.id
    ) as previous_id,
    row_number() over (
      partition by m.user_id, m.session_id
      order by m.created_at, coalesce(m.client_created_at, m.created_at), m.id
    ) as rn
  from public.messages m
  where m.parent_message_id is null
    and m.import_source is null
), branchless_sessions as (
  select user_id, session_id
  from public.messages
  where import_source is null
  group by user_id, session_id
  having count(*) filter (where parent_message_id is not null) = 0
)
update public.messages m
set parent_message_id = o.previous_id,
    branch_position = case when o.rn = 1 then 0 else coalesce(m.branch_position, 0) end
from ordered o
join branchless_sessions b
  on b.user_id = o.user_id and b.session_id = o.session_id
where m.id = o.id
  and m.user_id = o.user_id
  and m.session_id = o.session_id;

with ranked as (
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
), one_per_session as (
  select distinct user_id, session_id, root_id, tip_id
  from ranked
)
update public.sessions s
set root_message_id = coalesce(s.root_message_id, r.root_id),
    current_message_id = coalesce(s.current_message_id, r.tip_id)
from one_per_session r
where s.user_id = r.user_id
  and s.id = r.session_id;

notify pgrst, 'reload schema';
