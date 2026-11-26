-- Hybrid Library retrieval: full-text + literal substring/trigram + semantic vectors.
-- Vector search is optional; callers can pass NULL and the function degrades to text retrieval.

create extension if not exists pg_trgm with schema public;


create index if not exists idx_veyr_library_chunks_content_trgm
  on public.veyr_library_chunks using gin (content public.gin_trgm_ops);
create index if not exists idx_veyr_library_chunks_heading_trgm
  on public.veyr_library_chunks using gin ((coalesce(heading, '')) public.gin_trgm_ops);

create or replace function public.veyr_library_search_hybrid(
  p_query text,
  p_query_embedding extensions.vector default null,
  p_profile_id uuid default null,
  p_file_id uuid default null,
  p_limit integer default 12,
  p_user_id uuid default null
)
returns table (
  chunk_id uuid,
  file_id uuid,
  file_name text,
  chunk_index integer,
  content text,
  heading text,
  chapter text,
  page_start integer,
  page_end integer,
  source_locator jsonb,
  lexical_rank integer,
  vector_rank integer,
  lexical_score double precision,
  vector_score double precision,
  hybrid_score double precision,
  retrieval_mode text
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid;
  query_text text := btrim(coalesce(p_query, ''));
  q tsquery;
  lim integer := least(greatest(coalesce(p_limit, 12), 1), 50);
  candidate_lim integer;
  resolved_profile_id uuid;
begin
  owner_id := case when auth.role() = 'service_role' then p_user_id else auth.uid() end;
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if query_text = '' then return; end if;

  q := websearch_to_tsquery('simple', query_text);
  candidate_lim := least(lim * 6, 240);
  resolved_profile_id := coalesce(
    p_profile_id,
    (select p.id from public.veyr_embedding_profiles p where p.user_id = owner_id and p.active limit 1)
  );
  if resolved_profile_id is not null and not exists (
    select 1 from public.veyr_embedding_profiles p
    where p.user_id = owner_id and p.id = resolved_profile_id
  ) then
    raise exception 'Embedding profile not found' using errcode = 'P0002';
  end if;

  return query
  with lexical_raw as (
    select
      c.id,
      greatest(
        ts_rank_cd(c.search_tsv, q)::double precision,
        case when strpos(lower(c.content), lower(query_text)) > 0 then 1.0 else 0.0 end,
        case when strpos(lower(coalesce(c.heading, '')), lower(query_text)) > 0 then 1.25 else 0.0 end,
        case when strpos(lower(coalesce(c.chapter, '')), lower(query_text)) > 0 then 1.2 else 0.0 end,
        public.similarity(c.content, query_text)::double precision * 0.45,
        public.similarity(coalesce(c.heading, ''), query_text)::double precision * 0.55
      ) as score
    from public.veyr_library_chunks c
    where c.user_id = owner_id
      and (p_file_id is null or c.file_id = p_file_id)
      and (
        c.search_tsv @@ q
        or c.content ilike '%' || query_text || '%'
        or coalesce(c.heading, '') ilike '%' || query_text || '%'
        or coalesce(c.chapter, '') ilike '%' || query_text || '%'
        or c.content operator(public.%) query_text
        or coalesce(c.heading, '') operator(public.%) query_text
      )
    order by score desc, c.chunk_index asc
    limit candidate_lim
  ),
  lexical as (
    select id, score,
      row_number() over (order by score desc, id)::integer as rank_no
    from lexical_raw
  ),
  vector_raw as (
    select
      c.id,
      greatest(0.0, 1.0 - (e.embedding <=> p_query_embedding))::double precision as score
    from public.veyr_library_chunk_embeddings e
    join public.veyr_library_chunks c
      on c.user_id = e.user_id and c.id = e.chunk_id
    where p_query_embedding is not null
      and resolved_profile_id is not null
      and e.user_id = owner_id
      and e.profile_id = resolved_profile_id
      and e.content_hash = c.content_hash
      and (p_file_id is null or c.file_id = p_file_id)
    order by e.embedding <=> p_query_embedding
    limit candidate_lim
  ),
  vector_ranked as (
    select id, score,
      row_number() over (order by score desc, id)::integer as rank_no
    from vector_raw
  ),
  candidate_ids as (
    select id from lexical
    union
    select id from vector_ranked
  ),
  scored as (
    select
      ids.id,
      l.rank_no as lexical_rank,
      v.rank_no as vector_rank,
      coalesce(l.score, 0.0) as lexical_score,
      coalesce(v.score, 0.0) as vector_score,
      (
        case when l.rank_no is null then 0.0 else 0.45 / (60.0 + l.rank_no) end
        + case when v.rank_no is null then 0.0 else 0.55 / (60.0 + v.rank_no) end
      )::double precision as hybrid_score,
      case
        when l.rank_no is not null and v.rank_no is not null then 'hybrid'
        when v.rank_no is not null then 'vector'
        else 'text'
      end as retrieval_mode
    from candidate_ids ids
    left join lexical l on l.id = ids.id
    left join vector_ranked v on v.id = ids.id
  )
  select
    c.id,
    c.file_id,
    f.file_name,
    c.chunk_index,
    c.content,
    c.heading,
    c.chapter,
    c.page_start,
    c.page_end,
    c.source_locator,
    s.lexical_rank,
    s.vector_rank,
    s.lexical_score,
    s.vector_score,
    s.hybrid_score,
    s.retrieval_mode
  from scored s
  join public.veyr_library_chunks c on c.id = s.id and c.user_id = owner_id
  join public.veyr_library_files f on f.id = c.file_id and f.user_id = owner_id
  order by s.hybrid_score desc, greatest(s.lexical_score, s.vector_score) desc, c.chunk_index asc
  limit lim;
end
$function$;

revoke all on function public.veyr_library_search_hybrid(text, extensions.vector, uuid, uuid, integer, uuid) from public, anon;
grant execute on function public.veyr_library_search_hybrid(text, extensions.vector, uuid, uuid, integer, uuid) to authenticated, service_role;

create or replace function public.veyr_library_chunk_neighbors(
  p_chunk_id uuid,
  p_before integer default 1,
  p_after integer default 1,
  p_user_id uuid default null
)
returns table (
  chunk_id uuid,
  file_id uuid,
  file_name text,
  chunk_index integer,
  content text,
  heading text,
  chapter text,
  page_start integer,
  page_end integer,
  source_locator jsonb,
  is_anchor boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid;
  before_count integer := least(greatest(coalesce(p_before, 1), 0), 8);
  after_count integer := least(greatest(coalesce(p_after, 1), 0), 8);
begin
  owner_id := case when auth.role() = 'service_role' then p_user_id else auth.uid() end;
  if owner_id is null then raise exception 'Sign in required' using errcode = '42501'; end if;

  return query
  with anchor as (
    select c.file_id, c.chunk_index
    from public.veyr_library_chunks c
    where c.user_id = owner_id and c.id = p_chunk_id
  )
  select
    c.id,
    c.file_id,
    f.file_name,
    c.chunk_index,
    c.content,
    c.heading,
    c.chapter,
    c.page_start,
    c.page_end,
    c.source_locator,
    c.id = p_chunk_id
  from anchor a
  join public.veyr_library_chunks c
    on c.user_id = owner_id
   and c.file_id = a.file_id
   and c.chunk_index between greatest(a.chunk_index - before_count, 0) and a.chunk_index + after_count
  join public.veyr_library_files f on f.user_id = owner_id and f.id = c.file_id
  order by c.chunk_index asc;
end
$function$;

revoke all on function public.veyr_library_chunk_neighbors(uuid, integer, integer, uuid) from public, anon;
grant execute on function public.veyr_library_chunk_neighbors(uuid, integer, integer, uuid) to authenticated, service_role;
