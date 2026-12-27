-- Additive branch-scoped protected summary snapshots. Raw messages stay intact.
alter table public.veyr_branch_compression_cache
  add column if not exists protected_messages jsonb not null default '{}'::jsonb,
  add column if not exists previous_protected_messages jsonb not null default '{}'::jsonb;

create or replace function public.veyr_set_message_summary_protected(
  p_message_id uuid, p_protected boolean
)
returns table (id uuid, meta jsonb)
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  return query
  update public.messages m
  set meta = coalesce(m.meta, '{}'::jsonb) || jsonb_build_object(
    'summaryProtection',
    case when p_protected then
      case when m.meta #>> '{summaryProtection,active}' = 'true'
           and nullif(m.meta #>> '{summaryProtection,key}', '') is not null
        then m.meta -> 'summaryProtection'
        else jsonb_build_object('key', gen_random_uuid()::text, 'active', true)
      end
    else
      case when nullif(m.meta #>> '{summaryProtection,key}', '') is not null
        then jsonb_build_object('key', m.meta #>> '{summaryProtection,key}', 'active', false)
        else jsonb_build_object('key', gen_random_uuid()::text, 'active', false)
      end
    end
  )
  where m.id = p_message_id and m.user_id = auth.uid()
    and m.role in ('user', 'assistant')
  returning m.id, m.meta;
  if not found then
    raise exception 'message not found or not owned by caller';
  end if;
end
$function$;

revoke all on function public.veyr_set_message_summary_protected(uuid, boolean) from public, anon;
grant execute on function public.veyr_set_message_summary_protected(uuid, boolean) to authenticated, service_role;
