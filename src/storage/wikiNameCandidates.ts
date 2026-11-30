import type { WikiEntry } from '../types'
import { supabase } from '../supabase/client'
import { extractWikiNameCandidates } from '../lib/wikiNameCandidates'

export type WikiNameCandidate = {
  id: string
  name: string
  mentionCount: number
  firstSeenAt: string
  lastSeenAt: string
}

export const noteUnknownWikiNames = async (text: string, people: WikiEntry[]) => {
  if (!supabase) return
  const client = supabase
  const known = new Set(
    people.flatMap((entry) => [entry.title, ...entry.aliases])
      .map((name) => name.trim().replace(/\s+/gu, '').toLocaleLowerCase()),
  )
  const names = extractWikiNameCandidates(text)
    .filter((name) => !known.has(name.replace(/\s+/gu, '').toLocaleLowerCase()))
  await Promise.all(names.map(async (name) => {
    const { error } = await client.rpc('veyr_wiki_candidate_note', { p_name: name })
    if (error) throw error
  }))
}

export const listWikiNameCandidates = async (): Promise<WikiNameCandidate[]> => {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('veyr_wiki_name_candidates')
    .select('id,name,mention_count,first_seen_at,last_seen_at')
    .eq('status', 'pending')
    .gte('mention_count', 2)
    .order('mention_count', { ascending: false })
    .order('last_seen_at', { ascending: false })
    .limit(8)
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    mentionCount: row.mention_count,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
  }))
}

export const resolveWikiNameCandidate = async (
  id: string,
  status: 'linked' | 'fictional' | 'ignored',
  linkedWikiEntryId?: string | null,
) => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { error } = await supabase.rpc('veyr_wiki_candidate_resolve', {
    p_id: id,
    p_status: status,
    ...(linkedWikiEntryId ? { p_linked_wiki_entry_id: linkedWikiEntryId } : {}),
  })
  if (error) throw error
}
