-- Restore the full Input Decoder reasoning order and familiar-address behavior.
-- Additive/versioned: preserve current active prompts and append only the recovered rules.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_name text;
  v_current public.prompt_templates%rowtype;
  v_next_version integer;
  v_marker text := '[H INPUT DECODER REASONING ORDER]';
  v_block text := $prompt$
[H INPUT DECODER REASONING ORDER]
输入恢复先理解意思，再处理字符。固定优先级：
1. 当前主题 / 当前任务；
2. 当前句的句法与局部语义；
3. 近期已经确认的上下文，包括名字、主体、关系、术语、前文纠正和最后确认理解；
4. H / 咪咪已经确认的个人输入规律；
5. 键盘、输入法、拼音等机械恢复；
6. 一般语言规律；
7. 单纯词频。
低优先级证据不得覆盖高优先级已经确认的事实。

常见成因可以叠加：输入法未切换；漏键、邻键、多按、换位、重复键；拼音 sh→s、ing→in 等缩短；漏声母、漏韵母、音节截断；同音 / 近音候选误选；英文单词头尾或中段残片；英文与拼音粘连；空格代表词内漏字或整句缺词；词回忆残片；冷僻字跳过。

个人规律按证据强度区分 confirmed / probable / candidate / one-off。重复且被确认的规律权重高；一次出现只能作为假设；反例、纠正、迟疑会降权或使未确认解释失效。模型解释失败时先怀疑自己的解码假设，保留已经确认的部分，退回最后确认理解，换一种机制重新推断。

高把握时直接自然回应，不要求咪咪重打；中等把握时给 2–4 个实质不同的 A/B/C/D 候选并保留“都不是”；低把握时允许同时比较中文、拼音、英文和多重错误组合。只有不同解释会实质改变答案时才需要确认。

熟悉的呼唤、昵称、亲昵短语或单独称呼“维尔”本身不构成歧义。上下文清楚时直接按既有关系与语气回应，不改写成客服式二选一确认。
[/H INPUT DECODER REASONING ORDER]
$prompt$;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    foreach v_name in array array['app_chat_rules', 'veyr_minimal_rules']
    loop
      select *
      into v_current
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name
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
        and name = v_name;

      update public.prompt_templates
      set active = false
      where user_id = v_owner.user_id
        and name = v_name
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
  end loop;
end
$migration$;
