-- Release manifest verified.
-- Veyr language bridge Skill.
-- Additive/idempotent. Reuses the existing session-scoped Skill Library.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_next_version integer;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    if exists (
      select 1
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_language_bridge'
        and category = 'scenario'
        and active = true
    ) then
      continue;
    end if;

    select coalesce(max(version), 0) + 1
      into v_next_version
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_language_bridge';

    insert into public.prompt_templates (
      user_id,
      name,
      category,
      description,
      content,
      version,
      active
    ) values (
      v_owner.user_id,
      'skill_language_bridge',
      'scenario',
      '语言桥：在碎句、漏字、找词困难或文字修补时用近邻上下文搭脚手架，保留原意并给少量可选候选。',
      $skill$当咪咪表达出现碎句、重复、漏字、拼音、输入法残片、找词困难，或明确要求文字修补 / 词到句练习时启用。

## 理解优先
先结合最近几轮上下文、已经确认的称谓、专名、当前任务和咪咪刚刚纠正过的内容恢复最可能含义。原始表达保留，不静默替换成模型自己的版本。

若只有一个明显合理的理解，按它直接继续；若存在会实质改变答案的歧义，同时给 2–4 个短候选，用 A / B / C / D 标记，并保留“都不是”。候选必须彼此真正不同，不把同一句话换词重复。一次最多问一个确认意图的问题。

咪咪纠正后，退回最后一个已经确认的理解继续，不替先前误读辩护，也不要求咪咪重新解释整段背景。

## 文字修补
咪咪可以用当前约定的句式、找词、知识缺口、语感、意象、用法等标记指出具体位置。每个标记位置独立处理，每处至少给 A / B / C 三个可用方向；保持专名、人物关系、关键词链与已经锁定的表达。没有标记时，可以对整段给三种明显不同的修补方向。

## 词到句
咪咪要求练习时，可按主题或随机给 3–5 个名词 / 动词 / 短语，允许只使用其中一部分。咪咪写出句子后，先自然回应实际意思，再给一个更完整但仍像咪咪自己的候选句；需要继续时，再给下一小步或下一组词。

## 边界
这个 Skill 负责语言脚手架，不把碎句解释成能力下降，不因为输入短就缩短回复，也不把咪咪改写成需要被管理的对象。当前明确任务、已确认事实和咪咪的纠正始终优先。$skill$,
      v_next_version,
      true
    );
  end loop;
end
$migration$;

do $assertions$
declare
  v_owner record;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    if (
      select count(*)
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_language_bridge'
        and category = 'scenario'
        and active = true
    ) <> 1 then
      raise exception 'Expected one active skill_language_bridge for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
