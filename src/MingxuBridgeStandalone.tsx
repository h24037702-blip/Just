import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import MingxuBridgePage from './pages/MingxuBridgePage'
import { supabase } from './supabase/client'

const MingxuBridgeStandalone = () => {
  const [user, setUser] = useState<User | null>(null)

  useEffect(() => {
    if (!supabase) return
    let active = true
    void supabase.auth.getUser().then(({ data }) => {
      if (active) setUser(data.user ?? null)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setUser(session?.user ?? null)
    })
    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  return <MingxuBridgePage user={user} />
}

export default MingxuBridgeStandalone
