-- Veyr Voss Advice hardening: idempotent answer conversion, provenance-safe
-- session/message references, and source-model metadata for new answers.

create or replace function public.veyr_voss_validate_question_refs()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  resolved_message_session uuid;
begin
  if new.session_id is not null and not exists (
    select 1
    from public.sessions s
    where s.id = new.session_id
      and s.user_id = new.user_id
  ) then
    raise exception 'Voss question session does not belong to owner' using errcode = '23503';
  end if;

  if new.message_id is not null then
    select m.session_id
      into resolved_message_session
    from public.messages m
    join public.sessions s on s.id = m.session_id
    where m.id = new.message_id
      and s.user_id = new.user_id;

    if not found then
      raise exception 'Voss question message does not belong to owner' using errcode = '23503';
    end if;

    if new.session_id is null then
      new.session_id := resolved_message_session;
    elsif new.session_id <> resolved_message_session then
      raise exception 'Voss question message is outside the referenced session' using errcode = '23503';
    end if;
  end if;

  return new;
end
$function$;

drop trigger if exists trg_veyr_voss_question_refs on public.veyr_voss_questions;
create trigger trg_veyr_voss_question_refs
  before insert or update of user_id, session_id, message_id
  on public.veyr_voss_questions
  for each row execute function public.veyr_voss_validate_question_refs();

drop function if exists public.veyr_voss_answer_question(uuid, text, text);

create or replace function public.veyr_voss_answer_question(
  p_question_id uuid,
  p_answer text,
  p_title text default '',
  p_source_model text default 'Sonnet 4.5'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  question_row public.veyr_voss_questions%rowtype;
  advice_id uuid;
  source_model_value text := coalesce(nullif(btrim(p_source_model), ''), 'Voss');
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_answer, ''))) = 0 then
    raise exception 'Answer is required' using errcode = '22023';
  end if;

  select * into question_row
  from public.veyr_voss_questions
  where id = p_question_id and user_id = owner_id
  for update;

  if not found then
    raise exception 'Question not found' using errcode = 'P0002';
  end if;

  -- Network retries / double taps return the already-created Advice instead of
  -- inserting a duplicate row. Deliberate revisions belong in Advice editing.
  if question_row.linked_advice_id is not null then
    return question_row.linked_advice_id;
  end if;

  if question_row.status = 'dismissed' then
    raise exception 'Dismissed question must be reopened before answering' using errcode = '22023';
  end if;

  insert into public.veyr_voss_advice(user_id, title, content, source_label, source_model)
  values (owner_id, btrim(coalesce(p_title, '')), btrim(p_answer), 'Voss', source_model_value)
  returning id into advice_id;

  update public.veyr_voss_questions
  set status = 'answered',
      answer = btrim(p_answer),
      answered_at = now(),
      linked_advice_id = advice_id
  where id = p_question_id and user_id = owner_id;

  return advice_id;
end
$function$;

revoke all on function public.veyr_voss_answer_question(uuid, text, text, text) from public, anon;
grant execute on function public.veyr_voss_answer_question(uuid, text, text, text) to authenticated, service_role;

comment on function public.veyr_voss_answer_question(uuid, text, text, text) is
  'Idempotently converts one owned Voss question into one Advice row and preserves the source-model label supplied for this answer.';
