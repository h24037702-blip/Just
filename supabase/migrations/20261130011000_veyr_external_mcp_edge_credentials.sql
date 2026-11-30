-- Edge-only credential reader for External MCP.
-- Keep private.veyr_external_mcp_credentials outside the Data API exposed schemas.
-- The Edge Function calls this public SECURITY DEFINER routine with the Supabase
-- server secret; browser roles have no execute privilege.

create or replace function public.veyr_external_mcp_credentials_for_edge(
  p_user_id uuid,
  p_server_ids uuid[]
)
returns table (
  server_id uuid,
  header_name text,
  header_value text
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_user_id is null then
    raise exception 'p_user_id is required' using errcode = '22023';
  end if;

  if p_server_ids is null or coalesce(array_length(p_server_ids, 1), 0) = 0 then
    return;
  end if;

  return query
  select
    credential.server_id,
    credential.header_name,
    credential.header_value
  from private.veyr_external_mcp_credentials as credential
  where credential.user_id = p_user_id
    and credential.server_id = any(p_server_ids);
end
$function$;

revoke all on function public.veyr_external_mcp_credentials_for_edge(uuid, uuid[])
from public, anon, authenticated;

grant execute on function public.veyr_external_mcp_credentials_for_edge(uuid, uuid[])
to service_role;
