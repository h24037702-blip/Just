import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ExtractMessageInput, MemoryEntry } from '../types'
import {
  confirmMemory,
  createMemory,
  discardMemory,
  importMemoryEntries,
  listMemories,
  updateMemory,
  type MemoryImportItem,
} from '../storage/supabaseSync'
import { invokeMemoryExtraction } from '../storage/memoryExtraction'
import { loadMemoryMergeEnabled, saveMemoryMergeEnabled } from '../storage/userSettings'
import { supabase } from '../supabase/client'
import './MemoryVaultPage.css'

type JsonRecord = Record<string, unknown>

const memoryArrayFromJson = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value
  if (!value || typeof value !== 'object') return []
  const record = value as JsonRecord

  const statusBuckets: unknown[] = []
  for (const [status, key] of [['confirmed', 'confirmed'], ['pending', 'pending']] as const) {
    const bucket = record[key]
    if (!Array.isArray(bucket)) continue
    for (const item of bucket) {
      if (typeof item === 'string') {
        statusBuckets.push({ content: item, status })
        continue
      }
      if (item && typeof item === 'object') {
        const recordItem = item as JsonRecord
        const itemStatus = recordItem.status === 'confirmed' || recordItem.status === 'pending'
          ? recordItem.status
          : status
        statusBuckets.push({ ...recordItem, status: itemStatus })
      }
    }
  }
  if (statusBuckets.length > 0) return statusBuckets

  for (const key of ['memories', 'memory_entries', 'memoryEntries', 'saved_memories', 'savedMemories', 'entries', 'items', 'data']) {
    const nested = record[key]
    if (Array.isArray(nested)) return nested
    if (nested && typeof nested === 'object') {
      const deeper = memoryArrayFromJson(nested)
      if (deeper.length > 0) return deeper
    }
  }

  if (['content', 'memory', 'text'].some((key) => typeof record[key] === 'string')) return [record]
  return []
}

const normalizeMemoryImportItem = (value: unknown): MemoryImportItem | null => {
  if (typeof value === 'string') {
    const content = value.trim()
    return content ? { content } : null
  }
  if (!value || typeof value !== 'object') return null
  const row = value as JsonRecord
  if (row.is_deleted === true || row.isDeleted === true) return null
  const rawContent = [row.content, row.memory, row.text].find((candidate) => typeof candidate === 'string')
  const content = typeof rawContent === 'string' ? rawContent.trim() : ''
  if (!content) return null
  const rawStatus = row.status
  return {
    content,
    status: rawStatus === 'confirmed' || rawStatus === 'pending' ? rawStatus : undefined,
    source: typeof row.source === 'string' ? row.source : undefined,
    createdAt: typeof row.created_at === 'string'
      ? row.created_at
      : typeof row.createdAt === 'string' ? row.createdAt : undefined,
    updatedAt: typeof row.updated_at === 'string'
      ? row.updated_at
      : typeof row.updatedAt === 'string' ? row.updatedAt : undefined,
  }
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
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const [importItems, setImportItems] = useState<MemoryImportItem[]>([])
  const [importFileName, setImportFileName] = useState('')
  const [importDefaultStatus, setImportDefaultStatus] = useState<'confirmed' | 'pending'>('pending')
  const [importing, setImporting] = useState(false)
  const [importMessage, setImportMessage] = useState<string | null>(null)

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

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImportMessage(null)
    setError(null)
    try {
      const parsed = JSON.parse(await file.text()) as unknown
      const items = memoryArrayFromJson(parsed)
        .map(normalizeMemoryImportItem)
        .filter((item): item is MemoryImportItem => item !== null)
      if (items.length === 0) {
        throw new Error('JSON 中没有可识别的 Memory 条目')
      }
      setImportItems(items)
      setImportFileName(file.name)
      const explicitConfirmed = items.filter((item) => item.status === 'confirmed').length
      const explicitPending = items.filter((item) => item.status === 'pending').length
      const unset = items.length - explicitConfirmed - explicitPending
      setImportMessage(
        `预览：${items.length} 条；confirmed ${explicitConfirmed}，pending ${explicitPending}，未标状态 ${unset}。`,
      )
    } catch (parseError) {
      console.warn('解析 Memory JSON 失败', parseError)
      setImportItems([])
      setImportFileName('')
      setError(parseError instanceof Error ? parseError.message : '解析 Memory JSON 失败')
    }
  }

  const handleImportMemories = async () => {
    if (importing || importItems.length === 0) return
    setImporting(true)
    setError(null)
    try {
      const result = await importMemoryEntries(importItems, importDefaultStatus)
      const vectorNote = result.confirmedInserted + result.confirmedUpdated === 0
        ? ''
        : result.embeddingJobId
          ? '；confirmed 已建立向量任务'
          : '；当前无可用 active embedding profile，文本检索仍可用'
      setImportMessage(
        `导入完成：新增 ${result.inserted}，升级已有 pending ${result.updated}，重复跳过 ${result.skipped}，失败 ${result.failed}${vectorNote}。`,
      )
      if (result.errors.length > 0) {
        setError(`有 ${result.errors.length} 条导入失败；第一条：#${result.errors[0].index + 1} ${result.errors[0].message}`)
      }
      setImportItems([])
      setImportFileName('')
      await loadMemories()
    } catch (importError) {
      console.warn('导入 Memory JSON 失败', importError)
      setError(importError instanceof Error ? importError.message : '导入 Memory JSON 失败')
    } finally {
      setImporting(false)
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

      <section className="memory-section">
        <div className="memory-section-heading">
          <h2 className="ui-title">JSON 批量导入</h2>
        </div>
        <div className="memory-control-bar">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(event) => void handleImportFile(event)}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="ghost"
            onClick={() => importInputRef.current?.click()}
            disabled={importing}
          >
            选择 JSON
          </button>
          <label className="field-group">
            <span>未标 status 的条目默认导入为</span>
            <select
              value={importDefaultStatus}
              onChange={(event) => setImportDefaultStatus(event.target.value === 'confirmed' ? 'confirmed' : 'pending')}
              disabled={importing}
            >
              <option value="pending">pending（候选）</option>
              <option value="confirmed">confirmed（已确认）</option>
            </select>
          </label>
          <button
            type="button"
            className="memory-save-sticker"
            onClick={() => void handleImportMemories()}
            disabled={importing || importItems.length === 0}
          >
            {importing ? '导入中…' : `导入预览中的 ${importItems.length} 条`}
          </button>
        </div>
        {importFileName ? <p className="tips">文件：{importFileName}</p> : null}
        {importMessage ? <p className="tips">{importMessage}</p> : null}
        <p className="tips">
          支持数组、单条对象、confirmed/pending 分组，以及 memories / memory_entries / saved_memories / entries / items / data 包装；保留有效 status、source 与时间戳。重复 content 会跳过。
        </p>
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
              <span className="memory-washi" aria-hidden="true" />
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
        <span className="memory-divider-bow">·</span>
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
                      💗 Keep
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
