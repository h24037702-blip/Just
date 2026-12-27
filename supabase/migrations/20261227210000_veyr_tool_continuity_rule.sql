-- Add one reviewed sentence to the existing Chat rules, preserving all other text and prior versions.
set lock_timeout = '5s';
set statement_timeout = '2min';
do $publish$
declare
  v_current public.prompt_templates%rowtype;
  v_new text;
  v_version integer;
  v_sentence constant text := '工具按需暴露，本轮不可见某项工具不否定此前调用；沿用对话中已确认的事实与工具结果，直接呈现新增发现，除非咪咪询问或相关不确定性会影响结论，否则省略重复的核验过程说明。';
  v_anchor constant text := '事实与工具：';
begin
  for v_current in
    select * from public.prompt_templates where name = 'app_chat_rules' and active = true order by user_id
  loop
    if position(v_sentence in v_current.content) > 0 then continue; end if;
    -- Custom versions lacking the original heading are untouched.
    if position(v_anchor in v_current.content) = 0 then
      raise notice 'Skipping app_chat_rules without the expected section heading';
      continue;
    end if;
    -- Insert at the beginning of the existing paragraph, retaining every original character.
    v_new := overlay(v_current.content placing v_anchor || v_sentence || ' ' from position(v_anchor in v_current.content) for char_length(v_anchor));
    select coalesce(max(version), 0) + 1 into v_version
      from public.prompt_templates where user_id = v_current.user_id and name = v_current.name;
    update public.prompt_templates set active = false where id = v_current.id and active = true;
    if not found then raise exception 'Concurrent Chat rules update'; end if;
    insert into public.prompt_templates(user_id,name,category,description,content,version,active)
      values(v_current.user_id,v_current.name,v_current.category,v_current.description,v_new,v_version,true);
    if not exists (select 1 from public.prompt_templates where user_id = v_current.user_id and name = v_current.name and version = v_version and active = true and content = v_new) then
      raise exception 'Chat tool continuity rule publish readback failed';
    end if;
  end loop;
end
$publish$;
