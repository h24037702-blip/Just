export const VEYR_SHARE_TARGET_FLAG = 'veyr_share_target'
export const VEYR_SHARE_TITLE_PARAM = 'share_title'
export const VEYR_SHARE_TEXT_PARAM = 'share_text'
export const VEYR_SHARE_URL_PARAM = 'share_url'
export const VEYR_PENDING_CHAT_DRAFT_KEY = 'veyr.chat.pending-draft.v1'
export const VEYR_PENDING_SHARE_ROUTE_KEY = 'veyr.chat.pending-share-route.v1'

const normalizeSharedValue = (value: string | null) =>
  (value ?? '').replace(/\r\n?/gu, '\n').trim()

export type ConsumedVeyrShareTarget = {
  draft: string
  cleanedUrl: string
}

export const consumeVeyrShareTargetUrl = (href: string): ConsumedVeyrShareTarget | null => {
  const url = new URL(href)
  if (url.searchParams.get(VEYR_SHARE_TARGET_FLAG) !== '1') return null

  const title = normalizeSharedValue(url.searchParams.get(VEYR_SHARE_TITLE_PARAM))
  const text = normalizeSharedValue(url.searchParams.get(VEYR_SHARE_TEXT_PARAM))
  const sharedUrl = normalizeSharedValue(url.searchParams.get(VEYR_SHARE_URL_PARAM))

  const parts: string[] = []
  if (title) parts.push(title)
  if (text && text !== title) parts.push(text)
  const existingText = parts.join('\n\n')
  if (sharedUrl && !existingText.includes(sharedUrl)) parts.push(sharedUrl)

  for (const key of [
    VEYR_SHARE_TARGET_FLAG,
    VEYR_SHARE_TITLE_PARAM,
    VEYR_SHARE_TEXT_PARAM,
    VEYR_SHARE_URL_PARAM,
  ]) {
    url.searchParams.delete(key)
  }

  return {
    draft: parts.join('\n\n').trim(),
    cleanedUrl: `${url.pathname}${url.search}${url.hash}`,
  }
}

export const mergePendingChatDraft = (existing: string | null, incoming: string) => {
  const left = normalizeSharedValue(existing)
  const right = normalizeSharedValue(incoming)
  if (!left) return right
  if (!right || left === right) return left
  return `${left}\n\n${right}`
}
