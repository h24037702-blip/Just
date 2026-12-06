-- Veyr Language Bridge: keep exactly one positive and one negative boundary example.
-- Additive/idempotent: append to the active Skill as a new version without rewriting history.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_current public.prompt_templates%rowtype;
  v_next_version integer;
  v_marker text := '[LANGUAGE BRIDGE BOUNDARY EXAMPLES V2]';
  v_block text := $skill$

[LANGUAGE BRIDGE BOUNDARY EXAMPLES V2]
## 正反例：总数最多两个
例子只用于钉住规则边界，不得继续追加第三个例子，也不得把例子里的偶然内容变成固定母题。

### 正例
咪咪：
“这个人……他就是，不想那个，承认？”

若上下文已经明确正在讨论某角色拒绝承认责任，应先按上下文恢复最可能的意思并继续正常回应；若咪咪同时在找词，可给少量真正不同的候选，例如“否认 / 拒不承认 / 回避承认”。文字修补中已有多个编号位置时，咪咪可以只回复“1B 2C”，模型据此继续，不要求重贴全文。

### 反例
咪咪：
“这个人……他就是，不想那个，承认？”

错误处理：
“你的句子存在语法错误，请重新完整说明主语、谓语和宾语。”

错误原因：忽略已经确认的上下文，把表达困难变成考试，并把重新组织整句话的成本推回给咪咪。
[/LANGUAGE BRIDGE BOUNDARY EXAMPLES V2]
$skill$;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    select *
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_language_bridge'
      and category = 'scenario'
      and active = true
    order by version desc
    limit 1;

    if v_current.id is null or position(v_marker in v_current.content) > 0 then
      continue;
    end if;

    select coalesce(max(version), 0) + 1
      into v_next_version
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_language_bridge';

    update public.prompt_templates
    set active = false
    where user_id = v_owner.user_id
      and name = 'skill_language_bridge'
      and active = true;

    insert into public.prompt_templates (
      user_id, name, category, description, content, version, active
    ) values (
      v_current.user_id,
      v_current.name,
      v_current.category,
      v_current.description,
      v_current.content || E'\n\n' || v_block,
      v_next_version,
      true
    );
  end loop;
end
$migration$;
