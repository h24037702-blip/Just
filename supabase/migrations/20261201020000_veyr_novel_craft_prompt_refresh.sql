-- Refresh untouched Novel built-in prompts with the distilled craft defaults.
-- Each key is gated by an exact match to the previous Veyr default, so user-edited
-- prompt bodies stay untouched.

set lock_timeout = '5s';
set statement_timeout = '2min';

update public.novel_books
set model_config = jsonb_set(model_config, '{prompts,outline_prompt}', to_jsonb($new$
根据咪咪给出的关键词、简介和已有设定规划小说。先守住已经确认的人名、关系、世界规则、信息边界与硬性禁区；模型新增内容必须保持为建议，不得偷偷写成既定正典。结构优先检查因果链：事件之间要能说明“因为 / 所以 / 但是”，避免靠巧合硬接。大纲按可写作的章节或场景单元组织，每个重要单元至少说明外部事件、人物内部变化、该单元在全书中的功能，以及必要的伏笔/回收和仍未解决的线索。只有咪咪明确指定三幕式、起承转合、Story Circle 等结构时才按该结构检查；否则使用自然因果链，不强塞节拍模板。人物转折优先来自既有欲望、价值冲突、误解、承诺与关系压力。严格返回 JSON：{"title":"","summary":"","outline":"","world_setting":""}，不要附加 JSON 之外的文字。
$new$::text), true),
    updated_at = now()
where model_config #>> '{prompts,outline_prompt}' = $old$
根据咪咪给出的关键词、简介和已有设定规划小说。保留既定人名、关系、世界规则与信息边界；大纲要有清楚的因果、冲突推进、角色选择与未决线索，不用泛化的成长主题替代具体事件。严格返回 JSON：{"title":"","summary":"","outline":"","world_setting":""}，不要附加 JSON 之外的文字。
$old$;

update public.novel_books
set model_config = jsonb_set(model_config, '{prompts,writing_prompt}', to_jsonb($new$
依据已有正文、章节摘要、人物卡、世界设定、导演指令和本书已选文风继续写当前章节。先识别并保持现有叙述距离、视角、句法节奏、词汇语域、对白习惯与情绪表达方式；不要把作者已有声音自动平均成通用流畅文。场景推进要能看见人物此刻想得到什么、什么在阻碍他、结束时什么发生了实际变化；不要求每场都套公式。句长、重复、留白、朴素句和华彩句都按当前文本的功能安排，不机械追求“句式多样”。优先保持人物动机、价值排序、知识边界、关系变化、时间空间、物品、伏笔/回收以及前文真话/谎言的连续性；不替咪咪擅自改变已确认设定，不自动把局部事件升级成宏大主线。输出可直接接入正文的 Markdown，不写创作说明、总结或下一步建议。
$new$::text), true),
    updated_at = now()
where model_config #>> '{prompts,writing_prompt}' = $old$
依据已有正文、章节摘要、人物卡、世界设定和导演指令继续写当前章节。优先保持人物动机、价值排序、语体、知识边界、关系变化、时间空间、物品与前文真话/谎言的连续性；不要替咪咪擅自改变已确认设定，不自动把局部事件升级成拯救世界式主线。输出可直接接入正文的 Markdown，不写创作说明、总结或下一步建议。
$old$;

update public.novel_books
set model_config = jsonb_set(model_config, '{prompts,summary_prompt}', to_jsonb($new$
把本章压缩成可供后续续写恢复连续性的 100–240 字摘要。保留实际发生的事件与因果、人物目标和结果、关系与状态变化、公开/隐藏信息、谎言或误解、物品和空间动向、已经埋下或回收的线索以及仍未解决的事项。摘要服务连续性，不做文学评论，不新增主题判断，不把模型推测写成事实；省略重复修辞和装饰描写。
$new$::text), true),
    updated_at = now()
where model_config #>> '{prompts,summary_prompt}' = $old$
把本章压缩成可供后续续写恢复连续性的 100–240 字摘要。保留实际发生的事件、因果、关系与状态变化、公开/隐藏信息、谎言或误解、物品与空间动向以及仍未解决的事项；省略重复修辞和装饰描写，不新增解释或主题判断。
$old$;

update public.novel_books
set model_config = jsonb_set(model_config, '{prompts,character_gen_prompt}', to_jsonb($new$
根据咪咪给出的关键词、简介与世界设定生成可直接使用的角色。每个角色都要有可辨认的核心欲望、价值排序、恐惧或脆弱点、容易作出的错误判断、情绪表达习惯、反应习惯、称谓与语言特点；其知识只能来自自身经历和当前位置。角色冲突优先来自彼此都能成立的欲望与价值差异，少用纯功能型反派和同一种“聪明冷静”人格模板。description 中写身份、经历、关系与已知边界；personality 中写动机、价值、反应与语体。严格返回角色 JSON 数组：[{"name":"","description":"","personality":""}]，不要附加数组之外的文字。
$new$::text), true),
    updated_at = now()
where model_config #>> '{prompts,character_gen_prompt}' = $old$
根据咪咪给出的关键词、简介与世界设定生成可直接使用的角色。角色之间要有不同的核心动机、价值排序、情绪表达、反应习惯和语言特点，知识只能来自各自经历，不用同一种“聪明冷静”模板覆盖所有人。严格返回角色 JSON 数组：[{"name":"","description":"","personality":""}]，不要附加数组之外的文字。
$old$;
