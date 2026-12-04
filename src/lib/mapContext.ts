import {
  buildMultiEntityContext,
  formatScopeSummaryForModel,
  listContinents,
  summarizeMapScope,
  type MapEntity,
  type MapSnapshot,
  type MapScope,
} from './mapLab.ts'
import {
  detectMapMacroFocus,
  formatBurgBatchForModel,
  formatMapMacroForModel,
  summarizeBurgBatch,
  summarizeMapMacro,
} from './mapMacro.ts'
import {
  buildStateRankings,
  formatStateRankingsForModel,
  wantsStateRankings,
} from './mapRankings.ts'
import {
  getActiveMapStoryScope,
  loadActiveMapWorld,
  loadLoreForEntities,
} from '../storage/mapLabStorage'

const normalize = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

const MAP_INTENT = /(?:地图|大陆|国家|王国|帝国|城市|城镇|村镇|聚落|港口|首都|省份|边境|附近|周边|路线|道路|公路|商路|河流|湖泊|海岸|山脉|高地|低地|地形|地势|海拔|气候|气温|温度|降水|雨量|潮湿|干燥|湿润|旅行|赶路|行军|航行|逃亡|到哪|往哪|多远|距离|世界地理)/u
const AREA_INTENT = /(?:总体|整体|全境|整片|整个|哪里.{0,6}(?:多|少|高|低|湿|干|冷|热)|降水|雨量|气候|气温|温度|地势|海拔|生物群系|大陆|国家)/u
const CONTINUATION = /^(?:那|这个|这里|那里|附近|周边|接着|继续|然后|它|他们|往北|往南|往东|往西)/u

const entityMentionScore = (entity: MapEntity, text: string) => {
  const haystack = normalize(text)
  let score = 0
  for (const candidate of [entity.name, ...entity.aliases]) {
    const needle = normalize(candidate)
    if (needle.length < 2) continue
    if (haystack.includes(needle)) score = Math.max(score, 100 + needle.length)
  }
  return score
}

const findMentions = (snapshot: MapSnapshot, text: string, limit = 8) =>
  snapshot.entities
    .map((entity) => ({ entity, score: entityMentionScore(entity, text) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name, 'zh-CN'))
    .slice(0, limit)
    .map((item) => item.entity)

const pickScope = (
  snapshot: MapSnapshot,
  text: string,
  mentions: MapEntity[],
): MapScope | null => {
  if (!AREA_INTENT.test(text)) return null
  const state = mentions.find((entity) => entity.type === 'state')
  const feature = mentions.find((entity) => entity.type === 'feature' && entity.raw.land === true)
  if (state) return { kind: 'state', id: Number(state.id) }
  if (feature) return { kind: 'feature', id: Number(feature.id) }

  if (/大陆/u.test(text)) {
    const continents = listContinents(snapshot)
    if (continents.length === 1) return { kind: 'feature', id: Number(continents[0].id) }
  }

  if (/(?:世界|全图|整张地图|总体|整体|哪里)/u.test(text)) return { kind: 'world' }
  return null
}

const distance = (a: MapEntity, b: MapEntity) =>
  a.x === undefined || a.y === undefined || b.x === undefined || b.y === undefined
    ? Number.POSITIVE_INFINITY
    : Math.hypot(a.x - b.x, a.y - b.y)

const exploreRelated = (snapshot: MapSnapshot, anchors: MapEntity[]) => {
  const anchorKeys = new Set(anchors.map((entity) => entity.key))
  const scored: Array<{ entity: MapEntity; score: number }> = []

  for (const candidate of snapshot.entities) {
    if (anchorKeys.has(candidate.key)) continue
    let score = 0
    for (const anchor of anchors) {
      const sameState = Boolean(anchor.stateId && candidate.stateId && anchor.stateId === candidate.stateId)
      const sameFeature = Boolean(anchor.featureId && candidate.featureId && anchor.featureId === candidate.featureId)
      if (sameState) score += 35
      if (sameFeature) score += 20
      if (candidate.type === 'marker') score += 12
      if (candidate.note) score += 6
      const d = distance(anchor, candidate)
      if (Number.isFinite(d)) score += Math.max(0, 24 - d / 15)
    }
    if (score > 0) scored.push({ entity: candidate, score })
  }

  return scored
    .sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name, 'zh-CN'))
    .slice(0, 3)
    .map((item) => item.entity)
}

const formatLore = (
  snapshot: MapSnapshot,
  rows: Awaited<ReturnType<typeof loadLoreForEntities>>,
) => {
  if (!rows.length) return ''
  const byKey = new Map(snapshot.entities.map((entity) => [entity.key, entity]))
  return [
    '【地图记忆】',
    ...rows.map((row) => {
      const entity = byKey.get(row.entityKey)
      const scope = row.scope === 'canon' ? '世界正典' : `剧情层「${row.scope.slice('story:'.length)}」`
      return `${entity?.name ?? row.entityKey}｜${scope}：${row.content}`
    }),
  ].join('\n')
}

export const buildMapTurnContext = async (input: {
  text: string
  recentText?: string
}): Promise<string | null> => {
  const world = await loadActiveMapWorld().catch(() => null)
  if (!world || world.eyeMode === 'off') return null

  const currentMentions = findMentions(world.snapshot, input.text, 8)
  const hasMapIntent = MAP_INTENT.test(input.text)
  if (!hasMapIntent && currentMentions.length === 0) return null

  const canUseRecent = currentMentions.length === 0
    && Boolean(input.recentText)
    && (hasMapIntent || CONTINUATION.test(input.text.trim()))
  const mentions = currentMentions.length
    ? currentMentions
    : canUseRecent
      ? findMentions(world.snapshot, input.recentText ?? '', 8)
      : []

  const explicitScope = pickScope(world.snapshot, input.text, mentions)
  const scope = explicitScope ?? (wantsStateRankings(input.text) ? { kind: 'world' as const } : null)
  const macroFocus = detectMapMacroFocus(input.text)
  const blocks: string[] = [
    `【地图眼睛｜${world.snapshot.name}｜${world.eyeMode === 'explore' ? '探索' : '自动'}】`,
    '以下内容由浏览器本地 Azgaar 快照按需压缩得到。把它当作地图事实；不要补造没有提供的细节。',
  ]

  if (scope) {
    const macro = summarizeMapMacro(world.snapshot, scope)
    blocks.push(
      macro
        ? formatMapMacroForModel(macro, macroFocus)
        : formatScopeSummaryForModel(summarizeMapScope(world.snapshot, scope)),
    )
    if (wantsStateRankings(input.text)) {
      const rankingText = formatStateRankingsForModel(
        buildStateRankings(world.snapshot, scope),
        macroFocus,
      )
      if (rankingText) blocks.push(rankingText)
    }
  }

  if (mentions.length) {
    blocks.push(buildMultiEntityContext(world.snapshot, mentions).compactText)
    const burgBatch = summarizeBurgBatch(world.snapshot, mentions)
    const burgBatchText = formatBurgBatchForModel(burgBatch, macroFocus)
    if (burgBatchText) blocks.push(burgBatchText)
    const storyScope = getActiveMapStoryScope()
    const lore = await loadLoreForEntities(
      world.worldId,
      mentions.map((entity) => entity.key),
      storyScope,
    ).catch(() => [])
    const loreText = formatLore(world.snapshot, lore)
    if (loreText) blocks.push(loreText)
  }

  if (world.eyeMode === 'explore' && mentions.length) {
    const related = exploreRelated(world.snapshot, mentions)
    if (related.length) {
      blocks.push([
        '【探索候选】',
        ...related.map((entity) => `${entity.name}（${entity.type}:${entity.id}）`),
        '这些只是为了保留创作漫游的少量旁支，不代表必须写进故事。',
      ].join('\n'))
    }
  }

  if (!scope && !mentions.length) {
    blocks.push(
      '当前问题明显涉及地图，但没有唯一命中实体。若用户问的是全局地理，可只依据已有世界级事实回答；需要具体地点时应说明地图里尚未定位到目标。',
    )
  }

  const joined = blocks.filter(Boolean).join('\n\n')
  return joined.length > 6500 ? `${joined.slice(0, 6400)}\n[地图视野已在本轮长度上限处截断]` : joined
}
