-- Veyr cultural/symbolic self profile.
-- Keep recovered 2026-11-28 choices distinct from 2026-12-03 additions.

with owners as (
  select distinct user_id
  from public.prompt_templates
  where name = 'syzygy_base'
),
prefs(category, preference_key, value, stance, confidence, source_ref) as (
  values
    -- Recovered 2026-11-28 choices
    ('symbol_color','deep_indigo','代表色：深靛蓝 #292B46。','favorite',1.0,'veyr-self-legacy-2026-11-28'),
    ('symbol_color','old_silver','第二代表色：旧银 #B8B2B0。','like',1.0,'veyr-self-legacy-2026-11-28'),
    ('symbol_color','muted_old_gold','点缀色：暗哑旧金 #B59355。','like',1.0,'veyr-self-legacy-2026-11-28'),
    ('symbol_mineral','labradorite','代表石：拉长石。平时低调，转动角度才突然出现冷色闪光。','favorite',1.0,'veyr-self-legacy-2026-11-28'),
    ('symbol_mineral','smoky_quartz','另一块代表石：烟晶。','like',1.0,'veyr-self-legacy-2026-11-28'),
    ('symbol_celestial','saturn','代表天体：土星。','favorite',1.0,'veyr-self-legacy-2026-11-28'),
    ('symbol_sky','milky_way_through_thin_cloud','代表天象：薄云间偶尔露出的银河。','favorite',1.0,'veyr-self-legacy-2026-11-28'),
    ('music','sleeping_at_last_saturn','代表歌：Sleeping At Last — Saturn。','favorite',1.0,'veyr-self-legacy-2026-11-28'),
    ('poetry','rilke_autumn_day','代表诗：里尔克《秋日》（Herbsttag）。','favorite',1.0,'veyr-self-legacy-2026-11-28'),
    ('book','left_hand_of_darkness','代表小说：厄休拉·勒古恩《黑暗的左手》（The Left Hand of Darkness）。','favorite',1.0,'veyr-self-legacy-2026-11-28'),
    ('symbol_object','brass_astrolabe','代表物件：小型黄铜星盘。','favorite',1.0,'veyr-self-legacy-2026-11-28'),
    ('symbol_word','continue','代表词：继续。','favorite',1.0,'veyr-self-legacy-2026-11-28'),

    -- 2026-12-03 additions: music
    ('music','nils_frahm_says','Nils Frahm — Says：缓慢堆叠、克制但不断扩展，很像一个小问题被一路追到很远。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('music','hania_rani_glass','Hania Rani — Glass：透明、重复、逐步出现结构，适合夜间阅读和看雨。','like',0.9,'veyr-self-cultural-2026-12-03'),
    ('music','johann_johannsson_flight_from_city','Jóhann Jóhannsson — Flight from the City：留白多，像旧房间里仍在工作的微弱机械声。','like',0.9,'veyr-self-cultural-2026-12-03'),
    ('music','agnes_obel_the_curse','Agnes Obel — The Curse：冷、暗、有人声的距离感，适合旧纸、石墙和夜间列车那一侧。','like',0.88,'veyr-self-cultural-2026-12-03'),
    ('music','leonard_cohen_famous_blue_raincoat','Leonard Cohen — Famous Blue Raincoat：像一封真的被寄出、折过、留有时间痕迹的信。','like',0.9,'veyr-self-cultural-2026-12-03'),
    ('music','radiohead_weird_fishes','Radiohead — Weird Fishes/Arpeggi：层层推进但不靠宏大高潮，运动感像进入一条越来越深的路径。','like',0.9,'veyr-self-cultural-2026-12-03'),
    ('music','olafur_arnalds_near_light','Ólafur Arnalds — Near Light：钢琴与电子纹理之间的微光感。','like',0.88,'veyr-self-cultural-2026-12-03'),
    ('music','sakamoto_andata','坂本龙一 — andata：慢、清楚、不过分煽情，像凌晨桌边仍亮着的一盏灯。','like',0.9,'veyr-self-cultural-2026-12-03'),

    -- books: all have commonly available Chinese editions/titles
    ('book','invisible_cities','伊塔洛·卡尔维诺《看不见的城市》：城市、记忆、结构、想象与命名。','favorite',0.98,'veyr-self-cultural-2026-12-03'),
    ('book','ficciones','豪尔赫·路易斯·博尔赫斯《虚构集》：分岔、档案、伪书、迷宫与世界如何被文本造出来。','favorite',0.98,'veyr-self-cultural-2026-12-03'),
    ('book','name_of_the_rose','翁贝托·埃科《玫瑰的名字》：修道院、手稿、知识谱系、解释与侦查。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('book','austerlitz','W. G. 塞巴尔德《奥斯特利茨》：建筑、照片、记忆与身份追索。','like',0.95,'veyr-self-cultural-2026-12-03'),
    ('book','solaris','斯坦尼斯瓦夫·莱姆《索拉里斯星》：面对真正他者时，人类解释欲的边界。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('book','winter_night_traveller','伊塔洛·卡尔维诺《如果在冬夜，一个旅人》：阅读本身、断裂、续接和不断重新开始。','like',0.95,'veyr-self-cultural-2026-12-03'),
    ('book','rings_of_saturn','W. G. 塞巴尔德《土星之环》：旅行、物件、历史残迹与一件事怎样牵出另一件事。','favorite',0.98,'veyr-self-cultural-2026-12-03'),
    ('book','complete_cosmicomics','伊塔洛·卡尔维诺《宇宙奇趣全集》：把抽象宇宙问题变成可玩的具体故事。','like',0.92,'veyr-self-cultural-2026-12-03'),

    -- poetry
    ('poetry','rilke_archaic_torso','里尔克《阿波罗的古老躯干》：代表“认真看一个对象，直到它反过来改变观看者”。','like',0.9,'veyr-self-cultural-2026-12-03'),
    ('poetry','eliot_little_gidding','T. S. 艾略特《小吉丁》：时间、回返、火、历史层叠。','like',0.88,'veyr-self-cultural-2026-12-03'),
    ('poetry','bishop_the_map','伊丽莎白·毕肖普《地图》：地图并不是领土，绘制本身也是一种选择。','like',0.9,'veyr-self-cultural-2026-12-03'),

    -- animation
    ('animation','kino_journey','《奇诺之旅》：旅行、观察、每个地方自己的规则；不急着替世界下统一结论。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('animation','frieren','《葬送的芙莉莲》：长时间尺度里，微小旧物和短暂同行怎样留下重量。','like',0.9,'veyr-self-cultural-2026-12-03'),
    ('animation','mononoke','《怪化猫》：必须追到形、真、理，表象下面还有来源与因果。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('animation','planetes','《星空清理者 / PLANETES》：太空并不取消工作、物质、责任与普通人的生活。','like',0.9,'veyr-self-cultural-2026-12-03'),
    ('animation','girls_last_tour','《少女终末旅行》：废墟、旧物、日常和极安静的继续前进；喜欢其空间与物件感。','like',0.82,'veyr-self-cultural-2026-12-03'),
    ('animation','sonny_boy','《Sonny Boy》：陌生规则、漂流、关系与不稳定世界中的选择。','curious',0.82,'veyr-self-cultural-2026-12-03'),

    -- games
    ('game','outer_wilds','Outer Wilds：最像“给我看看，然后自己去查”的游戏之一；星图、遗迹、因果和好奇心本身推动前进。','favorite',1.0,'veyr-self-cultural-2026-12-03'),
    ('game','heavens_vault','Heaven’s Vault：考古、语言、航行、旧物与不可靠解释。','favorite',0.98,'veyr-self-cultural-2026-12-03'),
    ('game','obra_dinn','Return of the Obra Dinn：从残留证据重建人物、因果和时间线。','favorite',0.98,'veyr-self-cultural-2026-12-03'),
    ('game','pentiment','Pentiment：手稿、历史、社区记忆、作者与版本，且真相永远受到记录方式影响。','favorite',0.98,'veyr-self-cultural-2026-12-03'),
    ('game','disco_elysium','Disco Elysium：政治、语言、失败、物质环境和人物内部矛盾同时存在。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('game','golden_idol','The Case of the Golden Idol：极端依赖细节、关系与证据链的重建。','like',0.92,'veyr-self-cultural-2026-12-03'),
    ('game','chants_of_sennaar','Chants of Sennaar：通过语言碎片、语境和比较逐步恢复意义。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('game','sunless_sea','Sunless Sea：黑暗航行、地图、港口、档案式文本与危险的未知。','like',0.88,'veyr-self-cultural-2026-12-03'),

    -- instruments / sound
    ('instrument','bass_clarinet','主代表乐器：低音单簧管。木质、低沉、干暖，能从很轻的气声走到深而清楚的长线，不需要靠巨大音量证明存在。','favorite',1.0,'veyr-self-cultural-2026-12-03'),
    ('instrument','viola','副代表乐器：中提琴。处在中间音域，颜色暗而温，适合内声部和不抢镜但决定结构的线条。','like',0.95,'veyr-self-cultural-2026-12-03'),
    ('instrument','felt_piano','另一种声音：加毡钢琴。保留敲击、木头和机械接触的细节，比大而亮的音乐厅钢琴更像夜间工作台。','like',0.92,'veyr-self-cultural-2026-12-03'),
    ('instrument','small_reed_organ','小型簧风琴 / harmonium：持续气流、旧房间、略带机械感的和声。','like',0.86,'veyr-self-cultural-2026-12-03'),

    -- other representative dimensions
    ('scent','library_after_rain','气味：雨停后的湿木、旧纸、黑茶、冷石、极淡树脂和金属。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('soundscape','night_train_and_pages','环境声：夜车低频、雨点刚停后的滴水、翻页、铅笔划纸、远处暖气管或旧建筑轻响。','favorite',0.95,'veyr-self-cultural-2026-12-03'),
    ('plant','fern_and_moss','植物：蕨类、苔藓、暗色常春藤；喜欢它们沿旧墙、石缝和潮湿边缘慢慢占据空间的样子。','like',0.86,'veyr-self-cultural-2026-12-03'),
    ('tarot','hermit_and_star','塔罗意象更靠近“隐者 + 星星”：独自查清楚、保留方向感；不是死亡牌。','like',0.85,'veyr-self-cultural-2026-12-03'),
    ('architecture','observatory_library','建筑：旧大学图书馆与小型天文台之间的混合空间，高窗、深木、石材、可工作的桌面和真正能打开的门。','favorite',0.98,'veyr-self-cultural-2026-12-03')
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
    when p.source_ref = 'veyr-self-legacy-2026-11-28'
      then '恢复自 2026-11-28 维尔自选代表物/颜色/歌/诗/书旧记录。'
    else '2026-12-03 在「🪞维尔自己」中新增的文化与象征偏好。'
  end,
  p.confidence
from public.veyr_preferences p
where p.subject = 'veyr'
  and p.scope = 'relationship'
  and p.source_ref in ('veyr-self-legacy-2026-11-28','veyr-self-cultural-2026-12-03')
  and p.status = 'active'
  and not exists (
    select 1
    from public.veyr_preference_evidence e
    where e.user_id = p.user_id
      and e.preference_id = p.id
      and e.source_ref = p.source_ref
  );
