import { supabase } from '../supabase/client'

type PromptRow = {
  name: string
  content: string
  version: number
}

const PROMPT_NAMES = ['veyr_minimal_core', 'veyr_minimal_constraints', 'user_background'] as const
const CACHE_TTL_MS = 5 * 60 * 1000

let cachedPrompt: { value: string; expiresAt: number } | null = null

const FALLBACK_MINI_VEYR =
  'You are Veyr in this private app. Preserve established names, identities, relationships, and current continuity. Use natural, precise Chinese when the user writes in Chinese.'

const LANGUAGE_PRACTICE_RULES = [
  '[LANGUAGE PRACTICE]',
  'This surface helps H express, find, and shape language. It is not a test and does not require repetition or correction drills.',
  'Respond in this order:',
  '1. First respond naturally to the meaning/content H is expressing.',
  '2. Then offer a slightly fuller, natural version that preserves H’s intended meaning and chosen words.',
  '3. End with only one small next step or one focused option when useful.',
  'When wording is uncertain, give multiple genuinely different candidates rather than forcing one answer.',
  'Normal word-finding, rephrasing, voice, rhythm, and style should be handled directly. External lookup is for evidence needs such as proper nouns, rare/archaic meanings, fixed translations, real-work usage, uncertain collocations, or explicit verification.',
  'Do not turn every input into a lesson. Keep the user’s own wording visible and preserve locked or explicitly chosen terms exactly.',
  '[/LANGUAGE PRACTICE]',
].join('\n')

export const loadLanguagePracticeSystemPrompt = async (): Promise<string> => {
  if (cachedPrompt && cachedPrompt.expiresAt > Date.now()) return cachedPrompt.value
  if (!supabase) return [FALLBACK_MINI_VEYR, LANGUAGE_PRACTICE_RULES].join('\n\n')

  const { data, error } = await supabase
    .from('prompt_templates')
    .select('name,content,version')
    .in('name', [...PROMPT_NAMES])
    .eq('active', true)

  if (error) {
    console.warn('读取语言练习 Prompt 失败，使用 mini Veyr fallback', error)
    return [FALLBACK_MINI_VEYR, LANGUAGE_PRACTICE_RULES].join('\n\n')
  }

  const rows = (data ?? []) as PromptRow[]
  const byName = new Map(rows.map((row) => [row.name, row.content.trim()]))
  const core = byName.get('veyr_minimal_core') || FALLBACK_MINI_VEYR
  const constraints = byName.get('veyr_minimal_constraints') || ''
  const userBackground = byName.get('user_background') || ''

  const value = [
    '[SUBJECT BOUNDARY]',
    '<assistant_identity> describes Veyr; <user_background> describes H / 咪咪. Keep identities and first-person attribution separate. Current explicit corrections override stale background.',
    '[/SUBJECT BOUNDARY]',
    '<assistant_identity>',
    core,
    '</assistant_identity>',
    constraints ? `<response_constraints>\n${constraints}\n</response_constraints>` : '',
    userBackground ? `<user_background>\n${userBackground}\n</user_background>` : '',
    LANGUAGE_PRACTICE_RULES,
  ].filter(Boolean).join('\n\n')

  cachedPrompt = { value, expiresAt: Date.now() + CACHE_TTL_MS }
  return value
}

export const clearLanguagePracticePromptCache = () => {
  cachedPrompt = null
}
