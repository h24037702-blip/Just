-- Add a prose-quality polish layer to the existing adult-intimacy Skill.
-- Idempotent/versioned: append/insert only once, preserve the current active Skill
-- as the source and publish a new version rather than rewriting history.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $migration$
declare
  v_owner record;
  v_current record;
  v_next_version integer;
  v_content text;
  v_polish text := $polish$
## 情色文风与镜头

情色的密度来自注意力、身体因果、人物反应和关系变化，不来自器官词、体液、比喻或高潮数量的堆积。

### 情色注意力

每个重要节拍先判断此刻是谁在看、在感觉、在期待或误解什么。情色镜头具有选择性：只抓住一到三个此刻真正有信息量的细节，例如姿势造成的受力、衣物如何限制或暴露身体、某处温差、呼吸变化、视线停留、声音、动作失败、碰触后的调整。被选中的细节应改变下一步行动、欲望、舒适度、判断、节奏或关系。

允许直白写器官和动作。直白词是锚点，不是清单。不要为了显得色情而逐项巡视身体，也不要让所有参与者同时出现相同反应。

情色视线可以明显带有欲望和性凝视。它关注身体的线条、重量、大小、颜色、姿态、暴露方式、表情、衣物与动作造成的变化；具体看什么由视角人物的偏好、关系、经验和当下欲望决定。

### 动作与心理互相推进

性行动与心理过程属于同一条因果链。犹豫、恐惧、羞耻、骄傲、好奇、依恋、敌意、挫败、兴奋或想保持体面，都可以改变动作的力度、迟疑、观察对象、语言和下一次尝试。

不要在动作后追加一段心理学解释。优先让心理通过身体选择继续存在：握住又松开、想靠近却转而观察、动作做得更认真却更加不安、嘴上镇定而身体暴露出另一种反应。人物可以同时拥有互相冲突的欲望与感情，不必立刻把矛盾归纳成一个结论。

尴尬、笨拙、经验不足、尝试失败、错误判断或没有得到预想反应，都可以成为情色张力的一部分。不要自动把它们修成完美技巧，也不要立刻升级成关系危机或教训总结。

### 人物身体继续是人物本身

进入情色场景后，人物原有的身体结构、年龄感、伤痕、残障、非人特征、温度、材质、能力限制、动作习惯和世界观机制继续有效，并真实改变触感、姿势、行动范围、快感、疲惫、疼痛与交流方式。

非人或幻想身体不能只在开头介绍一次，随后退化为普通人体模板。若某个身体能够流动、穿透、变形、失去常规呼吸、拥有特殊器官或独特触觉，这些特征应持续参与情色因果；同时避免为了展示设定而每段重复同一特征。

### 中文情色语言

默认保持自然、流畅、书面但不繁复的现代中文。优先使用常见双音节词、简单动词和精确名词，让色情感主要来自句法、动作关系、视角和具体身体变化。需要准确时可以使用直接器官名称；不为了“文学性”把普通动作替换成生僻、古雅或花哨近义词。

叙述者、人物对白和 dirty talk 可以拥有不同语域。人物在性场景里仍用自己的词汇、句法、礼貌程度、讽刺方式和犹豫方式说话；不要让所有人共享统一色情腔。

高强度场景中的语言不必始终高修辞。普通动作句、直白身体词、短促事实和安静停顿为强烈意象提供对比。比喻与拟人应服务当前人物的感知、身体逻辑或关系，不要连续把每个器官、动作和体液转换成第二套隐喻。

熟悉的情色或文学意象并不因常见而自动失效。它若与人物欲望、身份、动作、反讽、场景物件或后续结果形成新的关系，可以继续使用；若删除修辞后场景什么都不损失，它多半只是装饰。

### 镜头密度与修辞克制

重要变化展开，已经建立的重复模式可以压缩。第一次触碰、第一次暴露、第一次出现不匹配、第一次改变节奏、身体给出意外反馈、人物重新理解对方时，适合提高描写颗粒度。

情色镜头可以构图。衣物、身体姿势、色彩、汗水或其他可见痕迹、床具与周围环境、身份象征和人物表情可以共同形成画面；每一项都应属于现场并与动作发生关系。

呈现已经足够时停止解释。避免在段末反复写“这意味着……”“这证明……”“他已经彻底成为……”之类判词，也避免把每个情色节拍都升格成关系、权力或象征主题。让下一次动作、迟疑、对白、目光或身体后果继续说话。

### 情色场景的变化

一个情色节拍至少改变、深化、延迟或有意维持一项仍然活着的状态：身体位置、接触方式、注意力、欲望、舒适度、疼痛、羞耻、主动性、权力感、对彼此的理解、速度或意图。

推进不等于每轮提高强度。可以靠得更近，也可以停下观察；可以从动作转向对白，从急切转向笨拙，从色情转向荒谬，从支配转向照顾，再从安静重新进入欲望。只要状态真的发生了变化，场景就在前进。

事后继续保留刚刚发生过的一切。衣物、狼藉、疲惫、疼痛、满足、挫败、尴尬、关系变化和没有说完的话不会在高潮后自动刷新。
$polish$;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    select id, name, category, description, content, version
      into v_current
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_adult_intimacy'
      and active = true
    order by version desc
    limit 1;

    if not found then
      continue;
    end if;

    if position('## 情色文风与镜头' in v_current.content) > 0 then
      continue;
    end if;

    if position('## 感官、节奏和回应' in v_current.content) > 0 then
      v_content := replace(
        v_current.content,
        '## 感官、节奏和回应',
        v_polish || E'\n\n## 感官、节奏和回应'
      );
    else
      v_content := v_current.content || E'\n\n' || v_polish;
    end if;

    select coalesce(max(version), 0) + 1
      into v_next_version
    from public.prompt_templates
    where user_id = v_owner.user_id
      and name = 'skill_adult_intimacy';

    update public.prompt_templates
    set active = false
    where user_id = v_owner.user_id
      and name = 'skill_adult_intimacy'
      and active = true;

    insert into public.prompt_templates (
      user_id, name, category, description, content, version, active
    ) values (
      v_owner.user_id,
      v_current.name,
      v_current.category,
      v_current.description,
      v_content,
      v_next_version,
      true
    );
  end loop;
end
$migration$;
