-- Manual per-message context exclusion without mutating the branch tree.

create or replace function public.veyr_set_message_context_excluded(
  p_message_id uuid,
  p_excluded boolean
)
returns table (
  id uuid,
  meta jsonb
)
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  return query
  update public.messages m
  set meta = case
    when p_excluded then coalesce(m.meta, '{}'::jsonb) || jsonb_build_object('contextExcluded', true)
    else coalesce(m.meta, '{}'::jsonb) - 'contextExcluded' - 'context_excluded'
  end
  where m.id = p_message_id
    and m.user_id = auth.uid()
  returning m.id, m.meta;

  if not found then
    raise exception 'message not found or not owned by caller';
  end if;
end
$function$;

revoke all on function public.veyr_set_message_context_excluded(uuid, boolean) from public, anon;
grant execute on function public.veyr_set_message_context_excluded(uuid, boolean) to authenticated, service_role;
