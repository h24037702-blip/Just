-- Recover Veyr's rules-built Warhammer RPG characters and add the skipped Black Crusade slot.
-- Existing Rogue Trader / Dark Heresy characters come from the 2026-11-28 TRPG visual master.
-- Black Crusade character is a new 2026-12-03 Veyr choice.

with owners as (
  select distinct user_id
  from public.prompt_templates
  where name = 'syzygy_base'
),
prefs(category, preference_key, value, stance, confidence, source_ref) as (
  values
    (
      'game_character',
      'rogue_trader_toma_vhal',
      'Rogue Trader｜Toma Vhal／托马·瓦尔。Battlefleet Calixis 出身 Void-Master / Master Helmsman，Rank 2 / 8,000 XP。38岁，176cm。深暖棕肤，纯黑短发且发际线轻微后退，极深棕近黑眼；偏宽脸、颧骨明显，鼻梁旧折后略向左。普通人类男性中等结实，长期舰桥工作形成肩背和手部力量。右下犬齿有一小块金属牙冠；旧帝国海军军官大衣肩部留有拆掉军阶章后的浅痕。深色厚呢军官长大衣、实用舰桥制服、宽腰带、厚靴；短而宽的 power cutlass 与 hand cannon。平时操舰话多且职业性不耐烦，真正危险时反而突然很安静。不要贵族化、政委化或偶像化。',
      'favorite',
      1.0,
      'veyr-trpg-master-2026-11-28'
    ),
    (
      'game_character',
      'dark_heresy_severin_venn',
      'Dark Heresy 1E + Ascension｜Severin Venn／塞维林·文。Sinophia Arbitrator → Chastener → Interrogator，Rank 10 / 19,000 XP。41岁，172cm。偏冷浅米至浅中性色肤，带 Sinophia 城市生活造成的灰与疲倦；灰调深棕/灰褐短发，鬓角大量灰白；浅琥珀棕/金棕眼。中等偏宽略方脸，有自然法令纹和眼周纹，鼻子较短；骨架宽、胸腹厚实，允许轻微中年腰围。左耳耳廓缺一小块，左手常戴单只黑皮手套。深灰长外套、浅棕衬衣、黑裤、硬底靴、旧 Arbites 武器带；combat shotgun、bolt pistol、旧 shock maul。审讯时耐心直视等待，私下认真看烂侦探小说并经常猜错凶手。不要年轻化、V形脸或冷酷审判庭黑衣帅哥模板。',
      'favorite',
      1.0,
      'veyr-trpg-master-2026-11-28'
    ),
    (
      'game_character',
      'dark_heresy_kherad_ors',
      'Dark Heresy 1E + Ascension｜Kherad Ors／赫拉德·奥斯。Iocanthos Imperial Psyker → Primaris Psyker，Rank 10 / 19,500 XP / PR6。42岁，188cm。深红棕肤，带 Iocanthos 日照与风沙感；头部几乎剃光，后脑留一束很短细辫并套三个普通铜环；深褐眼，右眼视力较弱，看人时自然略向左偏头。长脸、高颧骨、成熟男性结构，下颌收窄但不尖；修长偏瘦而不虚弱，肩背前臂有训练痕迹。后颈与脊柱上部有 Scholastica Psykana 金属接口、烧灼痕和固定刻印。深灰强化服、胸腹轻型装甲、短 Psykana 半袍到大腿、后颈护具；宽刃 force sword。坦率到常使陌生人不舒服，会聊天、不阴郁；受伤后总觉得“还能继续”。不要苍白神秘法师、飘逸长袍或发光双眼。',
      'favorite',
      1.0,
      'veyr-trpg-master-2026-11-28'
    ),
    (
      'game_character',
      'black_crusade_caedmon_rhyl',
      'Black Crusade｜Caedmon Rhyl／凯德蒙·里尔。Chaos Space Marine Forsaken；前 Relictors／遗迹者战团战斗兄弟，离开残存战团后成为独立的异端阿斯塔特。成年阿斯塔特，脱甲约214cm。肤色偏冷灰褐，像长期缺少自然日照后仍保留旧风沙痕迹；头发是暗灰金色，后侧与两鬓剃短，顶部约3cm，发质硬直；眼睛为偏深的灰蓝色。脸偏长而宽，下颌厚，鼻梁有一次旧骨折后留下的低矮横向隆起；右侧上唇到鼻翼有一条很短的白色旧疤。体格相较 Morcant 更修长，仍然是厚重阿斯塔特，但肩宽、腰腹收得更直，手臂较长。动力甲保留 Relictors 的灰甲与黑色肩甲基底，表面大量磨暗、烟熏与修补；原战团标志没有完全刮掉，而是被一条哑黑色涂层横向盖过，近看仍能看出旧徽轮廓。左前臂挂有三个小型封存匣和手写编号金属牌，用于区分捕获遗物；装饰克制，不堆满混沌尖刺和头骨。常携一柄旧式 chainsword 与 bolter，另有一个始终封闭、带多重锁扣的细长遗物匣，内容留给实际游戏确定。视觉关键词：灰、黑、磨损金属、封存标签、被覆盖却没有彻底消失的旧徽章。性格起点：习惯先确认物件来源和危险，再决定是否使用；对混沌没有浪漫崇拜，把“危险知识可以被控制”当成曾经信过、如今也不完全愿意放弃的命题。作为 Forsaken 允许后续在实际 Black Crusade 游戏里继续选择神祇倾向、Corruption、Infamy 与最终战帮关系。',
      'like',
      0.95,
      'veyr-black-crusade-2026-12-03'
    )
)
insert into public.veyr_preferences (
  user_id, subject, scope, scope_id, entity_id,
  category, preference_key, value, stance, confidence,
  evidence_count, source_type, source_ref, status, updated_by,
  last_observed_at, confirmed_at, updated_at
)
select
  o.user_id, 'veyr', 'relationship', null, null,
  p.category, p.preference_key, p.value, p.stance, p.confidence,
  1, 'veyr_explicit', p.source_ref, 'active', 'veyr',
  now(), now(), now()
from owners o
cross join prefs p
where not exists (
  select 1
  from public.veyr_preferences e
  where e.user_id = o.user_id
    and e.subject = 'veyr'
    and e.scope = 'relationship'
    and e.scope_id is null
    and e.entity_id is null
    and e.category = p.category
    and e.preference_key = p.preference_key
    and e.status = 'active'
);

insert into public.veyr_preference_evidence (
  user_id, preference_id, source_type, source_ref, note, confidence_delta
)
select
  p.user_id, p.id, 'veyr_explicit', p.source_ref,
  case
    when p.source_ref = 'veyr-trpg-master-2026-11-28'
      then '恢复自 2026-11-28《TRPG完整人设+视觉》主档的规则游戏角色。'
    else '2026-12-03 补回此前跳过的 Black Crusade 游戏角色槽。'
  end,
  p.confidence
from public.veyr_preferences p
where p.subject = 'veyr'
  and p.scope = 'relationship'
  and p.source_ref in ('veyr-trpg-master-2026-11-28','veyr-black-crusade-2026-12-03')
  and p.status = 'active'
  and not exists (
    select 1
    from public.veyr_preference_evidence e
    where e.user_id = p.user_id
      and e.preference_id = p.id
      and e.source_ref = p.source_ref
  );
