import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ConfirmDialog from '../components/ConfirmDialog'
import {
  clearWeReadCompanionBooks,
  deleteWeReadCompanionBooks,
  listWeReadCompanionBooks,
  mergeWeReadCompanionBooks,
  syncWeReadCompanionShelf,
  type WeReadCompanionBook,
} from '../storage/weReadCompanion'
import './WalletPage.css'

const formatTime = (value: string | null) => {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { hour12: false })
}

const WalletPage = () => {
  const navigate = useNavigate()
  const [books, setBooks] = useState<WeReadCompanionBook[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'delete'|'clear'|'merge'|null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setBooks(await listWeReadCompanionBooks())
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '读取陪读记录失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  const selectedBooks = useMemo(
    () => selected.map((id) => books.find((book) => book.bookId === id)).filter((book): book is WeReadCompanionBook => Boolean(book)),
    [books, selected],
  )

  const toggle = (bookId: string) => setSelected((current) =>
    current.includes(bookId) ? current.filter((id) => id !== bookId) : [...current, bookId],
  )

  const syncShelf = async () => {
    setWorking(true); setNotice(null); setError(null)
    try {
      const result = await syncWeReadCompanionShelf()
      setNotice(`已同步 ${result.synced} 条书架索引；没有复制划线、想法或书评正文。`)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '同步失败')
    } finally { setWorking(false) }
  }

  const runConfirmed = async () => {
    if (!confirm) return
    setWorking(true); setError(null)
    try {
      if (confirm === 'delete') await deleteWeReadCompanionBooks(selected)
      if (confirm === 'clear') await clearWeReadCompanionBooks()
      if (confirm === 'merge' && selectedBooks.length === 2) {
        await mergeWeReadCompanionBooks(selectedBooks[0].bookId, selectedBooks[1].bookId)
      }
      setSelected([])
      setNotice(confirm === 'merge' ? '两条本地陪读记录已合并；微信读书原始内容没有改动。' : '本地陪读记录已清理；微信读书原始内容没有改动。')
      setConfirm(null)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败')
    } finally { setWorking(false) }
  }

  return (
    <main className="wallet-page reading-companion-page">
      <header className="wallet-header">
        <button type="button" className="ghost wallet-back-btn" onClick={() => navigate(-1)}>← 返回</button>
        <div className="wallet-title-wrap">
          <p className="wallet-kicker">VEYR · WEREAD</p>
          <h1 className="ui-title">📚 陪读</h1>
          <p className="field-hint">这里只保存轻量书籍索引和 Veyr 陪读状态。划线、想法、书评正文仍留在微信读书，需要时再读。</p>
        </div>
      </header>

      <section className="wallet-balance reading-companion-summary">
        <article className="wallet-balance-card"><p>本地记录</p><strong>{books.length}</strong></article>
        <article className="wallet-balance-card"><p>有共同讨论</p><strong>{books.filter((book) => book.discussionCount > 0).length}</strong></article>
        <article className="wallet-balance-card"><p>本地正文</p><strong>0</strong></article>
      </section>

      <div className="reading-companion-actions">
        <button type="button" className="primary" disabled={working} onClick={() => void syncShelf()}>{working ? '处理中…' : '同步书架索引'}</button>
        <button type="button" className="ghost" disabled={selected.length === 0 || working} onClick={() => setConfirm('delete')}>删除所选</button>
        <button type="button" className="ghost" disabled={selected.length !== 2 || working} onClick={() => setConfirm('merge')}>合并两条</button>
        <button type="button" className="ghost" disabled={books.length === 0 || working} onClick={() => setConfirm('clear')}>清空本地陪读记录</button>
      </div>

      {notice ? <p className="wallet-notice">{notice}</p> : null}
      {error ? <p className="wallet-error">{error}</p> : null}
      {loading ? <p className="wallet-empty">读取中…</p> : null}

      {!loading && books.length === 0 ? (
        <section className="wallet-wish-list"><p className="wallet-empty">还没有本地陪读记录。同步一次书架索引即可建立轻量目录。</p></section>
      ) : (
        <section className="reading-companion-list" aria-label="微信读书陪读记录">
          {books.map((book) => (
            <label key={book.bookId} className="reading-companion-row">
              <input type="checkbox" checked={selected.includes(book.bookId)} onChange={() => toggle(book.bookId)} />
              <div className="reading-companion-main">
                <strong>{book.title || book.bookId}</strong>
                <span>{book.author || '作者未知'} · {book.kind === 'album' ? '有声' : '电子书'}</span>
                <small>最近检查：{formatTime(book.lastCheckedAt)} · 进度：{book.lastProgress == null ? '—' : `${book.lastProgress}%`} · 讨论索引：{book.discussionCount}</small>
              </div>
            </label>
          ))}
        </section>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'merge' ? '合并这两条陪读记录？' : confirm === 'clear' ? '清空全部本地陪读记录？' : '删除所选陪读记录？'}
        description={confirm === 'merge'
          ? '第一条会并入第二条；较新的进度/检查状态和讨论索引会保留。微信读书里的书、划线、想法、书评都不会改变。'
          : '只删除 Veyr 本地的陪读状态。微信读书里的书、划线、想法、书评都不会改变。'}
        confirmLabel={working ? '处理中…' : confirm === 'merge' ? '合并' : '删除'}
        cancelLabel="取消"
        onCancel={() => setConfirm(null)}
        onConfirm={() => { if (!working) void runConfirmed() }}
      />
    </main>
  )
}

export default WalletPage
