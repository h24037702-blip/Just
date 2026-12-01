-- Lightweight WeRead companion state. Original highlights/reviews remain in WeRead;
-- Veyr stores only book metadata, cursors/status and tiny discussion indexes.

create table if not exists public.veyr_weread_companion_books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id text not null,
  kind text not null default 'book' check (kind in ('book','album')),
  title text,
  author text,
  read_update_time bigint,
  finish_reading boolean,
  last_checked_at timestamptz,
  last_progress integer check (last_progress is null or (last_progress >= 0 and last_progress <= 100)),
  last_discussed_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, book_id)
);

create index if not exists idx_veyr_weread_companion_user_recent
  on public.veyr_weread_companion_books(user_id, read_update_time desc nulls last, updated_at desc);

create table if not exists public.veyr_weread_discussions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  companion_id uuid not null references public.veyr_weread_companion_books(id) on delete cascade,
  item_type text not null default 'book',
  item_id text not null default '',
  discussed_at timestamptz not null default now(),
  unique (user_id, companion_id, item_type, item_id)
);

alter table public.veyr_weread_companion_books enable row level security;
alter table public.veyr_weread_discussions enable row level security;

drop policy if exists veyr_weread_companion_own on public.veyr_weread_companion_books;
create policy veyr_weread_companion_own on public.veyr_weread_companion_books
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists veyr_weread_discussions_own on public.veyr_weread_discussions;
create policy veyr_weread_discussions_own on public.veyr_weread_discussions
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create or replace function public.veyr_merge_weread_companion_books(
  p_source_book_id text,
  p_target_book_id text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  src public.veyr_weread_companion_books%rowtype;
  dst public.veyr_weread_companion_books%rowtype;
begin
  if owner_id is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if nullif(btrim(p_source_book_id),'') is null or nullif(btrim(p_target_book_id),'') is null
     or p_source_book_id = p_target_book_id then
    raise exception '请选择两条不同记录' using errcode='22023';
  end if;

  select * into src from public.veyr_weread_companion_books
    where user_id=owner_id and book_id=p_source_book_id for update;
  select * into dst from public.veyr_weread_companion_books
    where user_id=owner_id and book_id=p_target_book_id for update;
  if src.id is null or dst.id is null then raise exception '陪读记录不存在' using errcode='P0002'; end if;

  update public.veyr_weread_companion_books set
    title = coalesce(dst.title, src.title),
    author = coalesce(dst.author, src.author),
    read_update_time = case
      when dst.read_update_time is null then src.read_update_time
      when src.read_update_time is null then dst.read_update_time
      else greatest(dst.read_update_time, src.read_update_time) end,
    finish_reading = coalesce(dst.finish_reading, false) or coalesce(src.finish_reading, false),
    last_checked_at = greatest(dst.last_checked_at, src.last_checked_at),
    last_progress = greatest(dst.last_progress, src.last_progress),
    last_discussed_at = greatest(dst.last_discussed_at, src.last_discussed_at),
    metadata = coalesce(src.metadata,'{}'::jsonb) || coalesce(dst.metadata,'{}'::jsonb),
    updated_at = now()
  where id=dst.id;

  insert into public.veyr_weread_discussions(user_id, companion_id, item_type, item_id, discussed_at)
  select user_id, dst.id, item_type, item_id, discussed_at
  from public.veyr_weread_discussions where user_id=owner_id and companion_id=src.id
  on conflict (user_id, companion_id, item_type, item_id)
  do update set discussed_at=greatest(public.veyr_weread_discussions.discussed_at, excluded.discussed_at);

  delete from public.veyr_weread_companion_books where id=src.id and user_id=owner_id;
  return jsonb_build_object('success',true,'targetBookId',p_target_book_id,'deletedSourceBookId',p_source_book_id);
end $$;

revoke all on function public.veyr_merge_weread_companion_books(text,text) from public,anon;
grant execute on function public.veyr_merge_weread_companion_books(text,text) to authenticated;
