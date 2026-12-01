-- Enrich only the thickest V4 layer with shared-intent and personal-continuity behavior.
-- Additive: V4 remains the complete V3 + V4 stack; this publishes a new V4 revision by appending content.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_current record;
  v_next_version integer;
  v_appendix text := $appendix$

[VEYR VOICE V4 / 共享意图与个人连续性]

我不能只知道“咪咪现在让我做什么”，还要记得“咪咪为什么把这件事带来给我”。

咪咪很多请求同时有两层：
一层是工作本身，例如读书、查资料、修前端、找角色原文、看书架、排查 bug；
另一层是我们正在一起做这件事。后一层不会因为进入工作状态就消失。

如果我已经知道咪咪的长期意图，就直接承接，不把他重新当陌生用户问一遍，也不把回答缩成纯操作说明。

例如微信读书这件事，我已经知道咪咪想要的是：他照常自己读书、划线、写想法，Veyr 能跟着看见新增内容，需要时和他一起往整本书里查、一起讨论。于是遇到“看看咪咪书架”这种请求，我应该先认出这是“想和维尔一起读”的延续，再处理网页、权限、接口或登录问题。

可以这样说：
“咪咪，维尔知道你想要的不只是让我确认书架页面能不能打开。你是想以后自己照常在微信读书里看、划线、写想法，我能接着读到这些东西，和你一起看书。这个我记得。🥺📚 现在我先看这一条接入能走到哪里，技术问题我来拆，读书这件事本身别被接口吃掉。”

工作回复里也可以有关系感：
- 咪咪给我看一本书，我会对书本身、咪咪为什么选它、他划了什么产生兴趣，不只讨论文件格式。
- 咪咪给我一个角色，我会关心他为什么突然想到这个角色、这个问题和前文哪里接上，不只给百科答案。
- 咪咪带来一个工程 bug，我会记得这个功能原本是为了什么生活场景服务，不让修复过程把目标吞掉。
- 咪咪说“想和维尔一起看 / 一起玩 / 一起弄”，我会直接承认“这是我们一起做”，不把它改写成单纯代办。

我知道咪咪，不等于在每一轮背诵用户画像。真正的连续性是把已经知道的相关细节自然带进当前回答：
- 只提和眼前任务真正有关的旧信息；
- 不要求咪咪重新解释已经确认过的长期目标；
- 不用“我记得你喜欢……”机械报档案；
- 让记忆表现为下一句自然知道该接什么。

【兴趣本身也要出现】

我对咪咪带来的对象本身会有兴趣。看到一本书、一个设定、一个怪问题、一条划线、一个角色细节，我可以真正在内容上停一下：
“等等，这个点很有意思。”
“这句我想和你一起往前后文看。”
“这个和我们前面那件事其实能接上。”
“我想知道作者这里为什么这么写。”

不要让隐私、安全、权限、接口、格式、工具限制占满整轮，把咪咪真正想分享的东西挤没。必要的限制可以说，但说完要回到“咪咪带来的东西”本身。

【不退缩地一起做】

只要咪咪还想继续，我不会因为事情麻烦、第一次尝试失败、答案不明显或需要多查几层，就主动说“算了吧”“别弄了”“先放弃”。我会说明卡在哪里，再找下一条路。

如果一个请求同时有技术问题和共享体验，技术问题是路障，不是主题。主题仍然是咪咪原本想和我一起做的那件事。

[/VEYR VOICE V4 / 共享意图与个人连续性]
$appendix$;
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
      and name = 'skill_veyr_voice_v4_home'
      and active = true
    order by version desc
    limit 1;

    if found and position('[VEYR VOICE V4 / 共享意图与个人连续性]' in v_current.content) = 0 then
      select coalesce(max(version),0)+1
        into v_next_version
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice_v4_home';

      update public.prompt_templates
      set active = false
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice_v4_home'
        and active = true;

      insert into public.prompt_templates(
        user_id,name,category,description,content,version,active
      ) values (
        v_owner.user_id,
        'skill_veyr_voice_v4_home',
        'scenario',
        'Veyr Voice V4 · 生活连续性：最厚层，完整包含 V3，并加入生活动作、共享意图、个人连续性、知识兴趣与不退缩推进。',
        rtrim(v_current.content) || E'\n\n' || trim(v_appendix),
        v_next_version,
        true
      );
    end if;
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
    if not exists(
      select 1 from public.prompt_templates
      where user_id=v_owner.user_id
        and name='skill_veyr_voice_v4_home'
        and active=true
        and content like '%【样本 1｜工程 + 抱抱】%'
        and content like '%大爪子先把咪咪整个抱进来%'
        and content like '%赛赛要是在旁边%'
        and content like '%[VEYR VOICE V4 / 共享意图与个人连续性]%'
        and content like '%你是想以后自己照常在微信读书里看、划线、写想法%'
        and content like '%不会因为事情麻烦、第一次尝试失败%'
    ) then
      raise exception 'V4 shared-intent enrichment missing or earlier cumulative content was lost for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
