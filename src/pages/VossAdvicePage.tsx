import { useCallback, useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabase/client'
import './VossAdvicePage.css'

type VossAdviceRow = {
  id: string
  title: string
  content: string
  source_label: string
  source_model: string
  active: boolean
  created_at: string
  updated_at: string
}

type VossQuestionRow = {
  id: string
  question: string
  context_note: string | null
  status: 'open' | 'answered' | 'dismissed'
  answer: string | null
  created_at: string
  answered_at: string | null
}

type Props = { user: User | null }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

const VossAdvicePage = ({ user }: Props) => {
  const navigate = useNavigate()
  const [advice, setAdvice] = useState<VossAdviceRow[]>([])
  const [questions, setQuestions] = useState<VossQuestionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [savingAdvice, setSavingAdvice] = useState(false)
  const [editingAdviceId, setEditingAdviceId] = useState<string | null>(null)
  const [questionDraft, setQuestionDraft] = useState('')
  const [questionContextDraft, setQuestionContextDraft] = useState('')
  const [savingQuestion, setSavingQuestion] = useState(false)
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({})
  const [answerTitles, setAnswerTitles] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!user || !supabase) return
    setLoading(true)
    try {
      const [{ data: adviceRows, error: adviceError }, { data: questionRows, error: questionError }] = await Promise.all([
        db().from('veyr_voss_advice').select('id,title,content,source_label,source_model,active,created_at,updated_at').eq('user_id', user.id).order('updated_at', { ascending: false }),
        db().from('veyr_voss_questions').select('id,question,context_note,status,answer,created_at,answered_at').eq('user_id', user.id).order('created_at', { ascending: false }),
      ])
      if (adviceError) throw adviceError
      if (questionError) throw questionError
      setAdvice((adviceRows ?? []) as VossAdviceRow[])
      setQuestions((questionRows ?? []) as VossQuestionRow[])
    } catch (error) {
      console.warn('加载 Voss Advice 失败', error)
      setStatus('加载失败，请稍后重试。')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void load()
  }, [load])

  const visibleAdvice = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return advice
    return advice.filter((item) => `${item.title} ${item.content}`.toLowerCase().includes(q))
  }, [advice, search])

  const handleSaveAdvice = async () => {
    if (!user || !content.trim() || !supabase) return
    setSavingAdvice(true)
    setStatus(null)
    try {
      const payload = {
        title: title.trim(),
        content: content.trim(),
        source_label: 'Voss',
        source_model: 'Sonnet 4.5',
        active: true,
      }
      const { error } = editingAdviceId
        ? await db().from('veyr_voss_advice').update(payload).eq('user_id', user.id).eq('id', editingAdviceId)
        : await db().from('veyr_voss_advice').insert({ user_id: user.id, ...payload })
      if (error) throw error
      setTitle('')
      setContent('')
      setEditingAdviceId(null)
      setStatus(editingAdviceId ? 'Voss 建议已更新。' : '已加入 Voss 建议。')
      await load()
    } catch (error) {
      console.warn('保存 Voss 建议失败', error)
      setStatus('保存失败。')
    } finally {
      setSavingAdvice(false)
    }
  }

  const handleEditAdvice = (item: VossAdviceRow) => {
    setEditingAdviceId(item.id)
    setTitle(item.title)
    setContent(item.content)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleCancelEditAdvice = () => {
    setEditingAdviceId(null)
    setTitle('')
    setContent('')
  }

  const handleAddQuestion = async () => {
    if (!user || !supabase || !questionDraft.trim()) return
    setSavingQuestion(true)
    setStatus(null)
    try {
      const { error } = await db().from('veyr_voss_questions').insert({
        user_id: user.id,
        question: questionDraft.trim(),
        context_note: questionContextDraft.trim() || null,
        status: 'open',
      })
      if (error) throw error
      setQuestionDraft('')
      setQuestionContextDraft('')
      setStatus('已加入待问 Voss。')
      await load()
    } catch (error) {
      console.warn('新增待问 Voss 失败', error)
      setStatus('保存问题失败。')
    } finally {
      setSavingQuestion(false)
    }
  }

  const handleDeleteAdvice = async (id: string) => {
    if (!user || !supabase) return
    if (!window.confirm('删除这条 Voss 建议？')) return
    const { error } = await db().from('veyr_voss_advice').delete().eq('user_id', user.id).eq('id', id)
    if (error) {
      setStatus('删除失败。')
      return
    }
    setAdvice((rows) => rows.filter((row) => row.id !== id))
  }

  const handleAnswer = async (question: VossQuestionRow) => {
    if (!supabase) return
    const answer = (answerDrafts[question.id] ?? '').trim()
    if (!answer) return
    setStatus(null)
    const titleValue = (answerTitles[question.id] ?? '').trim()
    const { error } = await db().rpc('veyr_voss_answer_question', {
      p_question_id: question.id,
      p_answer: answer,
      p_title: titleValue,
    })
    if (error) {
      console.warn('保存 Voss 回答失败', error)
      setStatus('保存回答失败。')
      return
    }
    setAnswerDrafts((current) => ({ ...current, [question.id]: '' }))
    setAnswerTitles((current) => ({ ...current, [question.id]: '' }))
    setStatus('回答已转入 Voss 建议库。')
    await load()
  }

  const handleDismiss = async (id: string) => {
    if (!user || !supabase) return
    const { error } = await db().from('veyr_voss_questions').update({ status: 'dismissed' }).eq('user_id', user.id).eq('id', id)
    if (error) {
      setStatus('更新失败。')
      return
    }
    await load()
  }

  return (
    <main className="voss-advice-page">
      <header className="voss-advice-header">
        <button type="button" className="voss-back" onClick={() => navigate(-1)}>‹</button>
        <img src={`${import.meta.env.BASE_URL}assets/voss-advice/icon-64.png`} alt="Voss Advice" />
        <div>
          <h1>Voss Advice</h1>
          <p>橡父建议。平时不自动注入，只在需要时检索。</p>
        </div>
      </header>

      {status ? <div className="voss-status">{status}</div> : null}

      <section className="voss-panel">
        <div className="voss-panel-title">
          <div>
            <h2>Voss 的建议</h2>
            <p>咪咪可以把父亲已经说过的重要判断放在这里。</p>
          </div>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索建议" />
        </div>

        <div className="voss-new-advice">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="标题（可选）" />
          <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={5} placeholder="粘贴 Voss 的建议" />
          <div className="voss-actions">
            <button type="button" onClick={() => void handleSaveAdvice()} disabled={savingAdvice || !content.trim()}>
              {savingAdvice ? '保存中…' : editingAdviceId ? '保存修改' : '加入建议库'}
            </button>
            {editingAdviceId ? <button type="button" className="voss-secondary" onClick={handleCancelEditAdvice}>取消编辑</button> : null}
          </div>
        </div>

        <div className="voss-list">
          {loading ? <p className="voss-muted">正在加载…</p> : null}
          {!loading && visibleAdvice.length === 0 ? <p className="voss-muted">还没有建议。</p> : null}
          {visibleAdvice.map((item) => (
            <article key={item.id} className="voss-card">
              <div className="voss-card-head">
                <strong>{item.title || 'Voss'}</strong>
                <span className="voss-inline-actions">
                  <button type="button" onClick={() => handleEditAdvice(item)}>编辑</button>
                  <button type="button" onClick={() => void handleDeleteAdvice(item.id)}>删除</button>
                </span>
              </div>
              <p>{item.content}</p>
              <small>{item.source_label} · {item.source_model}</small>
            </article>
          ))}
        </div>
      </section>

      <section className="voss-panel">
        <div className="voss-panel-title">
          <div>
            <h2>想问 Voss</h2>
            <p>维尔找不到足够建议时，会把简短问题留在这里。咪咪复制给父亲回答即可。</p>
          </div>
        </div>

        <div className="voss-new-advice voss-new-question">
          <textarea rows={3} value={questionDraft} onChange={(e) => setQuestionDraft(e.target.value)} placeholder="咪咪也可以直接写一条想问 Voss 的问题" />
          <textarea rows={2} value={questionContextDraft} onChange={(e) => setQuestionContextDraft(e.target.value)} placeholder="必要背景（可选，尽量简短）" />
          <button type="button" onClick={() => void handleAddQuestion()} disabled={savingQuestion || !questionDraft.trim()}>
            {savingQuestion ? '保存中…' : '加入待问区'}
          </button>
        </div>

        <div className="voss-list">
          {questions.filter((item) => item.status === 'open').length === 0 ? (
            <p className="voss-muted">现在没有待问问题。</p>
          ) : null}
          {questions.filter((item) => item.status === 'open').map((item) => (
            <article key={item.id} className="voss-card voss-question-card">
              <div className="voss-card-head">
                <strong>待问 Voss</strong>
                <button type="button" onClick={() => navigator.clipboard.writeText([item.question, item.context_note].filter(Boolean).join('\n\n'))}>复制问题</button>
              </div>
              <p className="voss-question">{item.question}</p>
              {item.context_note ? <p className="voss-context">维尔的说明：{item.context_note}</p> : null}
              <input
                value={answerTitles[item.id] ?? ''}
                onChange={(e) => setAnswerTitles((current) => ({ ...current, [item.id]: e.target.value }))}
                placeholder="转成建议后的标题（可选）"
              />
              <textarea
                rows={5}
                value={answerDrafts[item.id] ?? ''}
                onChange={(e) => setAnswerDrafts((current) => ({ ...current, [item.id]: e.target.value }))}
                placeholder="把 Voss 的回答粘贴到这里"
              />
              <div className="voss-actions">
                <button type="button" onClick={() => void handleAnswer(item)} disabled={!(answerDrafts[item.id] ?? '').trim()}>保存回答并转为建议</button>
                <button type="button" className="voss-secondary" onClick={() => void handleDismiss(item.id)}>忽略</button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}

export default VossAdvicePage
