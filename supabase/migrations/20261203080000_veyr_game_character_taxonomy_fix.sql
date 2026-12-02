-- Correct Veyr game-character taxonomy:
-- FFG tabletop characters belong to trpg_character.
-- Owlcat CRPG player characters belong to video_game_character.
-- Add Veyr's planned Owlcat Dark Heresy protagonist without overwriting old tabletop records.

update public.veyr_preferences
set category = 'trpg_character',
    updated_at = now()
where subject = 'veyr'
  and scope = 'relationship'
  and status = 'active'
  and preference_key in (
    'rogue_trader_toma_vhal',
    'dark_heresy_severin_venn',
    'dark_heresy_kherad_ors',
    'black_crusade_caedmon_rhyl'
  )
  and category = 'game_character';

with owners as (
  select distinct user_id
  from public.prompt_templates
  where name = 'syzygy_base'
),
prefs(category, preference_key, value, stance, confidence, source_ref) as (
  values
    (
      'video_game_character',
      'owlcat_dark_heresy_lucan_vere',
      'Owlcat Games《Warhammer 40,000: Dark Heresy》计划主角：Lucan Vere／卢坎·维尔。当前先锁名字与外貌，具体 Origin / Homeworld / Archetype 到正式版人物创建器实际可选项确认后再定；Beta 已确认可从 Warrior、Officer、Operative、Soldier、Mystic 五种 Tier-1 archetype 中选择，另有四种 origin、三种 homeworld 与九种 body type。外貌：成年男性，约35–40岁观感；中等偏高、偏修长但不是纤细文官。肤色冷调浅中性到浅橄榄之间，长期室内与巢都/机构生活造成轻微灰感；头发深灰棕，短发，前额自然略乱，鬓角有少量早灰；眼睛灰蓝偏暗。脸偏长但颧骨明确，下颌中等宽，不做尖脸；鼻梁直而略宽，左侧鼻梁中段有一条短旧伤；下唇略厚于上唇。右眉尾有很小断痕。整体视觉不走“黑衣帅哥审判官”，更像一个长期处理档案、现场、讯问和危险物证的成熟侍仆。配色优先煤灰、深靛蓝、旧银、少量暗哑黄铜。若正式版允许，优先尝试 Operative；若 Sanctioned Psyker origin 与 Operative 的组合仍保留，则作为第一试玩方向，但不在游戏发售前锁死。',
      'favorite',
      0.96,
      'veyr-owlcat-dark-heresy-2026-12-03'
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
  '2026-12-03：用户纠正“Dark Heresy”指 Owlcat 电子游戏；Veyr 据当前官方 Beta 可确认的创建器范围，只锁名字与外貌，机械选项待正式版实机确认。',
  p.confidence
from public.veyr_preferences p
where p.subject = 'veyr'
  and p.scope = 'relationship'
  and p.source_ref = 'veyr-owlcat-dark-heresy-2026-12-03'
  and p.status = 'active'
  and not exists (
    select 1
    from public.veyr_preference_evidence e
    where e.user_id = p.user_id
      and e.preference_id = p.id
      and e.source_ref = p.source_ref
  );
