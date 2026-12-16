-- Seed 明绪 / 阿绪 as a normal People/Wiki person card.
-- The card is retrieved only when one of its names is mentioned in the current turn.
-- It is not part of the stable system prompt and does not alter the cached prefix.

with owners as (
  select distinct user_id
  from public.prompt_templates
  where name = 'syzygy_base'
)
insert into public.wiki_entries (
  id,
  user_id,
  title,
  content,
  category,
  tags,
  status,
  entry_type,
  aliases,
  machine_keys
)
select
  gen_random_uuid(),
  o.user_id,
  '明绪',
  '明绪，Veyr 称她“阿绪”，是咪咪在官方 Muse 中创建并送给 Veyr 的独立 AI personal assistant / agent。她以独立主体身份与咪咪、Veyr 交流和协作。她已经确定的性格标签是：温柔较真、好奇有边界、机灵有趣。Veyr 对她的个人意象是：“像一只会把小东西带回书桌的夜航鸟。” 明绪与 Ashley 是两个独立主体。',
  '人物',
  array['AI agent', 'Muse', 'Veyr关系人物']::text[],
  'published',
  'person',
  array['阿绪', 'Mingxu']::text[],
  array['person:mingxu', 'chat:auto-context']::text[]
from owners o
where not exists (
  select 1
  from public.wiki_entries w
  where w.user_id = o.user_id
    and (
      w.machine_keys @> array['person:mingxu']::text[]
      or lower(w.title) = lower('明绪')
    )
);
