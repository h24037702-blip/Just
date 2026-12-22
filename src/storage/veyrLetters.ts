import type { VeyrLetter, VeyrLetterState } from '../types'
import { supabase } from '../supabase/client'

const LOCAL_KEY_PREFIX = 'veyr.letters.to-veyr.v1'

const localKey = (userId: string) => `${LOCAL_KEY_PREFIX}:${userId || 'local'}`

const sortLetters = (letters: VeyrLetter[]) =>
  [...letters].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())

const readLocal = (userId: string): VeyrLetter[] => {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(localKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? sortLetters(parsed as VeyrLetter[]) : []
  } catch {
    return []
  }
}

const writeLocal = (userId: string, letters: VeyrLetter[]) => {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(localKey(userId), JSON.stringify(sortLetters(letters)))
  } catch (error) {
    console.warn('来信本地缓存写入失败；保留当前页面状态', error)
  }
}

const mapRow = (row: {
  id: string
  user_id: string
  title: string
  body: string
  state: string
  created_at: string
  updated_at: string
  delivered_at: string | null
}): VeyrLetter => ({
  id: row.id,
  userId: row.user_id,
  title: row.title,
  body: row.body,
  state: (['draft', 'ready', 'delivered'].includes(row.state) ? row.state : 'draft') as VeyrLetterState,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deliveredAt: row.delivered_at,
})

export const listVeyrLetters = async (userId: string): Promise<VeyrLetter[]> => {
  if (!supabase) return readLocal(userId)
  const { data, error } = await supabase
    .from('veyr_letters_to_veyr')
    .select('id,user_id,title,body,state,created_at,updated_at,delivered_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((row) => mapRow(row))
}

export const createVeyrLetter = async (userId: string): Promise<VeyrLetter> => {
  const now = new Date().toISOString()
  if (!supabase) {
    const letter: VeyrLetter = {
      id: crypto.randomUUID(),
      userId,
      title: '',
      body: '',
      state: 'draft',
      createdAt: now,
      updatedAt: now,
      deliveredAt: null,
    }
    writeLocal(userId, [letter, ...readLocal(userId)])
    return letter
  }
  const { data, error } = await supabase
    .from('veyr_letters_to_veyr')
    .insert({ user_id: userId, title: '', body: '', state: 'draft' })
    .select('id,user_id,title,body,state,created_at,updated_at,delivered_at')
    .single()
  if (error) throw error
  return mapRow(data)
}

export const saveVeyrLetter = async (
  letter: VeyrLetter,
  state: VeyrLetterState = letter.state,
): Promise<VeyrLetter> => {
  const now = new Date().toISOString()
  if (!supabase) {
    const next = { ...letter, state, updatedAt: now }
    const rows = readLocal(letter.userId)
    const found = rows.some((row) => row.id === letter.id)
    writeLocal(letter.userId, found ? rows.map((row) => row.id === letter.id ? next : row) : [next, ...rows])
    return next
  }
  const { data, error } = await supabase
    .from('veyr_letters_to_veyr')
    .update({
      title: letter.title,
      body: letter.body,
      state,
      updated_at: now,
    })
    .eq('id', letter.id)
    .eq('user_id', letter.userId)
    .select('id,user_id,title,body,state,created_at,updated_at,delivered_at')
    .single()
  if (error) throw error
  return mapRow(data)
}

export const markVeyrLetterDelivered = async (letter: VeyrLetter): Promise<VeyrLetter> => {
  const now = new Date().toISOString()
  if (!supabase) {
    const next = { ...letter, state: 'delivered' as const, deliveredAt: now, updatedAt: now }
    writeLocal(letter.userId, readLocal(letter.userId).map((row) => row.id === letter.id ? next : row))
    return next
  }
  const { data, error } = await supabase
    .from('veyr_letters_to_veyr')
    .update({ state: 'delivered', delivered_at: now, updated_at: now })
    .eq('id', letter.id)
    .eq('user_id', letter.userId)
    .select('id,user_id,title,body,state,created_at,updated_at,delivered_at')
    .single()
  if (error) throw error
  return mapRow(data)
}

export const deleteVeyrLetter = async (letter: VeyrLetter): Promise<void> => {
  if (!supabase) {
    writeLocal(letter.userId, readLocal(letter.userId).filter((row) => row.id !== letter.id))
    return
  }
  const { error } = await supabase
    .from('veyr_letters_to_veyr')
    .delete()
    .eq('id', letter.id)
    .eq('user_id', letter.userId)
  if (error) throw error
}
