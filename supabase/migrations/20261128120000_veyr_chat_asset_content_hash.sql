-- Deduplicate uploaded image bytes without merging per-message asset records.
-- Each upload still gets its own veyr_chat_assets row/origin, while identical
-- local image bytes can reuse the same private Storage object.

alter table public.veyr_chat_assets
  add column if not exists content_hash text;

create index if not exists idx_veyr_chat_assets_content_hash
  on public.veyr_chat_assets(user_id, content_hash, created_at desc)
  where kind = 'image' and source = 'upload' and content_hash is not null;

comment on column public.veyr_chat_assets.content_hash is
  'SHA-256 of uploaded image bytes. Used to reuse private Storage bytes while keeping independent asset rows per chat/message.';

-- Release note: safe to re-run; all DDL above is additive/idempotent.
