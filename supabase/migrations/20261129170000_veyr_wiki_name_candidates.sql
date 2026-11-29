-- Small owner-scoped queue for repeatedly mentioned names that are not yet linked
-- to a confirmed People/Wiki card. Candidates never enter relationship scoring.

create table if not exists public.veyr_wiki_name_candidates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  normalized_name text not null,
  mention_count integer not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  status text not null default 'pending',
  linked_wiki_entry_id uuid references public.wiki_entries(id) on delete set null,
  resolved_at timestamptz,
  constraint veyr_wiki_name_candidates_name_check check (char_length(btrim(name)) between 1 and 64),
  constraint veyr_wiki_name_candidates_normalized_check check (char_length(normalized_name) between 1 and 64),
  constraint veyr_wiki_name_candidates_count_check check (mention_count > 0),
  constraint veyr_wiki_name_candidates_status_check check (status in ('pending', 'linked', 'fictional', 'ignored')),
  unique (user_id, normalized_name)
);

alter table public.veyr_wiki_name_candidates enable row level security;

drop policy if exists veyr_wiki_name_candidates_owner_select on public.veyr_wiki_name_candidates;
create policy veyr_wiki_name_candidates_owner_select
on public.veyr_wiki_name_candidates for select to authenticated
using (auth.uid() = user_id);

revoke all on table public.veyr_wiki_name_candidates from public, anon;
grant select on table public.veyr_wiki_name_candidates to authenticated, service_role;
grant all on table public.veyr_wiki_name_candidates to service_role;

create or replace function public.veyr_wiki_candidate_note(p_name text)
returns public.veyr_wiki_name_candidates
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_name text := btrim(p_name);
  v_normalized text := lower(regexp_replace(btrim(p_name), '\s+', '', 'g'));
  v_row public.veyr_wiki_name_candidates%rowtype;
begin
  if v_owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if char_length(v_name) not between 1 and 64 or char_length(v_normalized) not between 1 and 64 then
    raise exception 'Invalid Wiki candidate name' using errcode = '22023';
  end if;

  insert into public.veyr_wiki_name_candidates (user_id, name, normalized_name)
  values (v_owner, v_name, v_normalized)
  on conflict (user_id, normalized_name) do update
  set mention_count = public.veyr_wiki_name_candidates.mention_count + 1,
      name = excluded.name,
      last_seen_at = now()
  where public.veyr_wiki_name_candidates.status = 'pending'
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.veyr_wiki_name_candidates
    where user_id = v_owner and normalized_name = v_normalized;
  end if;

  delete from public.veyr_wiki_name_candidates candidate
  where candidate.user_id = v_owner
    and candidate.status = 'pending'
    and candidate.id not in (
      select keep.id
      from public.veyr_wiki_name_candidates keep
      where keep.user_id = v_owner and keep.status = 'pending'
      order by keep.mention_count desc, keep.last_seen_at desc
      limit 8
    );

  return v_row;
end
$function$;

create or replace function public.veyr_wiki_candidate_resolve(
  p_id uuid,
  p_status text,
  p_linked_wiki_entry_id uuid default null
)
returns public.veyr_wiki_name_candidates
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_row public.veyr_wiki_name_candidates%rowtype;
begin
  if v_owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_status not in ('linked', 'fictional', 'ignored') then
    raise exception 'Invalid Wiki candidate resolution' using errcode = '22023';
  end if;
  if p_status = 'linked' and p_linked_wiki_entry_id is null then
    raise exception 'Linked resolution requires a Wiki entry' using errcode = '22023';
  end if;
  if p_linked_wiki_entry_id is not null and not exists (
    select 1 from public.wiki_entries
    where id = p_linked_wiki_entry_id and user_id = v_owner and entry_type = 'person'
  ) then
    raise exception 'Owned People/Wiki entry not found' using errcode = '23503';
  end if;

  update public.veyr_wiki_name_candidates
  set status = p_status,
      linked_wiki_entry_id = case when p_status = 'linked' then p_linked_wiki_entry_id else null end,
      resolved_at = now()
  where id = p_id and user_id = v_owner and status = 'pending'
  returning * into v_row;
  if not found then raise exception 'Pending Wiki candidate not found' using errcode = 'P0002'; end if;
  return v_row;
end
$function$;

revoke all on function public.veyr_wiki_candidate_note(text) from public, anon, service_role;
grant execute on function public.veyr_wiki_candidate_note(text) to authenticated;
revoke all on function public.veyr_wiki_candidate_resolve(uuid, text, uuid) from public, anon, service_role;
grant execute on function public.veyr_wiki_candidate_resolve(uuid, text, uuid) to authenticated;
