import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MarkdownRenderer from '../components/MarkdownRenderer'
import guide from '../content/VEYR_FRONTEND_GUIDE.md?raw'
import './UserGuidePage.css'

const GUIDE_PAGE_STORAGE_KEY = 'veyr.user-guide.page.v1'

type GuidePage = {
  title: string
  content: string
}

const buildGuidePages = (source: string): GuidePage[] => {
  const chunks = source
    .split(/\n(?=##\s+)/u)
    .map((chunk) => chunk.trim())
    .filter(Boolean)

  return chunks.map((content, index) => {
    const heading = content.match(/^##\s+(.+)$/mu)?.[1]?.trim()
    return {
      title: heading || (index === 0 ? '开始' : `第 ${index + 1} 页`),
      content,
    }
  })
}

const readSavedPage = (pageCount: number) => {
  if (typeof window === 'undefined') return 0
  const parsed = Number.parseInt(window.localStorage.getItem(GUIDE_PAGE_STORAGE_KEY) ?? '0', 10)
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), Math.max(0, pageCount - 1)) : 0
}

const UserGuidePage = () => {
  const navigate = useNavigate()
  const pages = useMemo(() => buildGuidePages(guide), [])
  const [pageIndex, setPageIndex] = useState(() => readSavedPage(pages.length))
  const currentPage = pages[pageIndex] ?? pages[0]

  useEffect(() => {
    window.localStorage.setItem(GUIDE_PAGE_STORAGE_KEY, String(pageIndex))
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [pageIndex])

  const goToPage = (next: number) => {
    setPageIndex(Math.min(Math.max(next, 0), pages.length - 1))
  }

  return (
    <main className="veyr-guide-page">
      <header className="veyr-guide-header">
        <button type="button" className="veyr-guide-back" onClick={() => navigate('/')}>←</button>
        <div>
          <h1>📖 使用手册</h1>
          <p>忘了功能放哪、下一步该点什么，就从这里查。手册按章节分页，回来会停在上次那一页。</p>
        </div>
      </header>

      <nav className="veyr-guide-pager" aria-label="使用手册分页">
        <button type="button" onClick={() => goToPage(pageIndex - 1)} disabled={pageIndex <= 0}>← 上一页</button>
        <label>
          <span>第 {pageIndex + 1} / {pages.length} 页</span>
          <select value={pageIndex} onChange={(event) => goToPage(Number(event.target.value))}>
            {pages.map((page, index) => (
              <option key={`${index}-${page.title}`} value={index}>{page.title}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => goToPage(pageIndex + 1)} disabled={pageIndex >= pages.length - 1}>下一页 →</button>
      </nav>

      <section className="veyr-guide-card" aria-label={currentPage?.title ?? '使用手册'}>
        <MarkdownRenderer content={currentPage?.content ?? guide} />
      </section>

      <footer className="veyr-guide-footer">
        <button type="button" onClick={() => goToPage(pageIndex - 1)} disabled={pageIndex <= 0}>← 上一页</button>
        <span>{currentPage?.title ?? '使用手册'}</span>
        <button type="button" onClick={() => goToPage(pageIndex + 1)} disabled={pageIndex >= pages.length - 1}>下一页 →</button>
      </footer>
    </main>
  )
}

export default UserGuidePage
