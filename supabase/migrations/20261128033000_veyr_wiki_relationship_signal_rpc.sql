-- Atomically record one hidden Wiki relationship signal and update the visible color tag.
-- Service-role only: daily Chat exposes this through a gated MCP tool after an explicit review open.

create or replace function public.veyr_record_wiki_relationship_signal(
  p_user_id uuid,
  p_wiki_entry_id uuid,
  p_direction text
)
returns table (
  title text,
  previous_color text,
  direction text,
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
  v_derived text;
  v_target text;
  v_score integer;
  v_red integer := 0;
  v_green integer := 0;
  v_blue integer := 0;
  v_holds integer := 0;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_tags text[];
begin
  if p_direction not in ('red_push', 'green_push', 'blue_push', 'hold') then
    raise exception 'Invalid relationship signal direction' using errcode = '22023';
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
      return query select v_entry.title, v_previous, p_direction, v_previous, v_state.last_reviewed_at, true;
      return;
    end if;
    v_red := v_state.red_pushes;
    v_green := v_state.green_pushes;
    v_blue := v_state.blue_pushes;
    v_holds := v_state.holds;
    v_score := v_state.score;

    -- A manual Wiki color edit is authoritative. Keep historical push counts, but
    -- re-anchor the hidden score to the manually selected visible color.
    v_derived := case when v_score < 0 then '红' when v_score > 0 then '绿' else '蓝' end;
    if v_previous is null or v_previous <> v_derived then
      v_score := case v_previous when '红' then -1 when '绿' then 1 else 0 end;
    end if;
  else
    v_score := case v_previous when '红' then -1 when '绿' then 1 else 0 end;
  end if;

  case p_direction
    when 'red_push' then
      v_red := v_red + 1;
      v_score := v_score - 1;
    when 'green_push' then
      v_green := v_green + 1;
      v_score := v_score + 1;
    when 'blue_push' then
      v_blue := v_blue + 1;
      if v_score > 0 then v_score := v_score - 1;
      elsif v_score < 0 then v_score := v_score + 1;
      end if;
    when 'hold' then
      v_holds := v_holds + 1;
  end case;

  if p_direction = 'hold' then
    v_target := v_previous;
  elsif v_score < 0 then
    v_target := '红';
  elsif v_score > 0 then
    v_target := '绿';
  else
    v_target := '蓝';
  end if;

  insert into public.veyr_wiki_relationship_weights(
    user_id, wiki_entry_id, red_pushes, green_pushes, blue_pushes, holds,
    score, last_reviewed_at, created_at, updated_at
  )
  values(
    p_user_id, p_wiki_entry_id, v_red, v_green, v_blue, v_holds,
    v_score, v_now, v_now, v_now
  )
  on conflict (user_id, wiki_entry_id) do update
  set red_pushes = excluded.red_pushes,
      green_pushes = excluded.green_pushes,
      blue_pushes = excluded.blue_pushes,
      holds = excluded.holds,
      score = excluded.score,
      last_reviewed_at = excluded.last_reviewed_at,
      updated_at = excluded.updated_at;

  if v_target is distinct from v_previous then
    select coalesce(array_agg(tag), '{}'::text[])
      into v_tags
    from unnest(coalesce(v_entry.tags, '{}'::text[])) tag
    where tag not in ('关系:红', '关系:绿', '关系:蓝');

    if v_target is not null then
      v_tags := array_append(v_tags, '关系:' || v_target);
    end if;

    update public.wiki_entries
    set tags = v_tags,
        updated_at = v_now
    where id = p_wiki_entry_id
      and user_id = p_user_id;
  end if;

  return query select v_entry.title, v_previous, p_direction, v_target, v_now, false;
end
$function$;

revoke all on function public.veyr_record_wiki_relationship_signal(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.veyr_record_wiki_relationship_signal(uuid, uuid, text) to service_role;

comment on function public.veyr_record_wiki_relationship_signal(uuid, uuid, text) is
  'Service-only atomic relationship weighting. Returns only the visible result; hidden counts and score are never returned.';
