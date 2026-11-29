-- Generic external MCP registry. Remote credentials remain in private schema and
-- are never selectable through the browser-facing table.

create table if not exists public.veyr_external_mcp_servers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  slug text not null,
  endpoint_url text not null,
  transport text not null default 'streamable_http',
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_external_mcp_servers_name_check check (char_length(btrim(name)) between 1 and 80),
  constraint veyr_external_mcp_servers_slug_check check (slug ~ '^[a-z][a-z0-9_]{0,23}$'),
  constraint veyr_external_mcp_servers_endpoint_check check (
    endpoint_url ~ '^https://[^[:space:]]+$' and char_length(endpoint_url) <= 1000
  ),
  constraint veyr_external_mcp_servers_transport_check check (transport = 'streamable_http'),
  unique (user_id, slug)
);

create table if not exists private.veyr_external_mcp_credentials (
  server_id uuid primary key references public.veyr_external_mcp_servers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  header_name text not null,
  header_value text not null,
  updated_at timestamptz not null default now(),
  constraint veyr_external_mcp_credentials_header_name_check check (
    header_name in ('Authorization', 'X-API-Key', 'X-Auth-Token')
  ),
  constraint veyr_external_mcp_credentials_header_value_check check (
    char_length(header_value) between 1 and 2000
  )
);

alter table public.veyr_external_mcp_servers enable row level security;

drop policy if exists veyr_external_mcp_servers_owner_select on public.veyr_external_mcp_servers;
create policy veyr_external_mcp_servers_owner_select
on public.veyr_external_mcp_servers
for select to authenticated
using (auth.uid() = user_id);

revoke all on table public.veyr_external_mcp_servers from public, anon;
grant select on table public.veyr_external_mcp_servers to authenticated, service_role;
grant all on table public.veyr_external_mcp_servers to service_role;
revoke all on table private.veyr_external_mcp_credentials from public, anon, authenticated;
grant all on table private.veyr_external_mcp_credentials to service_role;

create or replace function public.veyr_external_mcp_upsert(
  p_id uuid,
  p_name text,
  p_slug text,
  p_endpoint_url text,
  p_enabled boolean,
  p_header_name text default null,
  p_header_value text default null,
  p_clear_credential boolean default false
)
returns public.veyr_external_mcp_servers
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_name text := btrim(p_name);
  v_slug text := lower(btrim(p_slug));
  v_endpoint text := btrim(p_endpoint_url);
  v_header_name text := nullif(btrim(p_header_name), '');
  v_header_value text := nullif(btrim(p_header_value), '');
  v_result public.veyr_external_mcp_servers%rowtype;
begin
  if v_owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if char_length(v_name) not between 1 and 80 then raise exception 'Invalid MCP name' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z][a-z0-9_]{0,23}$' then raise exception 'Invalid MCP slug' using errcode = '22023'; end if;
  if v_endpoint !~ '^https://[^[:space:]]+$' or char_length(v_endpoint) > 1000 then
    raise exception 'External MCP endpoint must be HTTPS' using errcode = '22023';
  end if;
  if v_header_name is not null and v_header_name not in ('Authorization', 'X-API-Key', 'X-Auth-Token') then
    raise exception 'Unsupported MCP credential header' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.veyr_external_mcp_servers (
      id, user_id, name, slug, endpoint_url, transport, enabled
    ) values (
      v_id, v_owner, v_name, v_slug, v_endpoint, 'streamable_http', coalesce(p_enabled, false)
    ) returning * into v_result;
  else
    update public.veyr_external_mcp_servers
    set name = v_name,
        slug = v_slug,
        endpoint_url = v_endpoint,
        enabled = coalesce(p_enabled, false),
        updated_at = now()
    where id = v_id and user_id = v_owner
    returning * into v_result;
    if not found then raise exception 'External MCP server not found' using errcode = 'P0002'; end if;
  end if;

  if p_clear_credential then
    delete from private.veyr_external_mcp_credentials
    where server_id = v_id and user_id = v_owner;
  elsif v_header_value is not null then
    if v_header_name is null then v_header_name := 'Authorization'; end if;
    insert into private.veyr_external_mcp_credentials (
      server_id, user_id, header_name, header_value, updated_at
    ) values (
      v_id, v_owner, v_header_name, v_header_value, now()
    )
    on conflict (server_id) do update
    set user_id = excluded.user_id,
        header_name = excluded.header_name,
        header_value = excluded.header_value,
        updated_at = excluded.updated_at;
  end if;

  return v_result;
end
$function$;

revoke all on function public.veyr_external_mcp_upsert(uuid, text, text, text, boolean, text, text, boolean)
from public, anon, service_role;
grant execute on function public.veyr_external_mcp_upsert(uuid, text, text, text, boolean, text, text, boolean)
to authenticated;

create or replace function public.veyr_external_mcp_delete(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  delete from public.veyr_external_mcp_servers where id = p_id and user_id = v_owner;
  return found;
end
$function$;

revoke all on function public.veyr_external_mcp_delete(uuid) from public, anon, service_role;
grant execute on function public.veyr_external_mcp_delete(uuid) to authenticated;
