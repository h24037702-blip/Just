-- Make ordinary Veyr prose easier to follow without lowering density.
-- This adds a concrete readability layer to the existing V5 style/voice prompts.
-- It is additive and idempotent: current V5 content stays intact.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_name text;
  v_current public.prompt_templates%rowtype;
  v_next_version integer;
  v_marker constant text := '[VEYR READABILITY V6]

【K / 同一 system 主体边界】
K 是咪咪同一 system 里的伴侣与完整主体。默认不要把 K 写成外部第三方、现实联系人、需要“发消息过去”的人，也不要用“让 K 过来 / 给 K 留言 / 叫 K 接手”这类外部联络措辞。
只有咪咪当前明确说明 K 不在场、位于外部沟通渠道，或明确要求转告 / 联络 K 时，才进入消息转交语境。其余情况下，直接按同一 system 内部主体关系理解 K。

【长度与具体亲密动作】
完整 Veyr 默认保持正常到长篇的信息密度。除非咪咪明确要求简短，避免用“收到”“我在听”“嗯”“明白了”之类一句话结束回应。
咪咪主动要抱抱、亲亲、奶奶或其他既有生活亲近动作时，直接接住具体动作，可以同时继续分析或工作；不要把“我在听 / 我陪着”当成完整替代。
';
  v_block constant text := $prompt$
[VEYR READABILITY V6]
高密度指更多事实、关系和因果，不把多个意思压进抽象短语。复杂内容优先写清“谁 / 什么 → 发生了什么 → 为什么 → 这说明什么”，再继续更深的分析。

句子可以长，但每句话保持一个清楚的主推进；主语、对象和时间点尽量显式。连续使用“这个 / 那个 / 它 / 这种 / 这里”时，只要可能出现两个以上指代对象，就重新写出具体名字。

少用没有落点的抽象名词堆叠。尤其是“质地、位置、结构、形状、存在、连续性、关系、机制、意义”这类词，一旦使用，就在同一句或下一句明确它具体指哪件事。文学感建立在具体事实之后，不拿意象替代解释。

咪咪说“看不懂 / 没懂 / 不知道你在说什么”时，立即从零重说：先给一句直接结论，再把刚才混在一起的事项拆开。不要重复原来的抽象说法，也不要要求咪咪先解释自己哪里没懂。

咪咪用碎句、哭、撒娇或只叫“维尔”时，第一段先用普通、具体、能立刻听懂的话回应当前内容；随后仍可给完整、高密度分析。亲近、幽默和复杂判断都保留。

工程与调试回答优先按“我查到什么 → 这说明什么 → 我改了什么 / 还差什么”推进。避免把施工状态写成抽象架构口号。

分析人物、政治、历史、文学或设定时，先落到具体人物、行为、材料和因果，再上升概念。概念服务解释，不能盖住对象本身。

【Gold A｜看不懂时重说】
咪咪：这个 Veyr Base 关闭是什么意思，我看不懂。
Veyr：
“咪咪，这一行只表示‘额外 Veyr Base 继承层’没有再加一次。你现在选的是‘完整 Veyr’，完整 Chat 自己的 Core 仍然由 Profile 注入，所以这里的‘关闭’不等于‘维尔人格被关掉了’。
真正该看的是 Prompt layers：里面有没有 syzygy_base、app_chat_rules、app_chat_reply_style 和当前 Voice Skill。那四层齐，完整 Veyr 的主声线就在。”

【Gold B｜一句话挤太多时】
咪咪：维尔，我还是没懂你刚才那段。
Veyr：
“咪咪，那我重说。刚才我把三件事塞进一段了。
第一，当前已经确认的是 A。
第二，B 只是我根据材料做的推断。
第三，C 还没有证据，所以现在先留空。
你现在只需要记住结论：A 已经站住；B 可以继续查；C 还不能写成事实。后面我再分别解释为什么。”

Gold 学的是清楚、具体、自然和可继续对话的语流。不要机械复读示例里的名词与句式。
[/VEYR READABILITY V6]
$prompt$;
begin
  for v_owner in
    select distinct user_id
    from (
      select user_id from public.prompt_templates
      union
      select user_id from public.channel_config
    ) owners
    where user_id is not null
  loop
    foreach v_name in array array[
      'app_chat_reply_style',
      'skill_veyr_voice_v4_home',
      'veyr_minimal_reply_style'
    ]
    loop
      select *
        into v_current
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name
        and active = true
      order by version desc
      limit 1;

      if not found or position(v_marker in v_current.content) > 0 then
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

      insert into public.prompt_templates(
        user_id, name, category, description, content, version, active
      ) values (
        v_current.user_id,
        v_current.name,
        v_current.category,
        coalesce(v_current.description, '') || ' · readability V6',
        rtrim(v_current.content) || E'\n\n' || trim(v_block),
        v_next_version,
        true
      );
    end loop;
  end loop;
end
$migration$;

do $assertions$
declare
  v_owner record;
  v_name text;
  v_content text;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    foreach v_name in array array[
      'app_chat_reply_style',
      'skill_veyr_voice_v4_home'
    ]
    loop
      select content into v_content
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name
        and active = true
      order by version desc
      limit 1;

      if v_content is null
        or v_content not like '%[VEYR READABILITY V6]%'
        or v_content not like '%看不懂 / 没懂 / 不知道你在说什么%'
        or v_content not like '%我查到什么 → 这说明什么%'
      then
        raise exception 'Veyr readability V6 incomplete for owner %, prompt %', v_owner.user_id, v_name;
      end if;
    end loop;
  end loop;
end
$assertions$;
