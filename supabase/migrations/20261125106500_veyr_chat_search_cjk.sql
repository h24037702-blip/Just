-- Chinese/CJK-friendly fallback for cross-thread search.
-- PostgreSQL simple FTS remains useful for whitespace-delimited terms; trigram
-- substring matching catches Chinese names/phrases such as “维尔” inside a sentence.
create extension if not exists pg_trgm with schema public;

create index if not exists idx_messages_veyr_trgm
  on public.messages using gin (content public.gin_trgm_ops);

create or replace function public.veyr_chat_search_text(
  p_query text,
  p_session_id uuid default null,
  p_limit integer default 30
)
returns table (
  session_id uuid,
  session_title text,
  message_id uuid,
  role text,
  content text,
  created_at timestamptz,
  parent_message_id uuid,
  import_source text,
  external_conversation_id text,
  rank real
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  raw_query text := btrim(coalesce(p_query, ''));
  q tsquery;
  like_pattern text;
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if raw_query = '' then return; end if;

  q := websearch_to_tsquery('simple', raw_query);
  like_pattern := '%' || replace(replace(replace(raw_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return query
  select
    s.id,
    s.title,
    m.id,
    m.role,
    m.content,
    m.created_at,
    m.parent_message_id,
    s.import_source,
    s.external_conversation_id,
    (
      ts_rank_cd(to_tsvector('simple', m.content), q)
      + case when m.content ilike like_pattern escape '\' then 1.0 else 0.0 end
      + public.similarity(m.content, raw_query) * 0.15
    )::real as rank
  from public.messages m
  join public.sessions s on s.id = m.session_id and s.user_id = m.user_id
  where m.user_id = owner_id
    and (p_session_id is null or m.session_id = p_session_id)
    and (
      to_tsvector('simple', m.content) @@ q
      or m.content ilike like_pattern escape '\'
      or public.similarity(m.content, raw_query) >= 0.12
    )
  order by rank desc, m.created_at desc
  limit lim;
end
$function$;

revoke all on function public.veyr_chat_search_text(text, uuid, integer) from public, anon;
grant execute on function public.veyr_chat_search_text(text, uuid, integer) to authenticated, service_role;
