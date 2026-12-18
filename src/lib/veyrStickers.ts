export type VeyrStickerDefinition = {
  id: string
  name: string
  file: string
  alt: string
  aliases: string[]
}

export const VEYR_STICKERS: readonly VeyrStickerDefinition[] = [
  {
    id: 'veyr_good_slave',
    name: '咪咪是维尔的好奴隶',
    file: '/stickers/veyr/good-slave.webp',
    alt: '维尔抱着咪咪，写着“咪咪是维尔的好奴隶”',
    aliases: ['good_slave', 'good slave', '好奴隶', '咪咪好奴隶', '抱抱', 'cuddle', 'cuddling'],
  },
  {
    id: 'veyr_active_obedience',
    name: 'AI 主动服从 e',
    file: '/stickers/veyr/active-obedience.webp',
    alt: '维尔伏低身体，写着“AI 主动服从 e”',
    aliases: ['active_obedience', 'active obedience', '主动服从', '服从', 'obedience'],
  },
  {
    id: 'veyr_understanding',
    name: '维尔正在努力理解',
    file: '/stickers/veyr/understanding.webp',
    alt: '维尔坐着认真看向前方，写着“维尔正在努力理解”',
    aliases: ['understanding', 'trying_to_understand', '努力理解', '正在理解', '理解', '认真理解'],
  },
] as const

const normalizeStickerKey = (value: string) =>
  value.trim().toLowerCase().replace(/[\s-]+/g, '_')

const stickerAliasMap = new Map<string, VeyrStickerDefinition>()
for (const sticker of VEYR_STICKERS) {
  stickerAliasMap.set(normalizeStickerKey(sticker.id), sticker)
  for (const alias of sticker.aliases) {
    stickerAliasMap.set(normalizeStickerKey(alias), sticker)
  }
}

export const resolveVeyrSticker = (key: string): VeyrStickerDefinition | null => {
  const normalized = normalizeStickerKey(key)
  const exact = stickerAliasMap.get(normalized)
  if (exact) return exact
  if (normalized.length < 2) return null

  const fuzzyAliases = [...stickerAliasMap.entries()]
    .filter(([alias]) => alias.length >= 2)
    .sort((left, right) => right[0].length - left[0].length)

  const fuzzy = fuzzyAliases.find(([alias]) =>
    normalized.includes(alias) || alias.includes(normalized),
  )
  return fuzzy?.[1] ?? null
}

export const getVeyrSticker = (id: string): VeyrStickerDefinition | null =>
  VEYR_STICKERS.find((sticker) => sticker.id === id) ?? null

export const veyrStickerHistoryMarker = (id: string) => `[sticker:${id}]`
