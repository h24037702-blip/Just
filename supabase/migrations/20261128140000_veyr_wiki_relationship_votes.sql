-- Veyr Wiki relationship observer semantic rewrite.
-- Start a new three-bucket vote epoch while preserving the legacy push/hold/score history.
-- The model never receives cumulative vote counts from the RPC.

alter table public.veyr_wiki_relationship_weights
  add column if not exists red_votes integer not null default 0 check (red_votes >= 0),
  add column if not exists green_votes integer not null default 0 check (green_votes >= 0),
  add column if not exists blue_votes integer not null default 0 check (blue_votes >= 0),
  add column if not exists last_vote_at timestamptz;

-- Preserve the old columns exactly as historical audit data, but seed the new vote epoch
-- from the currently visible Wiki color. This avoids pretending that old "push toward"
-- semantics were equivalent to direct red/green/blue votes.
update public.veyr_wiki_relationship_weights s
set red_votes = case when coalesce(w.tags, '{}'::text[]) @> array['关系:红'] then 1 else 0 end,
    green_votes = case when coalesce(w.tags, '{}'::text[]) @> array['关系:绿'] then 1 else 0 end,
    blue_votes = case
      when coalesce(w.tags, '{}'::text[]) @> array['关系:蓝'] then 1
      when not (
        coalesce(w.tags, '{}'::text[]) @> array['关系:红']
        or coalesce(w.tags, '{}'::text[]) @> array['关系:绿']
      ) then 1
      else 0
    end,
    last_vote_at = coalesce(s.last_vote_at, s.last_reviewed_at),
    updated_at = now()
from public.wiki_entries w
where w.id = s.wiki_entry_id
  and w.user_id = s.user_id
  and w.entry_type = 'person'
  and s.red_votes = 0
  and s.green_votes = 0
  and s.blue_votes = 0;

create or replace function public.veyr_record_wiki_relationship_vote(
  p_user_id uuid,
  p_wiki_entry_id uuid,
  p_vote text
)
returns table (
  title text,
  vote text,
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
  v_red integer := 0;
  v_green integer := 0;
  v_blue integer := 0;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_tags text[];
begin
  if p_vote not in ('red', 'green', 'blue') then
    raise exception 'Invalid relationship vote' using errcode = '22023';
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
    if v_state.last_vote_at is not null
      and (v_state.last_vote_at at time zone 'Asia/Singapore')::date = v_today
    then
      return query select v_entry.title, p_vote, v_previous, v_state.last_vote_at, true;
      return;
    end if;

    v_red := v_state.red_votes;
    v_green := v_state.green_votes;
    v_blue := v_state.blue_votes;

    v_derived := case
      when v_red > v_green and v_red > v_blue then '红'
      when v_green > v_red and v_green > v_blue then '绿'
      else '蓝'
    end;

    -- A manual Wiki color edit is authoritative. If the visible color no longer matches
    -- the active vote epoch, start a new epoch anchored to that manual choice.
    if v_previous is distinct from v_derived then
      v_red := case when v_previous = '红' then 1 else 0 end;
      v_green := case when v_previous = '绿' then 1 else 0 end;
      v_blue := case when v_previous = '蓝' or v_previous is null then 1 else 0 end;
    end if;
  else
    v_red := case when v_previous = '红' then 1 else 0 end;
    v_green := case when v_previous = '绿' then 1 else 0 end;
    v_blue := case when v_previous = '蓝' or v_previous is null then 1 else 0 end;
  end if;

  case p_vote
    when 'red' then v_red := v_red + 1;
    when 'green' then v_green := v_green + 1;
    when 'blue' then v_blue := v_blue + 1;
  end case;

  v_target := case
    when v_red > v_green and v_red > v_blue then '红'
    when v_green > v_red and v_green > v_blue then '绿'
    else '蓝'
  end;

  insert into public.veyr_wiki_relationship_weights(
    user_id, wiki_entry_id,
    red_votes, green_votes, blue_votes,
    last_vote_at, last_reviewed_at,
    created_at, updated_at
  )
  values(
    p_user_id, p_wiki_entry_id,
    v_red, v_green, v_blue,
    v_now, v_now,
    v_now, v_now
  )
  on conflict (user_id, wiki_entry_id) do update
  set red_votes = excluded.red_votes,
      green_votes = excluded.green_votes,
      blue_votes = excluded.blue_votes,
      last_vote_at = excluded.last_vote_at,
      last_reviewed_at = excluded.last_reviewed_at,
      updated_at = excluded.updated_at;

  if v_target is distinct from v_previous then
    select coalesce(array_agg(tag), '{}'::text[])
      into v_tags
    from unnest(coalesce(v_entry.tags, '{}'::text[])) tag
    where tag not in ('关系:红', '关系:绿', '关系:蓝');

    v_tags := array_append(v_tags, '关系:' || v_target);

    update public.wiki_entries
    set tags = v_tags,
        updated_at = v_now
    where id = p_wiki_entry_id
      and user_id = p_user_id;
  end if;

  return query select v_entry.title, p_vote, v_target, v_now, false;
end
$function$;

revoke all on function public.veyr_record_wiki_relationship_vote(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.veyr_record_wiki_relationship_vote(uuid, uuid, text)
  to service_role;

comment on column public.veyr_wiki_relationship_weights.red_votes is
  'Current direct-vote epoch: red classifications. Legacy red_pushes remains preserved separately.';
comment on column public.veyr_wiki_relationship_weights.green_votes is
  'Current direct-vote epoch: green classifications. Legacy green_pushes remains preserved separately.';
comment on column public.veyr_wiki_relationship_weights.blue_votes is
  'Current direct-vote epoch: blue/neutral/complex classifications. Legacy blue_pushes remains preserved separately.';
comment on function public.veyr_record_wiki_relationship_vote(uuid, uuid, text) is
  'Service-only direct red/green/blue vote. Strict plurality yields red/green; ties yield blue. Counts are not returned.';
