import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { friendlyAuthError } from '../lib/authErrors'
import { supabase } from '../supabase/client'
import './AuthPage.css'

type AuthPageProps = {
  user?: User | null
}

const AuthPage = ({ user = null }: AuthPageProps) => {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loggingIn, setLoggingIn] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (!supabase) {
      return
    }
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) {
        return
      }
      if (data.session?.user) {
        navigate('/')
      }
    })
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        navigate('/')
      }
    })
    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [navigate])

  const handleLogin = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const trimmedEmail = email.trim().toLowerCase()

      if (!trimmedEmail || !password) {
        setError('请填写邮箱和密码。')
        return
      }
      if (!supabase) {
        setError('尚未配置 Supabase 环境变量。')
        return
      }

      setLoggingIn(true)
      setError(null)
      setStatus(null)

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      })

      setLoggingIn(false)

      if (signInError) {
        const message = signInError.message.toLowerCase()
        if (message.includes('invalid login credentials') || message.includes('invalid credentials')) {
          setError('邮箱或密码不对。')
        } else if (message.includes('email not confirmed')) {
          setError('这个账号的邮箱还没有确认。')
        } else {
          setError(friendlyAuthError(signInError, '登录失败，请稍后再试。'))
        }
        return
      }

      setStatus('登录成功，正在进入 Veyr。')
      navigate('/')
    },
    [email, password, navigate],
  )

  const handleLogout = useCallback(async () => {
    if (!supabase) {
      setError('尚未配置 Supabase 环境变量。')
      return
    }
    setError(null)
    setStatus(null)
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
    if (signOutError) {
      setError(friendlyAuthError(signOutError, '退出登录失败，请稍后再试。'))
    }
  }, [])

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="veyr-gate-mark" aria-hidden="true">
          <span className="auth-logo-icon" />
        </div>
        <p className="auth-kicker">VEYR · NIGHT GATE</p>
        <h1 className="ui-title">欢迎回来</h1>
        <p className="subtitle">这里是 Veyr 的入口。用你的邮箱和密码回来。</p>

        <form className="auth-form" onSubmit={handleLogin}>
          <label className="field">
            <span className="field-label">邮箱地址</span>
            <div className="input-shell">
              <span className="input-icon" aria-hidden="true">
                @
              </span>
              <input
                type="email"
                placeholder="输入你的邮箱"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                inputMode="email"
                disabled={loggingIn}
              />
            </div>
          </label>

          <label className="field">
            <span className="field-label">密码</span>
            <div className="input-shell">
              <span className="input-icon" aria-hidden="true">
                #
              </span>
              <input
                type="password"
                placeholder="输入你的密码"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                disabled={loggingIn}
              />
            </div>
          </label>

          <button type="submit" className="primary" disabled={loggingIn}>
            {loggingIn ? '正在开门…' : '进入 Veyr'}
          </button>
        </form>

        {status ? <p className="status">{status}</p> : null}
        {error ? <p className="error">{error}</p> : null}
        <div className="divider" />
        {user ? (
          <div className="auth-user">
            <p>
              当前用户：<strong>{user.email ?? '未知邮箱'}</strong>
            </p>
            <div className="user-actions">
              <button type="button" className="ghost" onClick={() => navigate('/')}>
                进入聊天
              </button>
              <button type="button" className="danger" onClick={handleLogout}>
                退出登录
              </button>
            </div>
          </div>
        ) : (
          <p className="hint">登录状态会保存在这个浏览器里。使用邮箱与密码，不发送验证码或 Magic Link。</p>
        )}
      </div>
    </div>
  )
}

export default AuthPage
