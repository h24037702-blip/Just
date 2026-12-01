import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ExtractMessageInput, MemoryEntry, MemoryStatus } from '../types'
import {
  confirmMemory,
  createMemory,
  discardMemory,
  importMemories,
  listMemories,
  updateMemory,
  type MemoryImportInput,
} from '../storage/supabaseSync'
import { invokeMemoryExtraction } from '../storage/memoryExtraction'
import { loadMemoryMergeEnabled, saveMemoryMergeEnabled } from '../storage/userSettings'
import { supabase } from '../supabase/client'
import './MemoryVaultPage.css'

type MemoryImportPreview = {
  fileName: string
  rows: MemoryImportInput[]
  invalid: number
  deleted: number
  explicitConfirmed: number
  explicitPending: number
  missingStatus: number
}

const readObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const extractMemoryImportItems = (root: unknown): unknown[] => {
  if (Array.isArray(root)) return root
  const object = readObject(root)
  if (!object) return []

  const directKeys = ['memoryEntries', 'memory_entries', 'memories', 'entries', 'saved_memories', 'savedMemories']
  for (const key of directKeys) {
    if (Array.isArray(object[key])) return object[key] as unknown[]
  }

  const data = readObject(object.data)
  if (data) {
    for (const key of directKeys) {
      if (Array.isArray(data[key])) return data[key] as unknown[]
    }
  }

  const combined: unknown[] = []
  if (Array.isArray(object.confirmed)) {
    combined.push(...object.confirmed.map((item) => ({ value: item, forcedStatus: 'confirmed' as const })))
  }
  if (Array.isArray(object.pending)) {
    combined.push(...object.pending.map((item) => ({ value: item, forcedStatus: 'pending' as const })))
  }
  return combined
}

const parseMemoryImportFile = async (file: File): Promise<MemoryImportPreview> => {
  const root = JSON.parse(await file.text()) as unknown
  const items = extractMemoryImportItems(root)
  const rows: MemoryImportInput[] = []
  let invalid = 0
  let deleted = 0
  let explicitConfirmed = 0
  let explicitPending = 0
  let missingStatus = 0

  items.forEach((raw) => {
    const wrapper = readObject(raw)
    const forcedStatus = wrapper?.forcedStatus === 'confirmed' || wrapper?.forcedStatus === 'pending'
      ? wrapper.forcedStatus
      : null
    const value = wrapper && 'forcedStatus' in wrapper && 'value' in wrapper ? wrapper.value : raw
    if (typeof value === 'string') {
      if (!value.trim()) { invalid += 1; return }
      if (forcedStatus === 'confirmed') explicitConfirmed += 1
      else if (forcedStatus === 'pending') explicitPending += 1
      else missingStatus += 1
      rows.push({ content: value, status: forcedStatus })
      return
    }

    const item = readObject(value)
    if (!item) { invalid += 1; return }
    if (item.is_deleted === true || item.isDeleted === true) { deleted += 1; return }
    const contentValue = item.content ?? item.text ?? item.memory
    if (typeof contentValue !== 'string' || !contentValue.trim()) { invalid += 1; return }
    const rawStatus = forcedStatus ?? item.status
    const status: MemoryStatus | null = rawStatus === 'confirmed' || rawStatus === 'pending' ? rawStatus : null
    if (status === 'confirmed') explicitConfirmed += 1
    else if (status === 'pending') explicitPending += 1
    else missingStatus += 1
    rows.push({
      content: contentValue,
      status,
      source: typeof item.source === 'string' ? item.source : null,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : typeof item.created_at === 'string' ? item.created_at : null,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : typeof item.updated_at === 'string' ? item.updated_at : null,
    })
  })

  if (items.length === 0) throw new Error('JSON 里没有找到可识别的 Memory 数组。')
  return { fileName: file.name, rows, invalid, deleted, explicitConfirmed, explicitPending, missingStatus }
}

const MemoryVaultPage = ({
  recentMessages,
  autoExtractEnabled,
  autoExtractCooldownMinutes,
  sessionId,
  onToggleAutoExtract,
  onSaveAutoExtractCooldownMinutes,
}: {
  recentMessages: ExtractMessageInput[]
  autoExtractEnabled: boolean
  autoExtractCooldownMinutes: number
  sessionId: string | null
  onToggleAutoExtract: (enabled: boolean) => Promise<void>
  onSaveAutoExtractCooldownMinutes: (minutes: number) => Promise<void>
}) => {
  const navigate = useNavigate()
  const [confirmed, setConfirmed] = useState<MemoryEntry[]>([])
  const [pending, setPending] = useState<MemoryEntry[]>([])
  const [newMemory, setNewMemory] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingDraft, setEditingDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [extracting, setExtracting] = useState(false)
  const [extractMessage, setExtractMessage] = useState<string | null>(null)
  const [mergeEnabled, setMergeEnabled] = useState(true)
  const [mergeSaving, setMergeSaving] = useState(false)
  const [autoExtractSaving, setAutoExtractSaving] = useState(false)
  const [cooldownInput, setCooldownInput] = useState(String(autoExtractCooldownMinutes))
  const [cooldownSaving, setCooldownSaving] = useState(false)
  const [importPreview, setImportPreview] = useState<MemoryImportPreview | null>(null)
  const [importDefaultStatus, setImportDefaultStatus] = useState<MemoryStatus>('pending')
  const [importing, setImporting] = useState(false)
  const [importNotice, setImportNotice] = useState<string | null>(null)

  useEffect(() => {
    setCooldownInput(String(autoExtractCooldownMinutes))
  }, [autoExtractCooldownMinutes])

  const loadMemories = useCallback(async () => {
    try {
      const [confirmedRows, pendingRows] = await Promise.all([
        listMemories('confirmed'),
        listMemories('pending'),
      ])
      setConfirmed(confirmedRows)
      setPending(pendingRows)
      setError(null)
    } catch (loadError) {
      console.warn('加载记忆失败', loadError)
      setError('加载记忆失败，请稍后重试')
    }
  }, [])

  useEffect(() => {
    void loadMemories()
  }, [loadMemories])

  useEffect(() => {
    if (!supabase) {
      return
    }
    const client = supabase
    let active = true
    const loadMergeEnabled = async () => {
      try {
        const {
          data: { user },
          error: userError,
        } = await client.auth.getUser()
        if (userError || !user || !active) {
          return
        }
        const enabled = await loadMemoryMergeEnabled(user.id)
        if (active) {
          setMergeEnabled(enabled)
        }
      } catch (loadError) {
        console.warn('读取归并设置失败', loadError)
      }
    }
    void loadMergeEnabled()
    return () => {
      active = false
    }
  }, [])

  const handleToggleMerge = async () => {
    if (!supabase || mergeSaving) {
      return
    }
    const client = supabase
    try {
      setMergeSaving(true)
      const {
        data: { user },
        error: userError,
      } = await client.auth.getUser()
      if (userError || !user) {
        throw userError ?? new Error('登录状态异常，请重新登录')
      }
      const nextEnabled = !mergeEnabled
      await saveMemoryMergeEnabled(user.id, nextEnabled)
      setMergeEnabled(nextEnabled)
    } catch (toggleError) {
      console.warn('保存归并设置失败', toggleError)
      setError('保存归并设置失败，请稍后重试')
    } finally {
      setMergeSaving(false)
    }
  }

  const handleMemoryImportFile = async (file: File | null) => {
    setImportNotice(null)
    setImportPreview(null)
    if (!file) return
    try {
      const preview = await parseMemoryImportFile(file)
      setImportPreview(preview)
      setError(null)
    } catch (importError) {
      console.warn('解析 Memory JSON 失败', importError)
      setError(importError instanceof Error ? importError.message : '解析 Memory JSON 失败')
    }
  }

  const handleImportMemories = async () => {
    if (!importPreview || importing) return
    setImporting(true)
    setImportNotice(null)
    setError(null)
    try {
      const result = await importMemories(importPreview.rows, importDefaultStatus)
      const vectorNote = result.confirmedChanged > 0
        ? '；' + result.confirmedChanged + ' 条 confirmed 已安排向量补建'
        : ''
      const firstIssue = result.issues[0]?.message?.trim() ?? ''
      const issueNote = result.failed > 0
        ? '；' + result.failed + ' 条失败' + (firstIssue ? '（首个错误：' + firstIssue + '）' : '')
        : ''
      const importLabel = result.failed > 0 && result.imported === 0 && result.upgraded === 0
        ? '导入失败'
        : result.failed > 0
          ? '部分导入完成'
          : '导入完成'
      setImportNotice(
        importLabel + '：新增 ' + result.imported
        + '，pending→confirmed ' + result.upgraded
        + '，跳过重复 ' + result.skipped
        + issueNote + vectorNote + '。',
      )
      if (result.failed > 0) {
        console.warn('[memory] JSON import row issues', result.issues)
      }
      if (result.failed > 0 && result.imported === 0 && result.upgraded === 0) {
        setError(firstIssue ? 'Memory 写入失败：' + firstIssue : 'Memory 写入失败，请查看控制台错误。')
      }
      await loadMemories()
    } catch (importError) {
      console.warn('导入 Memory JSON 失败', importError)
      setError(importError instanceof Error ? importError.message : '导入 Memory JSON 失败')
    } finally {
      setImporting(false)
    }
  }

  const handleCreate = async (status: 'confirmed' | 'pending' = 'confirmed') => {
    const trimmed = newMemory.trim()
    if (!trimmed) {
      return
    }
    setSaving(true)
    try {
      await createMemory(trimmed, status)
      setNewMemory('')
      await loadMemories()
    } catch (createError) {
      console.warn('创建记忆失败', createError)
      setError(status === 'pending' ? '创建候选记忆失败，请稍后重试' : '创建记忆失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleAutoExtract = async () => {
    if (autoExtractSaving) {
      return
    }
    try {
      setAutoExtractSaving(true)
      setError(null)
      await onToggleAutoExtract(!autoExtractEnabled)
    } catch (toggleError) {
      console.warn('保存自动抽取设置失败', toggleError)
      setError('保存自动抽取设置失败，请稍后重试')
    } finally {
      setAutoExtractSaving(false)
    }
  }

  const handleSaveCooldown = async () => {
    const parsed = Number.parseInt(cooldownInput, 10)
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 1440) {
      setError('自动抽取最短间隔需在 1 到 1440 分钟之间')
      return
    }
    try {
      setCooldownSaving(true)
      setError(null)
      await onSaveAutoExtractCooldownMinutes(parsed)
      setCooldownInput(String(parsed))
    } catch (saveError) {
      console.warn('保存自动抽取间隔失败', saveError)
      setError('保存自动抽取间隔失败，请稍后重试')
    } finally {
      setCooldownSaving(false)
    }
  }

  const handleSaveEdit = async (id: string) => {
    const trimmed = editingDraft.trim()
    if (!trimmed) {
      return
    }
    setSaving(true)
    try {
      await updateMemory(id, trimmed)
      setEditingId(null)
      setEditingDraft('')
      await loadMemories()
    } catch (updateError) {
      console.warn('更新记忆失败', updateError)
      setError('更新记忆失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  const handleConfirm = async (entry: MemoryEntry, editedContent?: string) => {
    setSaving(true)
    try {
      await confirmMemory(entry.id, editedContent)
      if (editingId === entry.id) {
        setEditingId(null)
        setEditingDraft('')
      }
      await loadMemories()
    } catch (confirmError) {
      console.warn('确认记忆失败', confirmError)
      setError('确认记忆失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  const handleDiscard = async (id: string) => {
    setSaving(true)
    try {
      await discardMemory(id)
      await loadMemories()
    } catch (discardError) {
      console.warn('删除记忆失败', discardError)
      setError('删除记忆失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  const handleExtractSuggestions = async () => {
    if (extracting) {
      return
    }
    setExtracting(true)
    setExtractMessage(null)
    setError(null)
    try {
      const result = await invokeMemoryExtraction(recentMessages, mergeEnabled, sessionId ?? undefined)
      const checkpointNote = result.taskCheckpoints.length > 0
        ? `；更新进度 ${result.taskCheckpoints.length} 条`
        : ''
      const mergeNote = result.mergeUsed ? '；复杂候选已调用模型归并' : '；普通重复由程序去重'
      setExtractMessage(`已抽取建议：新增 ${result.inserted} 条，跳过 ${result.skipped} 条${checkpointNote}${mergeNote}。`)
      await loadMemories()
    } catch (extractError) {
      console.warn('抽取建议失败', extractError)
      setError(extractError instanceof Error ? extractError.message : '抽取建议失败，请稍后重试')
    } finally {
      setExtracting(false)
    }
  }

  return (
    <div className="memory-page">
      <header className="memory-header">
        <button type="button" className="ghost" onClick={() => navigate(-1)}>
          返回
        </button>
        <h1 className="ui-title">记忆库</h1>
        <button type="button" className="ghost" onClick={() => navigate('/')}>
          聊天
        </button>
      </header>

      <section className="memory-section memory-import-section">
        <div className="memory-section-heading">
          <h2 className="ui-title">批量导入 JSON</h2>
        </div>
        <p className="tips">
          支持 Veyr 导出的 data.memoryEntries、Memory 数组，以及 memories / entries / memory_entries / confirmed+pending。
          先预览再写入；正文重复会跳过，已有 pending 只有在 JSON 明确为 confirmed 时才升级。
        </p>
        <label className="memory-import-file">
          <span>选择 Memory JSON</span>
          <input
            type="file"
            accept="application/json,.json"
            disabled={importing}
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null
              void handleMemoryImportFile(file)
            }}
          />
        </label>
        {importPreview ? (
          <div className="memory-import-preview">
            <strong>{importPreview.fileName}</strong>
            <p>
              {'可识别 ' + importPreview.rows.length + ' 条 · confirmed ' + importPreview.explicitConfirmed
                + ' · pending ' + importPreview.explicitPending
                + ' · 缺 status ' + importPreview.missingStatus
                + (importPreview.deleted > 0 ? ' · 忽略已删除 ' + importPreview.deleted : '')
                + (importPreview.invalid > 0 ? ' · 无效 ' + importPreview.invalid : '')}
            </p>
            {importPreview.missingStatus > 0 ? (
              <label className="memory-import-default">
                <span>缺 status 的条目导入为</span>
                <select
                  value={importDefaultStatus}
                  onChange={(event) => setImportDefaultStatus(event.target.value as MemoryStatus)}
                  disabled={importing}
                >
                  <option value="pending">pending（默认）</option>
                  <option value="confirmed">confirmed</option>
                </select>
              </label>
            ) : null}
            <button
              type="button"
              className="memory-save-sticker"
              disabled={importing || importPreview.rows.length === 0}
              onClick={() => void handleImportMemories()}
            >
              {importing ? '导入中…' : '导入 ' + importPreview.rows.length + ' 条'}
            </button>
          </div>
        ) : null}
        {importNotice ? <p className="tips">{importNotice}</p> : null}
      </section>
      <section className="memory-section memory-section--archive">
        <h2 className="ui-title">已确认记忆</h2>
        <div className="memory-memo-pad">
          <textarea
            value={newMemory}
            onChange={(event) => setNewMemory(event.target.value)}
            placeholder="写下一条需要长期保留的记忆…"
            rows={3}
          />
          <div className="memory-create-actions">
            <button
              type="button"
              className="memory-save-sticker"
              onClick={() => void handleCreate('confirmed')}
              disabled={saving || !newMemory.trim()}
            >
              保存为已确认
            </button>
            <button
              type="button"
              className="ghost memory-pending-sticker"
              onClick={() => void handleCreate('pending')}
              disabled={saving || !newMemory.trim()}
            >
              加入候选
            </button>
          </div>
        </div>
        <div className="memory-list memory-list--archive">
          {confirmed.length === 0 ? <p className="tips">暂无 confirmed 记忆</p> : null}
          {confirmed.map((entry) => (
            <article key={entry.id} className="memory-card memory-card--archive">
              <span className="memory-archive-mark" aria-hidden="true">◆</span>
              {editingId === entry.id ? (
                <textarea
                  rows={3}
                  value={editingDraft}
                  onChange={(event) => setEditingDraft(event.target.value)}
                />
              ) : (
                <p>{entry.content}</p>
              )}
              <div className="memory-actions">
                {editingId === entry.id ? (
                  <>
                    <button type="button" onClick={() => void handleSaveEdit(entry.id)} disabled={saving}>
                      保存编辑
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setEditingId(null)
                        setEditingDraft('')
                      }}
                    >
                      取消
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(entry.id)
                        setEditingDraft(entry.content)
                      }}
                    >
                      编辑
                    </button>
                    <button type="button" className="danger" onClick={() => void handleDiscard(entry.id)}>
                      删除
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="memory-divider" aria-hidden="true">
        <span className="memory-divider-line" />
        <span className="memory-divider-mark">·</span>
        <span className="memory-divider-line" />
      </div>

      <section className="memory-section memory-section--pending">
        <div className="memory-section-heading">
          <h2 className="ui-title">候选记忆</h2>
        </div>
        <div className="memory-control-bar">
          <div className="memory-toggle-group">
            <button
              type="button"
              role="switch"
              aria-checked={autoExtractEnabled}
              className={`ios-toggle ${autoExtractEnabled ? 'is-on' : 'is-off'}`}
              onClick={() => void handleToggleAutoExtract()}
              disabled={autoExtractSaving}
            >
              <span className="ios-toggle-track" aria-hidden="true">
                <span className="ios-toggle-thumb" />
              </span>
              <span className="ios-toggle-label">自动提取候选记忆（会产生费用）</span>
            </button>
            <div className="field-group">
              <label htmlFor="memoryAutoExtractCooldown">自动抽取最短间隔（分钟）</label>
              <div className="memory-inline-setting">
                <input
                  id="memoryAutoExtractCooldown"
                  type="number"
                  min="1"
                  max="1440"
                  step="1"
                  value={cooldownInput}
                  onChange={(event) => setCooldownInput(event.target.value)}
                />
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => void handleSaveCooldown()}
                  disabled={cooldownSaving}
                >
                  {cooldownSaving ? '保存中…' : '保存间隔'}
                </button>
              </div>
              <span className="tips">仍需累计 12 个用户回合；默认 15 分钟，不会按时间单独触发。</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={mergeEnabled}
              className={`ios-toggle ${mergeEnabled ? 'is-on' : 'is-off'}`}
              onClick={() => void handleToggleMerge()}
              disabled={mergeSaving}
            >
              <span className="ios-toggle-track" aria-hidden="true">
                <span className="ios-toggle-thumb" />
              </span>
              <span className="ios-toggle-label">智能归并（普通重复本地去重；复杂候选才调用模型）</span>
            </button>
          </div>
          <button
            type="button"
            className="extract-button"
            onClick={() => void handleExtractSuggestions()}
            disabled={extracting || recentMessages.length === 0}
          >
            ✨ {extracting ? 'Extracting…' : 'Extract suggestions'}
          </button>
        </div>
        {recentMessages.length === 0 ? <p className="tips">暂无可抽取的聊天上下文</p> : null}
        {extractMessage ? <p className="tips">{extractMessage}</p> : null}
        <div className="memory-list memory-list--pending">
          {pending.length === 0 ? <p className="tips">暂无 pending 记忆</p> : null}
          {pending.map((entry) => (
            <article key={entry.id} className="memory-card memory-card--pending">
              {editingId === entry.id ? (
                <textarea
                  rows={3}
                  value={editingDraft}
                  onChange={(event) => setEditingDraft(event.target.value)}
                />
              ) : (
                <p>{entry.content}</p>
              )}
              <div className="memory-actions">
                {editingId === entry.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleConfirm(entry, editingDraft.trim())}
                      disabled={saving || !editingDraft.trim()}
                    >
                      编辑并确认
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setEditingId(null)
                        setEditingDraft('')
                      }}
                    >
                      取消
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="stamp-button stamp-button--approve"
                      onClick={() => void handleConfirm(entry)}
                      disabled={saving}
                    >
                      确认保留
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(entry.id)
                        setEditingDraft(entry.content)
                      }}
                    >
                      编辑+确认
                    </button>
                    <button
                      type="button"
                      className="stamp-button stamp-button--reject"
                      onClick={() => void handleDiscard(entry.id)}
                    >
                      🗑 Reject
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
      {error ? <p className="error">{error}</p> : null}
    </div>
  )
}

export default MemoryVaultPage
