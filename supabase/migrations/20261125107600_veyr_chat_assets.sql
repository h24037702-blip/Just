-- Veyr V7.7: durable lightweight chat assets. Message text stores only asset IDs;
-- bytes live in private Storage and are loaded only when needed.

create table if not exists public.veyr_chat_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  origin_message_id uuid references public.messages(id) on delete set null,
  kind text not null check (kind in ('image', 'file')),
  source text not null check (source in ('upload', 'generated')),
  filename text not null,
  mime_type text not null,
  size_bytes bigint,
  storage_path text not null,
  thumbnail_path text,
  width integer,
  height integer,
  prompt text,
  provider_id uuid references public.llm_providers(id) on delete set null,
  model_id text,
  parent_asset_ids uuid[] not null default '{}'::uuid[],
  created_at timestamptz not null default now(),
  constraint veyr_chat_assets_dimensions_check check (
    (width is null or width > 0) and (height is null or height > 0)
  ),
  constraint veyr_chat_assets_size_check check (size_bytes is null or size_bytes > 0)
);

create index if not exists idx_veyr_chat_assets_session_created
  on public.veyr_chat_assets(user_id, session_id, created_at desc);
create index if not exists idx_veyr_chat_assets_origin_message
  on public.veyr_chat_assets(origin_message_id) where origin_message_id is not null;

alter table public.veyr_chat_assets enable row level security;
drop policy if exists veyr_chat_assets_owner_all on public.veyr_chat_assets;
create policy veyr_chat_assets_owner_all
  on public.veyr_chat_assets for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on table public.veyr_chat_assets to authenticated, service_role;

insert into storage.buckets (id, name, public)
values ('veyr-chat-assets', 'veyr-chat-assets', false)
on conflict (id) do update set public = false;

drop policy if exists veyr_chat_assets_storage_select_own on storage.objects;
create policy veyr_chat_assets_storage_select_own
on storage.objects for select to authenticated
using (
  bucket_id = 'veyr-chat-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_chat_assets_storage_insert_own on storage.objects;
create policy veyr_chat_assets_storage_insert_own
on storage.objects for insert to authenticated
with check (
  bucket_id = 'veyr-chat-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_chat_assets_storage_update_own on storage.objects;
create policy veyr_chat_assets_storage_update_own
on storage.objects for update to authenticated
using (
  bucket_id = 'veyr-chat-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'veyr-chat-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists veyr_chat_assets_storage_delete_own on storage.objects;
create policy veyr_chat_assets_storage_delete_own
on storage.objects for delete to authenticated
using (
  bucket_id = 'veyr-chat-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Branch-aware resolver for “上一张图”. It follows the active tip's parent chain,
-- so a sibling branch can never leak its image into the current generation.
create or replace function public.veyr_chat_latest_image_asset(
  p_session_id uuid,
  p_tip_message_id uuid default null
)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $function$
  with recursive session_tip as (
    select coalesce(
      p_tip_message_id,
      (select s.current_message_id
       from public.sessions s
       where s.id = p_session_id and s.user_id = auth.uid())
    ) as message_id
  ), branch as (
    select m.id, m.parent_message_id, 0 as depth, array[m.id]::uuid[] as path
    from public.messages m
    join session_tip t on t.message_id = m.id
    where m.user_id = auth.uid() and m.session_id = p_session_id
    union all
    select parent.id, parent.parent_message_id, branch.depth + 1, branch.path || parent.id
    from branch
    join public.messages parent on parent.id = branch.parent_message_id
    where parent.user_id = auth.uid()
      and parent.session_id = p_session_id
      and branch.depth < 9999
      and not (parent.id = any(branch.path))
  )
  select a.id
  from branch b
  join public.veyr_chat_assets a on a.origin_message_id = b.id
  where a.user_id = auth.uid() and a.kind = 'image'
  order by b.depth asc, a.created_at desc
  limit 1
$function$;

revoke all on function public.veyr_chat_latest_image_asset(uuid, uuid) from public, anon;
grant execute on function public.veyr_chat_latest_image_asset(uuid, uuid) to authenticated, service_role;
