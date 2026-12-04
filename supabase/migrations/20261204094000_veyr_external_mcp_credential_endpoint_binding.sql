-- Bind External MCP private credentials to the endpoint they were entered for.
-- If an existing server endpoint changes without a replacement credential in the
-- same upsert, drop the old credential so it cannot be forwarded to a new host.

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
  v_old_endpoint text := null;
  v_endpoint_changed boolean := false;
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
    select endpoint_url
    into v_old_endpoint
    from public.veyr_external_mcp_servers
    where id = v_id and user_id = v_owner;

    if not found then
      raise exception 'External MCP server not found' using errcode = 'P0002';
    end if;

    v_endpoint_changed := v_old_endpoint is distinct from v_endpoint;

    update public.veyr_external_mcp_servers
    set name = v_name,
        slug = v_slug,
        endpoint_url = v_endpoint,
        enabled = coalesce(p_enabled, false),
        updated_at = now()
    where id = v_id and user_id = v_owner
    returning * into v_result;
  end if;

  if p_clear_credential or (v_endpoint_changed and v_header_value is null) then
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
