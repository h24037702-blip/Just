-- Always-available text retrieval fallback.
-- This does not require an embedding provider and is safe when semantic indexing is absent.

create index if not exists idx_memory_entries_veyr_fts
  on public.memory_entries using gin (to_tsvector('simple', content))
  where is_deleted = false;

create or replace function public.veyr_memory_search_text(
  p_query text,
  p_limit integer default 20
)
returns table (
  memory_id uuid,
  content text,
  source text,
  status text,
  created_at timestamptz,
  rank real
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  q tsquery;
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if btrim(coalesce(p_query, '')) = '' then
    return;
  end if;

  q := websearch_to_tsquery('simple', btrim(p_query));

  return query
  select
    m.id,
    m.content,
    m.source,
    m.status,
    m.created_at,
    ts_rank_cd(to_tsvector('simple', m.content), q)::real
  from public.memory_entries m
  where m.user_id = owner_id
    and not m.is_deleted
    and m.status = 'confirmed'
    and to_tsvector('simple', m.content) @@ q
  order by ts_rank_cd(to_tsvector('simple', m.content), q) desc, m.updated_at desc
  limit lim;
end
$function$;

revoke all on function public.veyr_memory_search_text(text, integer) from public, anon;
grant execute on function public.veyr_memory_search_text(text, integer) to authenticated, service_role;

create or replace function public.veyr_library_search_text(
  p_query text,
  p_file_id uuid default null,
  p_limit integer default 20
)
returns table (
  chunk_id uuid,
  file_id uuid,
  chunk_index integer,
  content text,
  heading text,
  chapter text,
  page_start integer,
  page_end integer,
  source_locator jsonb,
  rank real
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  q tsquery;
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if btrim(coalesce(p_query, '')) = '' then
    return;
  end if;

  q := websearch_to_tsquery('simple', btrim(p_query));

  return query
  select
    c.id,
    c.file_id,
    c.chunk_index,
    c.content,
    c.heading,
    c.chapter,
    c.page_start,
    c.page_end,
    c.source_locator,
    ts_rank_cd(c.search_tsv, q)::real
  from public.veyr_library_chunks c
  where c.user_id = owner_id
    and (p_file_id is null or c.file_id = p_file_id)
    and c.search_tsv @@ q
  order by ts_rank_cd(c.search_tsv, q) desc, c.chunk_index asc
  limit lim;
end
$function$;

revoke all on function public.veyr_library_search_text(text, uuid, integer) from public, anon;
grant execute on function public.veyr_library_search_text(text, uuid, integer) to authenticated, service_role;

comment on function public.veyr_memory_search_text(text, integer) is
  'Exact/full-text fallback for confirmed memory when semantic retrieval is unavailable.';
comment on function public.veyr_library_search_text(text, uuid, integer) is
  'Full-text retrieval over parsed library chunks; works without embeddings.';
