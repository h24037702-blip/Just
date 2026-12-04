import { parseSafeProviderBaseUrl } from './provider-security.ts'

const MAX_FEED_CHARS = 1_500_000
const MAX_TRANSCRIPT_CHARS = 40_000

const cleanText = (value: string, max = 4000) =>
  value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, '$1')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ' ')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/giu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/&quot;/giu, '"')
    .replace(/&#39;/giu, "'")
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, max)

const safeHttps = (value: string): string | null => {
  const parsed = parseSafeProviderBaseUrl(value)
  return parsed ? parsed.toString() : null
}

const fetchText = async (url: string, maxChars: number, accept: string) => {
  const safe = safeHttps(url)
  if (!safe) throw new Error('URL 必须是公开 HTTPS 地址，且不能指向本机或内网。')
  const response = await fetch(safe, {
    headers: { Accept: accept, 'User-Agent': 'Veyr/1.0 (+private personal RSS reader)' },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error('读取公开源失败 HTTP ' + response.status)
  const text = await response.text()
  if (text.length > maxChars) throw new Error('公开源过大，已拒绝整包载入。')
  return { text, contentType: response.headers.get('content-type') || '' }
}

const tagText = (block: string, names: string[]) => {
  for (const name of names) {
    const pattern = new RegExp('<(?:[^:>]+:)?' + name + '\\b[^>]*>([\\s\\S]*?)<\\/(?:[^:>]+:)?' + name + '>', 'iu')
    const match = block.match(pattern)
    if (match) return cleanText(match[1])
  }
  return ''
}

const attr = (tag: string, name: string) => {
  const pattern = new RegExp("\\b" + name + "\\s*=\\s*[\\\"']([^\\\"']+)[\\\"']", 'iu')
  return tag.match(pattern)?.[1]?.trim() || ''
}

const absoluteHttps = (value: string, base: string) => {
  if (!value) return null
  try {
    return safeHttps(new URL(value, base).toString())
  } catch {
    return null
  }
}

const rssItems = (xml: string, base: string, count: number) =>
  [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/giu)]
    .slice(0, count)
    .map((match) => {
      const block = match[1]
      const transcriptTag = block.match(/<(?:podcast:)?transcript\b[^>]*\/?>/iu)?.[0] || ''
      const enclosureTag = block.match(/<enclosure\b[^>]*\/?>/iu)?.[0] || ''
      return {
        title: tagText(block, ['title']),
        url: absoluteHttps(tagText(block, ['link', 'guid']), base),
        publishedAt: tagText(block, ['pubDate', 'date']) || null,
        author: tagText(block, ['author', 'creator']) || null,
        summary: tagText(block, ['description', 'summary', 'encoded']),
        duration: tagText(block, ['duration']) || null,
        mediaUrl: enclosureTag ? absoluteHttps(attr(enclosureTag, 'url'), base) : null,
        transcriptUrl: transcriptTag ? absoluteHttps(attr(transcriptTag, 'url'), base) : null,
        transcriptType: transcriptTag ? attr(transcriptTag, 'type') || null : null,
      }
    })

const atomEntries = (xml: string, base: string, count: number) =>
  [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/giu)]
    .slice(0, count)
    .map((match) => {
      const block = match[1]
      const links = [...block.matchAll(/<link\b[^>]*\/?>/giu)].map((item) => item[0])
      const chosen = links.find((item) => !attr(item, 'rel') || attr(item, 'rel') === 'alternate') || links[0] || ''
      return {
        title: tagText(block, ['title']),
        url: chosen ? absoluteHttps(attr(chosen, 'href'), base) : null,
        publishedAt: tagText(block, ['published', 'updated']) || null,
        author: tagText(block, ['name', 'author']) || null,
        summary: tagText(block, ['summary', 'content']),
        duration: null,
        mediaUrl: null,
        transcriptUrl: null,
        transcriptType: null,
      }
    })

export const readPublicFeed = async (url: string, count = 12) => {
  const safe = safeHttps(url)
  if (!safe) throw new Error('RSS / Atom URL 必须是公开 HTTPS 地址。')
  const { text: xml } = await fetchText(
    safe,
    MAX_FEED_CHARS,
    'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.2',
  )
  const limit = Math.min(Math.max(Math.trunc(count || 12), 1), 30)

  if (/<rss\b|<channel\b/iu.test(xml)) {
    const channel = xml.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/iu)?.[1] || xml
    return {
      format: 'rss',
      title: tagText(channel, ['title']),
      description: tagText(channel, ['description']),
      homeUrl: absoluteHttps(tagText(channel, ['link']), safe),
      items: rssItems(channel, safe, limit),
    }
  }

  if (/<feed\b|<entry\b/iu.test(xml)) {
    const links = [...xml.matchAll(/<link\b[^>]*\/?>/giu)].map((item) => item[0])
    const chosen = links.find((item) => !attr(item, 'rel') || attr(item, 'rel') === 'alternate') || ''
    return {
      format: 'atom',
      title: tagText(xml, ['title']),
      description: tagText(xml, ['subtitle']),
      homeUrl: chosen ? absoluteHttps(attr(chosen, 'href'), safe) : null,
      items: atomEntries(xml, safe, limit),
    }
  }

  throw new Error('返回内容看起来不是 RSS / Atom feed。')
}

const transcriptText = (raw: string, contentType: string) => {
  if (/json/iu.test(contentType) || /^\s*[\[{]/u.test(raw)) {
    try {
      const parsed = JSON.parse(raw) as unknown
      const strings: string[] = []
      const walk = (value: unknown) => {
        if (typeof value === 'string') strings.push(value)
        else if (Array.isArray(value)) value.forEach(walk)
        else if (value && typeof value === 'object') Object.values(value as Record<string, unknown>).forEach(walk)
      }
      walk(parsed)
      return cleanText(strings.join(' '), MAX_TRANSCRIPT_CHARS)
    } catch {
      // continue with plain-text cleanup
    }
  }
  return cleanText(
    raw
      .replace(/^WEBVTT[^\n]*\n/iu, '')
      .replace(/^\s*\d+\s*$/gmu, '')
      .replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->.*$/gmu, ''),
    MAX_TRANSCRIPT_CHARS,
  )
}

export const readPublicTranscript = async (url: string, maxChars = 20_000) => {
  const limit = Math.min(Math.max(Math.trunc(maxChars || 20_000), 1000), MAX_TRANSCRIPT_CHARS)
  const { text, contentType } = await fetchText(
    url,
    MAX_TRANSCRIPT_CHARS * 4,
    'text/plain, text/vtt, application/json, application/xml, text/xml, text/html, */*;q=0.2',
  )
  const cleaned = transcriptText(text, contentType).slice(0, limit)
  return { url: safeHttps(url), contentType, chars: cleaned.length, text: cleaned }
}
