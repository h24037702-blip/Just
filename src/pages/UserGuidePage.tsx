import { useNavigate } from 'react-router-dom'
import MarkdownRenderer from '../components/MarkdownRenderer'
import guide from '../content/VEYR_FRONTEND_GUIDE.md?raw'
import './UserGuidePage.css'

const UserGuidePage = () => {
  const navigate = useNavigate()
  return (
    <main className="veyr-guide-page">
      <header className="veyr-guide-header">
        <button type="button" className="veyr-guide-back" onClick={() => navigate('/')}>←</button>
        <div>
          <h1>📖 使用手册</h1>
          <p>忘了功能放哪、下一步该点什么，就从这里查。</p>
        </div>
      </header>
      <section className="veyr-guide-card">
        <MarkdownRenderer content={guide} />
      </section>
    </main>
  )
}

export default UserGuidePage
