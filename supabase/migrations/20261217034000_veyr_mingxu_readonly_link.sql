-- Dedicated revocable read-only token for the official Muse / 明绪 bridge.
-- The raw token is never stored; only its SHA-256 hash is persisted.

create table if not exists public.veyr_mingxu_bridge_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  label text not null default '明绪',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists veyr_mingxu_bridge_tokens_user_active_idx
  on public.veyr_mingxu_bridge_tokens (user_id, created_at desc)
  where revoked_at is null;

alter table public.veyr_mingxu_bridge_tokens enable row level security;

drop policy if exists "mingxu bridge owner select" on public.veyr_mingxu_bridge_tokens;
create policy "mingxu bridge owner select"
  on public.veyr_mingxu_bridge_tokens
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "mingxu bridge owner update" on public.veyr_mingxu_bridge_tokens;
create policy "mingxu bridge owner update"
  on public.veyr_mingxu_bridge_tokens
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on table public.veyr_mingxu_bridge_tokens to service_role;

revoke all on table public.veyr_mingxu_bridge_tokens from anon;
revoke insert, delete on table public.veyr_mingxu_bridge_tokens from authenticated;
grant select, update on table public.veyr_mingxu_bridge_tokens to authenticated;
