import { useState, type FormEvent } from 'react'
import { supabase } from '../supabase/client'

export default function AuthPage(_props: { user?: unknown }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage('')

    if (!supabase) {
      setErrorMessage('Supabase 还没有配置好。')
      return
    }

    const normalizedEmail = email.trim()

    if (!normalizedEmail || !password) {
      setErrorMessage('请填写邮箱和密码。')
      return
    }

    setLoading(true)

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      })

      if (error) {
        if (
          error.message.toLowerCase().includes('invalid login credentials') ||
          error.message.toLowerCase().includes('invalid credentials')
        ) {
          setErrorMessage('邮箱或密码不对。')
        } else if (
          error.message.toLowerCase().includes('email not confirmed')
        ) {
          setErrorMessage('这个账号的邮箱还没有确认。')
        } else {
          setErrorMessage(error.message)
        }
        return
      }

      window.location.replace('/')
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : '登录时发生了未知错误。',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        background:
          'linear-gradient(180deg, #fff7fa 0%, #fffaf4 48%, #f8f5ff 100%)',
        color: '#3f3540',
      }}
    >
      <section
        style={{
          width: '100%',
          maxWidth: '420px',
          padding: '32px 28px',
          borderRadius: '24px',
          background: 'rgba(255,255,255,0.94)',
          boxShadow: '0 18px 50px rgba(83, 57, 72, 0.12)',
          border: '1px solid rgba(90, 67, 80, 0.09)',
        }}
      >
        <div
          style={{
            fontSize: '42px',
            textAlign: 'center',
            marginBottom: '8px',
          }}
          aria-hidden="true"
        >
          🐹
        </div>

        <h1
          style={{
            margin: 0,
            textAlign: 'center',
            fontSize: '28px',
            lineHeight: 1.3,
          }}
        >
          欢迎来到 Veyr Nest
        </h1>

        <p
          style={{
            margin: '10px 0 26px',
            textAlign: 'center',
            color: '#766b72',
            lineHeight: 1.6,
          }}
        >
          用自己的邮箱和密码解锁小窝。
          <br />
          登录一次后，浏览器会保存登录状态。
        </p>

        <form
          onSubmit={handleLogin}
          style={{
            display: 'grid',
            gap: '16px',
          }}
        >
          <label
            style={{
              display: 'grid',
              gap: '7px',
              fontSize: '14px',
              fontWeight: 600,
            }}
          >
            邮箱
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              inputMode="email"
              placeholder="你的邮箱"
              disabled={loading}
              style={{
                boxSizing: 'border-box',
                width: '100%',
                minHeight: '48px',
                padding: '0 14px',
                borderRadius: '14px',
                border: '1px solid #d8cfd4',
                background: '#fff',
                color: '#332b30',
                fontSize: '16px',
                outline: 'none',
              }}
            />
          </label>

          <label
            style={{
              display: 'grid',
              gap: '7px',
              fontSize: '14px',
              fontWeight: 600,
            }}
          >
            密码
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              placeholder="你的密码"
              disabled={loading}
              style={{
                boxSizing: 'border-box',
                width: '100%',
                minHeight: '48px',
                padding: '0 14px',
                borderRadius: '14px',
                border: '1px solid #d8cfd4',
                background: '#fff',
                color: '#332b30',
                fontSize: '16px',
                outline: 'none',
              }}
            />
          </label>

          {errorMessage && (
            <div
              role="alert"
              style={{
                padding: '11px 13px',
                borderRadius: '12px',
                background: '#fff0f2',
                color: '#a33a4a',
                fontSize: '14px',
                lineHeight: 1.5,
              }}
            >
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              minHeight: '50px',
              marginTop: '4px',
              border: 0,
              borderRadius: '15px',
              background: loading ? '#c7bfc4' : '#503f49',
              color: '#fff',
              fontSize: '16px',
              fontWeight: 700,
              cursor: loading ? 'default' : 'pointer',
            }}
          >
            {loading ? '正在开门……' : '进入小窝'}
          </button>
        </form>

        <p
          style={{
            margin: '20px 0 0',
            textAlign: 'center',
            color: '#94888f',
            fontSize: '12px',
            lineHeight: 1.6,
          }}
        >
          不发送验证码 · 不发送 Magic Link · 不跳转邮件浏览器
        </p>
      </section>
    </main>
  )
}
