-- Private user-authored letters addressed only to Veyr.
-- They are deliberately separate from the legacy model-authored letters feature.
create table if not exists public.veyr_letters_to_veyr (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '',
  body text not null default '',
  state text not null default 'draft' check (state in ('draft', 'ready', 'delivered')),
  delivered_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists veyr_letters_to_veyr_user_updated_idx
  on public.veyr_letters_to_veyr (user_id, updated_at desc);

alter table public.veyr_letters_to_veyr enable row level security;

revoke all on table public.veyr_letters_to_veyr from public, anon;
grant select, insert, update, delete on table public.veyr_letters_to_veyr to authenticated, service_role;

drop policy if exists "veyr_letters_to_veyr_select_own" on public.veyr_letters_to_veyr;
create policy "veyr_letters_to_veyr_select_own"
  on public.veyr_letters_to_veyr for select
  using (auth.uid() = user_id);

drop policy if exists "veyr_letters_to_veyr_insert_own" on public.veyr_letters_to_veyr;
create policy "veyr_letters_to_veyr_insert_own"
  on public.veyr_letters_to_veyr for insert
  with check (auth.uid() = user_id);

drop policy if exists "veyr_letters_to_veyr_update_own" on public.veyr_letters_to_veyr;
create policy "veyr_letters_to_veyr_update_own"
  on public.veyr_letters_to_veyr for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "veyr_letters_to_veyr_delete_own" on public.veyr_letters_to_veyr;
create policy "veyr_letters_to_veyr_delete_own"
  on public.veyr_letters_to_veyr for delete
  using (auth.uid() = user_id);

comment on table public.veyr_letters_to_veyr is
  'User-authored letters addressed only to Veyr; excluded from automatic chat/memory injection.';
