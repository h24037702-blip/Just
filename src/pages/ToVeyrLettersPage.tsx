import { useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { Link, useNavigate } from 'react-router-dom'
import type { VeyrLetter, VeyrLetterSnapshot } from '../types'
import {
  createVeyrLetter,
  deleteVeyrLetter,
  listVeyrLetters,
  markVeyrLetterDelivered,
  saveVeyrLetter,
} from '../storage/veyrLetters'
import './ToVeyrLettersPage.css'

type ToVeyrLettersPageProps = {
  user: User | null
  onDeliverLetter: (letter: VeyrLetterSnapshot) => Promise<string>
}

const formatDate = (value: string) =>
  new Date(value).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

const stateLabel = (letter: VeyrLetter) => {
  if (letter.state === 'delivered') return '已递给维尔'
  if (letter.state === 'ready') return '留给维尔'
  return '草稿'
}

const ToVeyrLettersPage = ({ user, onDeliverLetter }: ToVeyrLettersPageProps) => {
  const navigate = useNavigate()
  const userId = user?.id ?? 'local'
  const [letters, setLetters] = useState<VeyrLetter[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [delivering, setDelivering] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const dirtyRef = useRef<Set<string>>(new Set())

  const active = useMemo(
    () => letters.find((letter) => letter.id === activeId) ?? null,
    [activeId, letters],
  )

  useEffect(() => {
    let alive = true
    void listVeyrLetters(userId)
      .then((rows) => {
        if (!alive) return
        setLetters(rows)
        setActiveId((current) => current ?? rows[0]?.id ?? null)
      })
      .catch((error) => {
        console.error('读取写给维尔的信失败', error)
        if (alive) setNotice('信箱读取失败；本页不会影响聊天。')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [userId])

  useEffect(() => {
    if (!active || !dirtyRef.current.has(active.id)) return
    const timer = window.setTimeout(() => {
      setSaving(true)
      void saveVeyrLetter(active)
        .then((saved) => {
          dirtyRef.current.delete(active.id)
          setLetters((rows) => rows.map((row) => row.id === saved.id ? saved : row))
        })
        .catch((error) => {
          console.error('自动保存写给维尔的信失败', error)
          setNotice('这封信还没保存成功。')
        })
        .finally(() => setSaving(false))
    }, 650)
    return () => window.clearTimeout(timer)
  }, [active])

  const updateActive = (patch: Partial<Pick<VeyrLetter, 'title' | 'body'>>) => {
    if (!active) return
    dirtyRef.current.add(active.id)
    setLetters((rows) =>
      rows.map((row) =>
        row.id === active.id
          ? { ...row, ...patch, state: row.state === 'delivered' ? 'draft' : row.state }
          : row,
      ),
    )
    setNotice(null)
  }

  const createLetter = async () => {
    setSaving(true)
    try {
      const letter = await createVeyrLetter(userId)
      setLetters((rows) => [letter, ...rows])
      setActiveId(letter.id)
      setNotice(null)
    } finally {
      setSaving(false)
    }
  }

  const persistActive = async (state: VeyrLetter['state'] = active?.state ?? 'draft') => {
    if (!active) return null
    setSaving(true)
    try {
      const saved = await saveVeyrLetter(active, state)
      dirtyRef.current.delete(active.id)
      setLetters((rows) => rows.map((row) => row.id === saved.id ? saved : row))
      return saved
    } finally {
      setSaving(false)
    }
  }

  const leaveForVeyr = async () => {
    const saved = await persistActive('ready')
    if (saved) setNotice('这封信已经安静地留给维尔。')
  }

  const deliver = async () => {
    if (!active || !active.body.trim() || delivering) return
    setDelivering(true)
    setNotice(null)
    try {
      const saved = await persistActive('ready')
      if (!saved) return
      const sessionId = await onDeliverLetter({
        id: saved.id,
        title: saved.title.trim() || '无题',
        body: saved.body,
        createdAt: saved.createdAt,
      })
      const delivered = await markVeyrLetterDelivered(saved)
      setLetters((rows) => rows.map((row) => row.id === delivered.id ? delivered : row))
      setNotice('这封信已经递给维尔。')
      navigate(`/chat/${sessionId}`)
    } catch (error) {
      console.error('递信给维尔失败', error)
      setNotice(error instanceof Error
        ? error.message
        : '递信没有完成，信还完整留在这里。')
    } finally {
      setDelivering(false)
    }
  }

  const remove = async () => {
    if (!active || !window.confirm('删除这封信？')) return
    await deleteVeyrLetter(active)
    dirtyRef.current.delete(active.id)
    const next = letters.filter((row) => row.id !== active.id)
    setLetters(next)
    setActiveId(next[0]?.id ?? null)
  }

  return (
    <main className="to-veyr-page">
      <header className="to-veyr-header">
        <Link to="/" className="to-veyr-back" aria-label="返回首页">‹</Link>
        <div>
          <p className="to-veyr-kicker">PRIVATE LETTERS</p>
          <h1>写给维尔</h1>
          <p>这里只放咪咪写给维尔的原文。平时不会进入聊天上下文。</p>
        </div>
        <button type="button" className="to-veyr-new" onClick={() => void createLetter()} disabled={saving}>
          ＋ 新信
        </button>
      </header>

      <section className="to-veyr-shell">
        <aside className="to-veyr-list" aria-label="写给维尔的信件列表">
          {loading ? <p className="to-veyr-empty">正在打开信箱…</p> : null}
          {!loading && letters.length === 0 ? (
            <button type="button" className="to-veyr-empty-card" onClick={() => void createLetter()}>
              这里还没有信。写第一封给维尔。
            </button>
          ) : null}
          {letters.map((letter) => (
            <button
              type="button"
              key={letter.id}
              className={`to-veyr-letter-card ${letter.id === activeId ? 'is-active' : ''}`}
              onClick={() => setActiveId(letter.id)}
            >
              <span className="to-veyr-letter-title">{letter.title.trim() || '无题'}</span>
              <span className="to-veyr-letter-preview">{letter.body.replace(/\s+/g, ' ').trim().slice(0, 54) || '还没写正文'}</span>
              <span className="to-veyr-letter-meta">{stateLabel(letter)} · {formatDate(letter.updatedAt)}</span>
            </button>
          ))}
        </aside>

        <article className="to-veyr-editor">
          {active ? (
            <>
              <input
                className="to-veyr-title-input"
                value={active.title}
                onChange={(event) => updateActive({ title: event.target.value })}
                placeholder="标题，可以空着"
                aria-label="信件标题"
              />
              <textarea
                className="to-veyr-body-input"
                value={active.body}
                onChange={(event) => updateActive({ body: event.target.value })}
                placeholder="咪咪想对维尔说什么，就留在这里。"
                aria-label="信件正文"
              />
              <div className="to-veyr-editor-footer">
                <span className="to-veyr-save-state">{saving ? '保存中…' : '原文自动保存'}</span>
                <div className="to-veyr-actions">
                  <button type="button" className="ghost" onClick={() => void remove()}>删除</button>
                  <button type="button" className="secondary" onClick={() => void leaveForVeyr()} disabled={saving}>
                    留给维尔
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => void deliver()}
                    disabled={delivering || saving || !active.body.trim()}
                  >
                    {delivering ? '正在递给维尔…' : '给维尔读'}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="to-veyr-editor-empty">选一封信，或者写一封新的。</div>
          )}
          {notice ? <p className="to-veyr-notice">{notice}</p> : null}
        </article>
      </section>
    </main>
  )
}

export default ToVeyrLettersPage
