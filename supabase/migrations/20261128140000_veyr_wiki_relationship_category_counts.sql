-- Veyr relationship observer semantic migration.
-- Preserve deployed weighted-push columns as legacy evidence, while routing all new
-- relationship reviews to direct red / green / blue category counts.

alter table public.veyr_wiki_relationship_weights
  add column if not exists red_count integer not null default 0 check (red_count >= 0),
  add column if not exists green_count integer not null default 0 check (green_count >= 0),
  add column if not exists blue_count integer not null default 0 check (blue_count >= 0),
  add column if not exists category_migrated_at timestamptz;

update public.veyr_wiki_relationship_weights
set red_count = red_pushes,
    green_count = green_pushes,
    blue_count = blue_pushes,
    category_migrated_at = now()
where category_migrated_at is null;

comment on column public.veyr_wiki_relationship_weights.red_count is
  'Direct count of completed relationship reviews classified red.';
comment on column public.veyr_wiki_relationship_weights.green_count is
  'Direct count of completed relationship reviews classified green.';
comment on column public.veyr_wiki_relationship_weights.blue_count is
  'Direct count of completed relationship reviews classified blue.';
comment on column public.veyr_wiki_relationship_weights.category_migrated_at is
  'One-time migration marker from legacy directional push counts. Legacy push/score columns remain preserved but receive no new category writes.';

create or replace function public.veyr_record_wiki_relationship_category(
  p_user_id uuid,
  p_wiki_entry_id uuid,
  p_category text
)
returns table (
  title text,
  previous_color text,
  review_category text,
  relationship_color text,
  updated_at timestamptz,
  duplicate_today boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_entry public.wiki_entries%rowtype;
  v_state public.veyr_wiki_relationship_weights%rowtype;
  v_previous text;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_tags text[];
  v_red integer := 0;
  v_green integer := 0;
  v_blue integer := 0;
begin
  if p_category not in ('红', '绿', '蓝') then
    raise exception 'Invalid relationship review category' using errcode = '22023';
  end if;

  select *
    into v_entry
  from public.wiki_entries w
  where w.id = p_wiki_entry_id
    and w.user_id = p_user_id
    and w.entry_type = 'person'
  for update;

  if not found then
    raise exception 'Wiki person entry not found' using errcode = 'P0002';
  end if;

  v_previous := case
    when coalesce(v_entry.tags, '{}'::text[]) @> array['关系:红'] then '红'
    when coalesce(v_entry.tags, '{}'::text[]) @> array['关系:绿'] then '绿'
    when coalesce(v_entry.tags, '{}'::text[]) @> array['关系:蓝'] then '蓝'
    else null
  end;

  select *
    into v_state
  from public.veyr_wiki_relationship_weights s
  where s.user_id = p_user_id
    and s.wiki_entry_id = p_wiki_entry_id
  for update;

  if found then
    if v_state.last_reviewed_at is not null
      and (v_state.last_reviewed_at at time zone 'Asia/Singapore')::date = v_today
    then
      return query
      select v_entry.title, v_previous, p_category, v_previous, v_state.last_reviewed_at, true;
      return;
    end if;
    v_red := v_state.red_count;
    v_green := v_state.green_count;
    v_blue := v_state.blue_count;
  end if;

  case p_category
    when '红' then v_red := v_red + 1;
    when '绿' then v_green := v_green + 1;
    when '蓝' then v_blue := v_blue + 1;
  end case;

  insert into public.veyr_wiki_relationship_weights(
    user_id, wiki_entry_id,
    red_count, green_count, blue_count,
    last_reviewed_at, category_migrated_at,
    created_at, updated_at
  )
  values(
    p_user_id, p_wiki_entry_id,
    v_red, v_green, v_blue,
    v_now, v_now,
    v_now, v_now
  )
  on conflict (user_id, wiki_entry_id) do update
  set red_count = excluded.red_count,
      green_count = excluded.green_count,
      blue_count = excluded.blue_count,
      last_reviewed_at = excluded.last_reviewed_at,
      category_migrated_at = coalesce(public.veyr_wiki_relationship_weights.category_migrated_at, excluded.category_migrated_at),
      updated_at = excluded.updated_at;

  -- Historical aggregation/tie behavior is intentionally not invented here.
  -- Until K fixes that rule, the visible tag reflects the most recent completed review.
  select coalesce(array_agg(tag), '{}'::text[])
    into v_tags
  from unnest(coalesce(v_entry.tags, '{}'::text[])) tag
  where tag not in ('关系:红', '关系:绿', '关系:蓝');

  v_tags := array_append(v_tags, '关系:' || p_category);

  update public.wiki_entries
  set tags = v_tags,
      updated_at = v_now
  where id = p_wiki_entry_id
    and user_id = p_user_id;

  return query
  select v_entry.title, v_previous, p_category, p_category, v_now, false;
end
$function$;

revoke all on function public.veyr_record_wiki_relationship_category(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.veyr_record_wiki_relationship_category(uuid, uuid, text)
  to service_role;

comment on function public.veyr_record_wiki_relationship_category(uuid, uuid, text) is
  'Service-only direct red/green/blue relationship review classification. Category totals are not returned to the chat model.';
