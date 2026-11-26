-- Veyr People/Wiki character cards + visual references.
-- Additive/idempotent: ordinary Wiki entries keep working unchanged.

alter table public.wiki_entries
  add column if not exists entry_type text not null default 'note',
  add column if not exists aliases text[] not null default '{}'::text[],
  add column if not exists machine_keys text[] not null default '{}'::text[],
  add column if not exists primary_asset_id uuid,
  add column if not exists secondary_asset_id uuid,
  add column if not exists visual_profile text not null default '',
  add column if not exists image_prompt_notes text not null default '';

do $$ begin
  alter table public.wiki_entries
    add constraint wiki_entries_entry_type_check check (entry_type in ('note','person'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.wiki_entries
    add constraint wiki_entries_primary_asset_id_fkey foreign key (primary_asset_id)
    references public.veyr_chat_assets(id) on delete set null;
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.wiki_entries
    add constraint wiki_entries_secondary_asset_id_fkey foreign key (secondary_asset_id)
    references public.veyr_chat_assets(id) on delete set null;
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.wiki_entries
    add constraint wiki_entries_visual_assets_distinct_check
    check (primary_asset_id is null or secondary_asset_id is null or primary_asset_id <> secondary_asset_id);
exception when duplicate_object then null; end $$;

create index if not exists wiki_entries_aliases_gin_idx on public.wiki_entries using gin (aliases);
create index if not exists wiki_entries_machine_keys_gin_idx on public.wiki_entries using gin (machine_keys);
create index if not exists wiki_entries_people_idx on public.wiki_entries (user_id, entry_type, updated_at desc);

-- Keep the existing compact search contract while extending discovery to aliases/machine keys.
create or replace function public.wiki_search_entries(
  p_search text default '',
  p_category text default null,
  p_tag text default null,
  p_status text default null,
  p_link_title text default null,
  p_before_time timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 31
)
returns table (
  id uuid, user_id uuid, title text, category text, tags text[], status text,
  created_at timestamptz, updated_at timestamptz
)
language sql stable security invoker set search_path = ''
as $function$
  select w.id, w.user_id, w.title, w.category, w.tags, w.status,
    w.created_at, w.updated_at
  from public.wiki_entries w
  where w.user_id = (select auth.uid())
    and (p_category is null or w.category = p_category)
    and (p_tag is null or w.tags @> array[p_tag])
    and (p_status is null or w.status = p_status)
    and (coalesce(btrim(p_search), '') = '' or
      strpos(lower(w.title), lower(btrim(p_search))) > 0 or
      strpos(lower(w.content), lower(btrim(p_search))) > 0 or
      exists (select 1 from unnest(w.tags) t where strpos(lower(t), lower(btrim(p_search))) > 0) or
      exists (select 1 from unnest(w.aliases) a where strpos(lower(a), lower(btrim(p_search))) > 0) or
      exists (select 1 from unnest(w.machine_keys) k where strpos(lower(k), lower(btrim(p_search))) > 0))
    and (p_link_title is null or exists (
      select 1 from regexp_matches(w.content, '\[\[([^\]]+)\]\]', 'g') m
      where btrim(m[1]) = p_link_title
    ))
    and (p_before_id is null or
      (coalesce(w.created_at, '1970-01-01'::timestamptz), w.id) <
      (coalesce(p_before_time, '1970-01-01'::timestamptz), p_before_id))
  order by coalesce(w.created_at, '1970-01-01'::timestamptz) desc, w.id desc
  limit greatest(1, least(coalesce(p_limit, 31), 100));
$function$;

comment on column public.wiki_entries.entry_type is 'note = ordinary Wiki entry; person = People/Wiki character card.';
comment on column public.wiki_entries.machine_keys is 'Hidden model-facing lookup keys. UI keeps them collapsed by default.';
comment on column public.wiki_entries.primary_asset_id is 'One primary visual reference for a person card.';
comment on column public.wiki_entries.secondary_asset_id is 'Optional one secondary/turnaround visual reference for a person card.';
