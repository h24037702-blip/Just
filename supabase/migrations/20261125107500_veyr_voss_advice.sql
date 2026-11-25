-- Veyr V7.7: Voss Advice. Additive and opt-in; no advice is injected unless a tool is called.

create extension if not exists pg_trgm with schema public;

create table if not exists public.veyr_voss_advice (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '',
  content text not null,
  source_label text not null default 'Voss',
  source_model text not null default 'Sonnet 4.5',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_voss_advice_content_check check (length(btrim(content)) > 0)
);

create index if not exists idx_veyr_voss_advice_user_updated
  on public.veyr_voss_advice(user_id, updated_at desc);
create index if not exists idx_veyr_voss_advice_trgm
  on public.veyr_voss_advice using gin ((coalesce(title, '') || ' ' || content) public.gin_trgm_ops);

alter table public.veyr_voss_advice enable row level security;
drop policy if exists veyr_voss_advice_owner_all on public.veyr_voss_advice;
create policy veyr_voss_advice_owner_all
  on public.veyr_voss_advice for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop trigger if exists trg_veyr_voss_advice_updated_at on public.veyr_voss_advice;
create trigger trg_veyr_voss_advice_updated_at
  before update on public.veyr_voss_advice
  for each row execute function public.set_updated_at();

create table if not exists public.veyr_voss_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  question text not null,
  context_note text,
  status text not null default 'open' check (status in ('open', 'answered', 'dismissed')),
  answer text,
  linked_advice_id uuid references public.veyr_voss_advice(id) on delete set null,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  constraint veyr_voss_questions_question_check check (length(btrim(question)) > 0)
);

create index if not exists idx_veyr_voss_questions_user_status_created
  on public.veyr_voss_questions(user_id, status, created_at desc);

alter table public.veyr_voss_questions enable row level security;
drop policy if exists veyr_voss_questions_owner_all on public.veyr_voss_questions;
create policy veyr_voss_questions_owner_all
  on public.veyr_voss_questions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function public.veyr_voss_search_advice(
  p_query text,
  p_limit integer default 3
)
returns table (
  id uuid,
  title text,
  content text,
  source_label text,
  source_model text,
  updated_at timestamptz,
  rank real
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  raw_query text := btrim(coalesce(p_query, ''));
  q tsquery;
  like_pattern text;
  lim integer := least(greatest(coalesce(p_limit, 3), 1), 6);
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if raw_query = '' then return; end if;

  q := websearch_to_tsquery('simple', raw_query);
  like_pattern := '%' || replace(replace(replace(raw_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return query
  select
    a.id,
    a.title,
    a.content,
    a.source_label,
    a.source_model,
    a.updated_at,
    (
      ts_rank_cd(to_tsvector('simple', coalesce(a.title, '') || ' ' || a.content), q)
      + case when (coalesce(a.title, '') || ' ' || a.content) ilike like_pattern escape '\' then 1.0 else 0.0 end
      + public.similarity(coalesce(a.title, '') || ' ' || a.content, raw_query) * 0.15
    )::real as rank
  from public.veyr_voss_advice a
  where a.user_id = owner_id
    and a.active = true
    and (
      to_tsvector('simple', coalesce(a.title, '') || ' ' || a.content) @@ q
      or (coalesce(a.title, '') || ' ' || a.content) ilike like_pattern escape '\'
      or public.similarity(coalesce(a.title, '') || ' ' || a.content, raw_query) >= 0.12
    )
  order by rank desc, a.updated_at desc
  limit lim;
end
$function$;

revoke all on function public.veyr_voss_search_advice(text, integer) from public, anon;
grant execute on function public.veyr_voss_search_advice(text, integer) to authenticated, service_role;

create or replace function public.veyr_voss_answer_question(
  p_question_id uuid,
  p_answer text,
  p_title text default ''
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  question_row public.veyr_voss_questions%rowtype;
  advice_id uuid;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_answer, ''))) = 0 then
    raise exception 'Answer is required' using errcode = '22023';
  end if;

  select * into question_row
  from public.veyr_voss_questions
  where id = p_question_id and user_id = owner_id
  for update;

  if not found then
    raise exception 'Question not found' using errcode = 'P0002';
  end if;

  insert into public.veyr_voss_advice(user_id, title, content, source_label, source_model)
  values (owner_id, btrim(coalesce(p_title, '')), btrim(p_answer), 'Voss', 'Sonnet 4.5')
  returning id into advice_id;

  update public.veyr_voss_questions
  set status = 'answered',
      answer = btrim(p_answer),
      answered_at = now(),
      linked_advice_id = advice_id
  where id = p_question_id and user_id = owner_id;

  return advice_id;
end
$function$;

revoke all on function public.veyr_voss_answer_question(uuid, text, text) from public, anon;
grant execute on function public.veyr_voss_answer_question(uuid, text, text) to authenticated, service_role;

grant select, insert, update, delete on table public.veyr_voss_advice to authenticated, service_role;
grant select, insert, update, delete on table public.veyr_voss_questions to authenticated, service_role;
