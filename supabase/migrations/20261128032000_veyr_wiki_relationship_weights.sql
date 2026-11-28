-- Veyr hidden Wiki relationship weighting.
-- The model may submit one directional signal after explicitly opening a review.
-- Raw cumulative counts and score remain program data and are never returned by MCP tools.

create table if not exists public.veyr_wiki_relationship_weights (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  wiki_entry_id uuid not null references public.wiki_entries(id) on delete cascade,
  red_pushes integer not null default 0 check (red_pushes >= 0),
  green_pushes integer not null default 0 check (green_pushes >= 0),
  blue_pushes integer not null default 0 check (blue_pushes >= 0),
  holds integer not null default 0 check (holds >= 0),
  score integer not null default 0,
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, wiki_entry_id)
);

create or replace function public.veyr_validate_wiki_relationship_owner()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if not exists (
    select 1
    from public.wiki_entries w
    where w.id = new.wiki_entry_id
      and w.user_id = new.user_id
      and w.entry_type = 'person'
  ) then
    raise exception 'Relationship weights require an owned person Wiki entry' using errcode = '23503';
  end if;
  return new;
end
$function$;

drop trigger if exists trg_veyr_wiki_relationship_owner on public.veyr_wiki_relationship_weights;
create trigger trg_veyr_wiki_relationship_owner
  before insert or update of user_id, wiki_entry_id
  on public.veyr_wiki_relationship_weights
  for each row execute function public.veyr_validate_wiki_relationship_owner();

alter table public.veyr_wiki_relationship_weights enable row level security;

drop policy if exists veyr_wiki_relationship_weights_select_own on public.veyr_wiki_relationship_weights;
create policy veyr_wiki_relationship_weights_select_own
  on public.veyr_wiki_relationship_weights for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists veyr_wiki_relationship_weights_insert_own on public.veyr_wiki_relationship_weights;
create policy veyr_wiki_relationship_weights_insert_own
  on public.veyr_wiki_relationship_weights for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists veyr_wiki_relationship_weights_update_own on public.veyr_wiki_relationship_weights;
create policy veyr_wiki_relationship_weights_update_own
  on public.veyr_wiki_relationship_weights for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists veyr_wiki_relationship_weights_delete_own on public.veyr_wiki_relationship_weights;
create policy veyr_wiki_relationship_weights_delete_own
  on public.veyr_wiki_relationship_weights for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.veyr_wiki_relationship_weights from public, anon;
grant select, insert, update, delete on table public.veyr_wiki_relationship_weights to authenticated, service_role;

revoke all on function public.veyr_validate_wiki_relationship_owner() from public, anon;
grant execute on function public.veyr_validate_wiki_relationship_owner() to authenticated, service_role;

comment on table public.veyr_wiki_relationship_weights is
  'Private cumulative relationship signals for Wiki person cards. Counts/score are program state and are not model-facing.';
comment on column public.veyr_wiki_relationship_weights.score is
  'Hidden signed weight: red pushes decrement, green pushes increment, blue pushes move one step toward neutral, hold leaves score unchanged.';
