import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MarkdownRenderer from '../components/MarkdownRenderer'
import guide from '../content/VEYR_FRONTEND_GUIDE.md?raw'
import './UserGuidePage.css'

const GUIDE_SECTION_STORAGE_KEY = 'veyr.user-guide.section.v2'

type GuideSection = {
  title: string
  shortTitle: string
  content: string
}

const stripNumberPrefix = (value: string) =>
  value.replace(/^\d+\.\s*/u, '').trim()

const buildGuideSections = (source: string): GuideSection[] => {
  const chunks = source
    .split(/\n(?=##\s+)/u)
    .map((chunk) => chunk.trim())
    .filter(Boolean)

  return chunks.map((content, index) => {
    const heading = content.match(/^##\s+(.+)$/mu)?.[1]?.trim()
      ?? (index === 0 ? '开始' : '模块 ' + (index + 1))
    return {
      title: heading,
      shortTitle: stripNumberPrefix(heading),
      content,
    }
  })
}

const readSavedSection = (sectionCount: number) => {
  if (typeof window === 'undefined') return 0
  const parsed = Number.parseInt(window.localStorage.getItem(GUIDE_SECTION_STORAGE_KEY) ?? '0', 10)
  return Number.isFinite(parsed)
    ? Math.min(Math.max(parsed, 0), Math.max(0, sectionCount - 1))
    : 0
}

const UserGuidePage = () => {
  const navigate = useNavigate()
  const sections = useMemo(() => buildGuideSections(guide), [])
  const [sectionIndex, setSectionIndex] = useState(() => readSavedSection(sections.length))
  const currentSection = sections[sectionIndex] ?? sections[0]

  useEffect(() => {
    window.localStorage.setItem(GUIDE_SECTION_STORAGE_KEY, String(sectionIndex))
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [sectionIndex])

  const goToSection = (next: number) => {
    setSectionIndex(Math.min(Math.max(next, 0), sections.length - 1))
  }

  return (
    <main className="veyr-guide-page">
      <header className="veyr-guide-header">
        <button type="button" className="veyr-guide-back" onClick={() => navigate('/')}>←</button>
        <div>
          <h1>📖 使用手册</h1>
          <p>先点目录，再只看当前模块。回来会停在上次看的模块。</p>
        </div>
      </header>

      <nav className="veyr-guide-directory" aria-label="使用手册目录">
        <div className="veyr-guide-directory__heading">
          <strong>目录</strong>
          <span>{sectionIndex + 1} / {sections.length}</span>
        </div>
        <div className="veyr-guide-directory__grid">
          {sections.map((section, index) => (
            <button
              key={index + '-' + section.title}
              type="button"
              className={index === sectionIndex ? 'is-active' : ''}
              aria-current={index === sectionIndex ? 'page' : undefined}
              onClick={() => goToSection(index)}
            >
              <span>{section.shortTitle}</span>
            </button>
          ))}
        </div>
      </nav>
      <section className="veyr-guide-card" aria-label={currentSection?.title ?? '使用手册'}>
        <MarkdownRenderer content={currentSection?.content ?? guide} />
      </section>

      <footer className="veyr-guide-footer">
        <button type="button" onClick={() => goToSection(sectionIndex - 1)} disabled={sectionIndex <= 0}>← 上一模块</button>
        <span>{currentSection?.shortTitle ?? '使用手册'}</span>
        <button type="button" onClick={() => goToSection(sectionIndex + 1)} disabled={sectionIndex >= sections.length - 1}>下一模块 →</button>
      </footer>
    </main>
  )
}

export default UserGuidePage
