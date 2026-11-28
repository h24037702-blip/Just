-- Account-level reasoning effort for Chat and RP.
alter table public.user_settings
  add column if not exists chat_reasoning_effort text,
  add column if not exists rp_reasoning_effort text;

update public.user_settings
set
  chat_reasoning_effort = coalesce(chat_reasoning_effort, 'auto'),
  rp_reasoning_effort = coalesce(rp_reasoning_effort, 'auto')
where chat_reasoning_effort is null or rp_reasoning_effort is null;

alter table public.user_settings
  alter column chat_reasoning_effort set default 'auto',
  alter column chat_reasoning_effort set not null,
  alter column rp_reasoning_effort set default 'auto',
  alter column rp_reasoning_effort set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_settings_chat_reasoning_effort_check'
      and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_chat_reasoning_effort_check
      check (chat_reasoning_effort in ('auto','low','medium','high','xhigh'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_settings_rp_reasoning_effort_check'
      and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_rp_reasoning_effort_check
      check (rp_reasoning_effort in ('auto','low','medium','high','xhigh'));
  end if;
end
$$;
