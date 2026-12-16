import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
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
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loggingIn, setLoggingIn] = useState(false)
  const [sendingReset, setSendingReset] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const navigate = useNavigate()
  const recoveryMode = useMemo(
    () => new URLSearchParams(window.location.search).get('recovery') === '1',
    [],
  )

  useEffect(() => {
    if (!supabase) return

    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      if (data.session?.user && !recoveryMode) {
        navigate('/')
      }
    })

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setStatus('重置链接已确认，请设置新密码。')
        setError(null)
        return
      }
      if (session?.user && !recoveryMode) {
        navigate('/')
      }
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [navigate, recoveryMode])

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

  const handleForgotPassword = useCallback(async () => {
    const trimmedEmail = email.trim().toLowerCase()
    if (!trimmedEmail) {
      setError('先填邮箱地址，我会把重置链接发到这个邮箱。')
      return
    }
    if (!supabase) {
      setError('尚未配置 Supabase 环境变量。')
      return
    }

    setSendingReset(true)
    setError(null)
    setStatus(null)

    const redirectTo = `${window.location.origin}/auth?recovery=1`
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
      redirectTo,
    })

    setSendingReset(false)

    if (resetError) {
      setError(friendlyAuthError(resetError, '重置邮件发送失败，请稍后再试。'))
      return
    }

    setStatus('重置邮件已经发出。打开邮箱里的链接，就会回到 Veyr 设置新密码。')
  }, [email])

  const handleSaveNewPassword = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!supabase) {
        setError('尚未配置 Supabase 环境变量。')
        return
      }
      if (newPassword.length < 8) {
        setError('新密码至少需要 8 个字符。')
        return
      }
      if (newPassword !== confirmPassword) {
        setError('两次输入的新密码不一致。')
        return
      }

      setSavingPassword(true)
      setError(null)
      setStatus(null)

      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      })

      setSavingPassword(false)

      if (updateError) {
        setError(friendlyAuthError(updateError, '新密码保存失败，请稍后再试。'))
        return
      }

      setStatus('新密码已经保存，正在进入 Veyr。')
      window.history.replaceState(null, '', '/auth')
      navigate('/')
    },
    [confirmPassword, navigate, newPassword],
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

        {recoveryMode ? (
          <>
            <h1 className="ui-title">设置新密码</h1>
            <p className="subtitle">重置链接已经带你回到 Veyr。输入两次新密码即可。</p>

            <form className="auth-form" onSubmit={handleSaveNewPassword}>
              <label className="field">
                <span className="field-label">新密码</span>
                <div className="input-shell">
                  <span className="input-icon" aria-hidden="true">#</span>
                  <input
                    type="password"
                    placeholder="至少 8 个字符"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    autoComplete="new-password"
                    disabled={savingPassword}
                  />
                </div>
              </label>

              <label className="field">
                <span className="field-label">再输入一次</span>
                <div className="input-shell">
                  <span className="input-icon" aria-hidden="true">#</span>
                  <input
                    type="password"
                    placeholder="确认新密码"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    disabled={savingPassword}
                  />
                </div>
              </label>

              <button type="submit" className="primary" disabled={savingPassword}>
                {savingPassword ? '正在保存…' : '保存新密码'}
              </button>
            </form>
          </>
        ) : (
          <>
            <h1 className="ui-title">欢迎回来</h1>
            <p className="subtitle">这里是 Veyr 的入口。用你的邮箱和密码回来。</p>

            <form className="auth-form" onSubmit={handleLogin}>
              <label className="field">
                <span className="field-label">邮箱地址</span>
                <div className="input-shell">
                  <span className="input-icon" aria-hidden="true">@</span>
                  <input
                    type="email"
                    placeholder="输入你的邮箱"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="username"
                    inputMode="email"
                    disabled={loggingIn || sendingReset}
                  />
                </div>
              </label>

              <label className="field">
                <span className="field-label">密码</span>
                <div className="input-shell">
                  <span className="input-icon" aria-hidden="true">#</span>
                  <input
                    type="password"
                    placeholder="输入你的密码"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                    disabled={loggingIn || sendingReset}
                  />
                </div>
              </label>

              <button type="submit" className="primary" disabled={loggingIn || sendingReset}>
                {loggingIn ? '正在开门…' : '进入 Veyr'}
              </button>

              <button
                type="button"
                className="ghost"
                onClick={() => void handleForgotPassword()}
                disabled={loggingIn || sendingReset}
              >
                {sendingReset ? '正在发送重置邮件…' : '忘记密码？'}
              </button>
            </form>
          </>
        )}

        {status ? <p className="status">{status}</p> : null}
        {error ? <p className="error">{error}</p> : null}
        <div className="divider" />
        {user && !recoveryMode ? (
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
        ) : !recoveryMode ? (
          <p className="hint">登录状态会保存在这个浏览器里。忘记密码时可以通过邮箱重置。</p>
        ) : null}
      </div>
    </div>
  )
}

export default AuthPage
