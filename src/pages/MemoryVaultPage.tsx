import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ChatMessage, ChatSession, ExtractMessageInput, MemoryEntry, MemoryGroup, MemoryGroupAssignment, MemoryStatus } from '../types'
import {
  confirmMemory,
  createMemory,
  discardMemory,
  importMemories,
  listMemories,
  updateMemory,
  fetchRemoteBranchSegment,
  fetchRemoteMessagesPage,
  fetchRemoteSessions,
  type MemoryImportInput,
} from '../storage/supabaseSync'
import { invokeMemoryExtraction } from '../storage/memoryExtraction'
import {
  listMemoryGroupAssignments,
  listMemoryGroups,
  rebuildAutomaticMemoryGroups,
  renameMemoryGroup,
  runMemoryGroupMaintenance,
  setMemoryGroupAssignment,
  setMemoryGroupLandmark,
  setMemoryGroupPinned,
} from '../storage/memoryGroups'
import { fetchChatSummaryStatus } from '../storage/chatSummary'
import { loadMemoryMergeEnabled, saveMemoryMergeEnabled } from '../storage/userSettings'
import { supabase } from '../supabase/client'
import './MemoryVaultPage.css'

const MEMORY_EXTRACT_BATCH_MESSAGES = 30
const DEFAULT_MEMORY_CHAPTER_TURNS = 20
const MAX_MEMORY_CHAPTER_TURNS = 100

const splitMessagesIntoTurnChapters = (
  messages: ChatMessage[],
  turnsPerChapter: number,
): ExtractMessageInput[][] => {
  const chapters: ExtractMessageInput[][] = []
  let current: ExtractMessageInput[] = []
  let userTurns = 0
  for (const message of messages) {
    if (!message.content.trim()) continue
    if (message.role === 'user' && current.length > 0 && userTurns >= turnsPerChapter) {
      chapters.push(current)
      current = []
      userTurns = 0
    }
    if (message.role === 'user') userTurns += 1
    current.push({
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: message.createdAt,
    })
  }
  if (current.length > 0) chapters.push(current)
  return chapters
}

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
  autoExtractEnabled,
  autoExtractCooldownMinutes,
  sessionId,
  onToggleAutoExtract,
  onSaveAutoExtractCooldownMinutes,
}: {
  autoExtractEnabled: boolean
  autoExtractCooldownMinutes: number
  sessionId: string | null
  onToggleAutoExtract: (enabled: boolean) => Promise<void>
  onSaveAutoExtractCooldownMinutes: (minutes: number) => Promise<void>
}) => {
  const navigate = useNavigate()
  const [confirmed, setConfirmed] = useState<MemoryEntry[]>([])
  const [pending, setPending] = useState<MemoryEntry[]>([])
  const [memoryGroups, setMemoryGroups] = useState<MemoryGroup[]>([])
  const [groupAssignments, setGroupAssignments] = useState<MemoryGroupAssignment[]>([])
  const [groupLayerAvailable, setGroupLayerAvailable] = useState(true)
  const [groupSavingMemoryId, setGroupSavingMemoryId] = useState<string | null>(null)
  const [groupRebuilding, setGroupRebuilding] = useState(false)
  const [groupRebuildNotice, setGroupRebuildNotice] = useState<string | null>(null)
  const groupMaintenanceStarted = useRef(false)
  const [newMemory, setNewMemory] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingDraft, setEditingDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [mergeEnabled, setMergeEnabled] = useState(true)
  const [mergeSaving, setMergeSaving] = useState(false)
  const [autoExtractSaving, setAutoExtractSaving] = useState(false)
  const [cooldownInput, setCooldownInput] = useState(String(autoExtractCooldownMinutes))
  const [cooldownSaving, setCooldownSaving] = useState(false)
  const [importPreview, setImportPreview] = useState<MemoryImportPreview | null>(null)
  const [importDefaultStatus, setImportDefaultStatus] = useState<MemoryStatus>('pending')
  const [importing, setImporting] = useState(false)
  const [importNotice, setImportNotice] = useState<string | null>(null)
  const [threadSessions, setThreadSessions] = useState<ChatSession[]>([])
  const [selectedThreadId, setSelectedThreadId] = useState(sessionId ?? '')
  const [threadLoading, setThreadLoading] = useState(false)
  const [threadExtracting, setThreadExtracting] = useState<'summary' | 'chapters' | null>(null)
  const [chapterTurnsInput, setChapterTurnsInput] = useState(String(DEFAULT_MEMORY_CHAPTER_TURNS))
  const [threadExtractNotice, setThreadExtractNotice] = useState<string | null>(null)
  const [chapterResume, setChapterResume] = useState<{
    threadId: string
    turns: number
    chapterIndex: number
    messageOffset: number
  } | null>(null)

  useEffect(() => {
    setCooldownInput(String(autoExtractCooldownMinutes))
  }, [autoExtractCooldownMinutes])

  useEffect(() => {
    if (!supabase) return
    let active = true
    setThreadLoading(true)
    void (async () => {
      const { data: authData, error: authError } = await supabase.auth.getUser()
      if (authError || !authData.user) throw authError ?? new Error('登录状态异常')
      const rows = await fetchRemoteSessions(authData.user.id)
      if (!active) return
      setThreadSessions(rows)
      setSelectedThreadId((current) => (
        current && rows.some((item) => item.id === current)
          ? current
          : sessionId && rows.some((item) => item.id === sessionId)
            ? sessionId
            : rows.at(-1)?.id ?? ''
      ))
    })()
      .catch((loadError) => {
        if (!active) return
        console.warn('加载可提取线程失败', loadError)
        setThreadExtractNotice(loadError instanceof Error ? loadError.message : '加载线程失败')
      })
      .finally(() => {
        if (active) setThreadLoading(false)
      })
    return () => { active = false }
  }, [sessionId])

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
      return
    }

    try {
      const [groups, assignments] = await Promise.all([
        listMemoryGroups(),
        listMemoryGroupAssignments(),
      ])
      setMemoryGroups(groups)
      setGroupAssignments(assignments)
      setGroupLayerAvailable(true)
    } catch (groupError) {
      // Grouping is an additive sidecar. A migration/deployment delay must never
      // make the ordinary Memory Vault unusable.
      console.warn('记忆分组层暂不可用，继续显示普通 Memory', groupError)
      setMemoryGroups([])
      setGroupAssignments([])
      setGroupLayerAvailable(false)
    }
  }, [])

  useEffect(() => {
    void loadMemories()
  }, [loadMemories])

  useEffect(() => {
    if (groupMaintenanceStarted.current) return
    groupMaintenanceStarted.current = true
    void runMemoryGroupMaintenance()
      .then(() => loadMemories())
      .catch((groupError) => {
        // Existing Memory remains usable if the additive group migration/function
        // is not deployed yet or this one maintenance call fails.
        console.warn('自动整理旧 Memory 分组暂不可用', groupError)
      })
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

  const groupAssignmentByMemoryId = new Map(
    groupAssignments.map((assignment) => [assignment.memoryId, assignment] as const),
  )
  const activeMemoryIds = new Set([...confirmed, ...pending].map((entry) => entry.id))
  const groupMemberCounts = new Map<string, number>()
  groupAssignments.forEach((assignment) => {
    if (!assignment.groupId || !activeMemoryIds.has(assignment.memoryId)) return
    groupMemberCounts.set(
      assignment.groupId,
      (groupMemberCounts.get(assignment.groupId) ?? 0) + 1,
    )
  })

  const handleMoveMemoryGroup = async (memoryId: string, groupId: string) => {
    if (!groupLayerAvailable || groupSavingMemoryId) return
    setGroupSavingMemoryId(memoryId)
    try {
      await setMemoryGroupAssignment(memoryId, groupId || null)
      const [groups, assignments] = await Promise.all([
        listMemoryGroups(),
        listMemoryGroupAssignments(),
      ])
      setMemoryGroups(groups)
      setGroupAssignments(assignments)
      setError(null)
    } catch (groupError) {
      console.warn('移动记忆分组失败', groupError)
      setError(groupError instanceof Error ? groupError.message : '移动记忆分组失败')
    } finally {
      setGroupSavingMemoryId(null)
    }
  }


  const handleMaintainAutomaticGroups = async () => {
    if (!groupLayerAvailable || groupRebuilding) return

    setGroupRebuilding(true)
    setGroupRebuildNotice('正在增量整理新增与异常记忆…')
    setError(null)
    try {
      const result = await runMemoryGroupMaintenance()
      await loadMemories()
      setGroupRebuildNotice(
        '增量整理完成：处理 ' + (result.scanned ?? 0)
        + ' 条 · 归组 ' + (result.grouped_memories ?? result.attached ?? 0)
        + ' 条 · 新建 ' + (result.created_groups ?? 0) + ' 组'
        + (result.repaired_groups ? ' · 修复 ' + result.repaired_groups + ' 个异常组' : '')
        + (result.left_unassigned ? ' · 暂不归组 ' + result.left_unassigned + ' 条' : '')
        + (result.has_more ? '。仍有条目待下次增量整理。' : '。'),
      )
    } catch (maintenanceError) {
      console.warn('增量整理自动记忆组失败', maintenanceError)
      setError(maintenanceError instanceof Error ? maintenanceError.message : '增量整理自动记忆组失败')
      setGroupRebuildNotice(null)
    } finally {
      setGroupRebuilding(false)
    }
  }

  const handleRebuildAutomaticGroups = async () => {
    if (!groupLayerAvailable || groupRebuilding) return
    const accepted = window.confirm(
      '全部重新归组会清空机器自动生成的分组并让记忆处理模型从头归组。人工改组、人工门牌和常驻组会保留。继续吗？',
    )
    if (!accepted) return

    setGroupRebuilding(true)
    setGroupRebuildNotice('正在全部重新归组…')
    setError(null)
    try {
      const result = await rebuildAutomaticMemoryGroups({
        onProgress: ({ batches, scanned, createdGroups }) => {
          setGroupRebuildNotice(
            '正在全部重新归组：已处理 ' + scanned + ' 条 · ' + batches + ' 批 · 新建 ' + createdGroups + ' 组',
          )
        },
      })
      await loadMemories()
      setGroupRebuildNotice(
        '全部重新归组完成：处理 ' + result.scanned + ' 条 · 新建 ' + result.createdGroups
        + ' 组 · 清理旧自动组 ' + result.resetGroups + ' 个。'
        + (result.incomplete ? ' 记忆量超过本次安全批次上限，仍有条目待下一次继续整理。' : ''),
      )
    } catch (rebuildError) {
      console.warn('全部重新归组失败', rebuildError)
      setError(rebuildError instanceof Error ? rebuildError.message : '全部重新归组失败')
      setGroupRebuildNotice(null)
    } finally {
      setGroupRebuilding(false)
    }
  }

  const handleToggleMemoryLandmark = async (memoryId: string) => {
    if (!groupLayerAvailable || groupSavingMemoryId) return
    const assignment = groupAssignmentByMemoryId.get(memoryId)
    if (!assignment?.groupId) return
    setGroupSavingMemoryId(memoryId)
    try {
      await setMemoryGroupLandmark(memoryId, !assignment.isLandmark)
      setGroupAssignments(await listMemoryGroupAssignments())
      setError(null)
    } catch (groupError) {
      console.warn('修改组内 Landmark 失败', groupError)
      setError(groupError instanceof Error ? groupError.message : '修改组内 Landmark 失败')
    } finally {
      setGroupSavingMemoryId(null)
    }
  }

  const handleToggleMemoryGroupPinned = async (group: MemoryGroup) => {
    try {
      await setMemoryGroupPinned(group.id, !group.isPinned)
      setMemoryGroups(await listMemoryGroups())
      setError(null)
    } catch (groupError) {
      console.warn('修改常驻记忆组失败', groupError)
      setError(groupError instanceof Error ? groupError.message : '修改常驻记忆组失败')
    }
  }

  const handleRenameMemoryGroup = async (group: MemoryGroup) => {
    const nextTitle = window.prompt('修改记忆组门牌', group.title)
    if (nextTitle === null || !nextTitle.trim() || nextTitle.trim() === group.title) return
    try {
      await renameMemoryGroup(group.id, nextTitle)
      setMemoryGroups(await listMemoryGroups())
      setError(null)
    } catch (groupError) {
      console.warn('修改记忆组门牌失败', groupError)
      setError(groupError instanceof Error ? groupError.message : '修改记忆组门牌失败')
    }
  }

  const renderGroupPicker = (entry: MemoryEntry) => {
    if (!groupLayerAvailable) return null
    const assignment = groupAssignmentByMemoryId.get(entry.id)
    const groupId = assignment?.groupId ?? null
    return (
      <div className="memory-group-controls">
        <label className="memory-group-picker">
          <span>记忆组</span>
          <select
            value={
              groupId
                ?? (assignment?.assignmentSource === 'manual'
                  ? ''
                  : assignment
                    ? '__auto_unassigned__'
                    : '__unassigned__')
            }
            disabled={groupSavingMemoryId === entry.id}
            onChange={(event) => {
              const value = event.target.value
              if (value === '__auto_unassigned__' || value === '__unassigned__') return
              void handleMoveMemoryGroup(entry.id, value)
            }}
          >
            {!assignment ? <option value="__unassigned__" disabled>未分组（尚未整理）</option> : null}
            {assignment?.assignmentSource === 'auto' && !groupId
              ? <option value="__auto_unassigned__" disabled>未分组（模型暂不归组）</option>
              : null}
            <option value="">未分组（手动固定）</option>
            {memoryGroups.map((group) => (
              <option key={group.id} value={group.id}>{group.title}</option>
            ))}
          </select>
        </label>
        {groupId ? (
          <button
            type="button"
            className={assignment?.isLandmark ? 'memory-landmark memory-landmark--active' : 'memory-landmark'}
            disabled={groupSavingMemoryId === entry.id}
            onClick={() => void handleToggleMemoryLandmark(entry.id)}
            title="只提高这条 Memory 在当前组内的检索优先级；不增加常驻 Prompt 文本"
          >
            {assignment?.isLandmark ? '★ Landmark' : '☆ Landmark'}
          </button>
        ) : null}
      </div>
    )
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

  const selectedThread = threadSessions.find((item) => item.id === selectedThreadId) ?? null

  const fetchSelectedThreadMessages = async (): Promise<ChatMessage[]> => {
    if (!selectedThread || !supabase) return []
    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (authError || !authData.user) throw authError ?? new Error('登录状态异常')

    if (selectedThread.currentMessageId) {
      const pages: ChatMessage[][] = []
      let tip: string | null = selectedThread.currentMessageId
      let guard = 0
      while (tip && guard < 200) {
        const page = await fetchRemoteBranchSegment(selectedThread.id, tip, 200)
        if (page.messages.length === 0) throw new Error('当前分支历史读取不完整，未开始记忆提取。')
        pages.unshift(page.messages)
        if (!page.hasMore) { tip = null; break }
        if (!page.olderTipMessageId || page.olderTipMessageId === tip) throw new Error('当前分支分页未能继续，未开始记忆提取。')
        tip = page.olderTipMessageId
        guard += 1
      }
      if (tip) throw new Error('当前分支超过单次完整读取上限，未开始记忆提取。')
      const unique = new Map<string, ChatMessage>()
      for (const message of pages.flat()) unique.set(message.id, message)
      return [...unique.values()]
    }

    const pages: ChatMessage[][] = []
    let before: string | null = null
    let beforeId: string | null = null
    let guard = 0
    while (guard < 200) {
      const page = await fetchRemoteMessagesPage(authData.user.id, selectedThread.id, { limit: 200, beforeCreatedAt: before, beforeId })
      if (page.messages.length === 0) break
      pages.unshift(page.messages)
      if (!page.hasMore || !page.oldestCreatedAt) break
      before = page.oldestCreatedAt
      beforeId = page.messages[0]?.id ?? null
      guard += 1
    }
    if (guard >= 200) throw new Error('线程超过单次完整读取上限，未开始记忆提取。')
    const unique = new Map<string, ChatMessage>()
    for (const message of pages.flat()) unique.set(message.id, message)
    return [...unique.values()]
  }

  const handleExtractThreadSummary = async () => {
    if (!selectedThread || threadExtracting) return
    setThreadExtracting('summary')
    setThreadExtractNotice(null)
    setError(null)
    try {
      const status = await fetchChatSummaryStatus(selectedThread.id, selectedThread.currentMessageId)
      if (!status.summaryText.trim()) {
        setThreadExtractNotice('这条线程还没有摘要。先在聊天里生成摘要；这里不会为了“整个线程记忆”偷偷读取全部原始消息。')
        return
      }
      const result = await invokeMemoryExtraction(
        [{ role: 'system', content: `【线程摘要：${selectedThread.title || '未命名线程'}】\n${status.summaryText.trim()}` }],
        mergeEnabled,
        selectedThread.id,
        'thread_summary',
      )
      const coverage = status.compressedUpToMessageId === selectedThread.currentMessageId
        ? '摘要已覆盖到当前分支末尾'
        : '按当前已有摘要提取；未摘要的最近原文没有混入'
      setThreadExtractNotice(`整个线程（摘要）已提取到 Pending：新增 ${result.inserted} 条，跳过 ${result.skipped} 条。 ${coverage}。`)
      await loadMemories()
    } catch (extractError) {
      setThreadExtractNotice(extractError instanceof Error ? extractError.message : '摘要记忆提取失败')
    } finally {
      setThreadExtracting(null)
    }
  }

  const handleExtractThreadChapters = async () => {
    if (!selectedThread || threadExtracting) return
    const parsedTurns = Number.parseInt(chapterTurnsInput, 10)
    if (!Number.isFinite(parsedTurns) || parsedTurns < 1 || parsedTurns > MAX_MEMORY_CHAPTER_TURNS) {
      setThreadExtractNotice(`每章轮数需在 1 到 ${MAX_MEMORY_CHAPTER_TURNS} 之间。`)
      return
    }
    setThreadExtracting('chapters')
    setThreadExtractNotice('正在读取当前分支原文…')
    setError(null)
    try {
      const rawMessages = await fetchSelectedThreadMessages()
      const chapters = splitMessagesIntoTurnChapters(rawMessages, parsedTurns)
      if (chapters.length === 0) {
        setThreadExtractNotice('这条线程没有可提取的原始消息。')
        return
      }
      let inserted = 0
      let skipped = 0
      let calls = 0
      let stoppedAtChapter: number | null = null
      const resume = chapterResume
        && chapterResume.threadId === selectedThread.id
        && chapterResume.turns === parsedTurns
        ? chapterResume
        : null
      const startChapterIndex = resume?.chapterIndex ?? 0

      for (let chapterIndex = startChapterIndex; chapterIndex < chapters.length; chapterIndex += 1) {
        const chapter = chapters[chapterIndex]
        const firstOffset = chapterIndex === startChapterIndex ? resume?.messageOffset ?? 0 : 0
        for (let offset = firstOffset; offset < chapter.length; offset += MEMORY_EXTRACT_BATCH_MESSAGES) {
          const result = await invokeMemoryExtraction(
            chapter.slice(offset, offset + MEMORY_EXTRACT_BATCH_MESSAGES),
            mergeEnabled,
            selectedThread.id,
            'thread_chapter',
          )
          inserted += result.inserted
          skipped += result.skipped
          calls += 1
          if (result.pendingFull) {
            const nextOffset = offset + MEMORY_EXTRACT_BATCH_MESSAGES
            setChapterResume(
              nextOffset < chapter.length
                ? { threadId: selectedThread.id, turns: parsedTurns, chapterIndex, messageOffset: nextOffset }
                : { threadId: selectedThread.id, turns: parsedTurns, chapterIndex: chapterIndex + 1, messageOffset: 0 },
            )
            stoppedAtChapter = chapterIndex + 1
            break
          }
        }
        setThreadExtractNotice(`分章节记忆：已完成 ${chapterIndex + 1}/${chapters.length} 章 · 新增 ${inserted} · 跳过 ${skipped}`)
        if (stoppedAtChapter !== null) break
      }
      if (stoppedAtChapter !== null) {
        setThreadExtractNotice(`分章节记忆暂停在第 ${stoppedAtChapter}/${chapters.length} 章：Pending 已到审阅阈值。已新增 ${inserted} 条；审阅后再次点击会从暂停位置继续。`)
      } else {
        setChapterResume(null)
        setThreadExtractNotice(`分章节记忆完成：${chapters.length} 章，${calls} 次提取调用；新增 ${inserted} 条，跳过 ${skipped} 条，全部进入 Pending。`)
      }
      await loadMemories()
    } catch (extractError) {
      setThreadExtractNotice(extractError instanceof Error ? extractError.message : '分章节记忆失败')
    } finally {
      setThreadExtracting(null)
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
      <section className="memory-section memory-groups-overview">
        <div className="memory-section-heading">
          <h2 className="ui-title">自动记忆组</h2>
          <div className="memory-group-maintenance-actions">
            <button
              type="button"
              className="ghost"
              disabled={!groupLayerAvailable || groupRebuilding}
              onClick={() => void handleMaintainAutomaticGroups()}
            >
              {groupRebuilding ? '整理中…' : '整理新增 / 异常记忆'}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={!groupLayerAvailable || groupRebuilding}
              onClick={() => void handleRebuildAutomaticGroups()}
            >
              全部重新归组
            </button>
          </div>
        </div>
        {groupLayerAvailable ? (
          <>
            <p className="tips">普通“整理新增 / 异常记忆”只处理新加入、未分组或明显异常的自动组，现有稳定自动分组会保留；只有“全部重新归组”才清空机器自动分组。人工改组和人工门牌始终优先，没有明确归属的 Memory 会保持未分组，普通检索仍可找到。</p>
            {groupRebuildNotice ? <p className="tips">{groupRebuildNotice}</p> : null}
            {memoryGroups.length === 0 ? <p className="tips">暂时还没有形成明确的记忆组。</p> : null}
            <div className="memory-group-chip-list">
              {memoryGroups.map((group) => (
                <div key={group.id} className="memory-group-chip-wrap">
                  <button
                    type="button"
                    className="memory-group-chip"
                    onClick={() => void handleRenameMemoryGroup(group)}
                    title="点击修改门牌"
                  >
                    <strong>{group.title}</strong>
                    <span>{groupMemberCounts.get(group.id) ?? 0} 条</span>
                  </button>
                  <button
                    type="button"
                    className={group.isPinned ? 'memory-group-pin memory-group-pin--active' : 'memory-group-pin'}
                    onClick={() => void handleToggleMemoryGroupPinned(group)}
                    title={group.isPinned ? '取消常驻' : '设为微信/信件常驻'}
                  >
                    {group.isPinned ? '常驻' : '设常驻'}
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="tips">分组层尚未部署或暂时不可用；普通 Memory 仍可正常查看和编辑。</p>
        )}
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
              {renderGroupPicker(entry)}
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

      <section className="memory-section memory-thread-extract">
        <div className="memory-section-heading"><h2 className="ui-title">从聊天线程提取</h2></div>
        <p className="tips">“整个线程”只读取当前保存摘要；“分章节”读取当前分支原文并按轮数分批。两种结果都只进入 Pending。“记忆此处附近”在聊天消息的 ••• 菜单里。</p>
        <label className="memory-thread-field">
          <span>选择线程</span>
          <select value={selectedThreadId} disabled={threadLoading || threadExtracting !== null} onChange={(event) => { setSelectedThreadId(event.target.value); setThreadExtractNotice(null) }}>
            {threadSessions.length === 0 ? <option value="">暂无线程</option> : null}
            {threadSessions.map((thread) => <option key={thread.id} value={thread.id}>{thread.title || '未命名线程'}{thread.importSource ? ` · ${thread.importSource}` : ''}</option>)}
          </select>
        </label>
        <div className="memory-thread-actions">
          <button type="button" className="memory-save-sticker" disabled={!selectedThread || threadExtracting !== null} onClick={() => void handleExtractThreadSummary()}>
            {threadExtracting === 'summary' ? '提取中…' : '记忆整个线程（摘要）'}
          </button>
          <div className="memory-chapter-control">
            <label><span>每章轮数</span><input type="number" min="1" max={MAX_MEMORY_CHAPTER_TURNS} value={chapterTurnsInput} disabled={threadExtracting !== null} onChange={(event) => setChapterTurnsInput(event.target.value)} /></label>
            <button type="button" className="ghost" disabled={!selectedThread || threadExtracting !== null} onClick={() => void handleExtractThreadChapters()}>
              {threadExtracting === 'chapters'
                ? '分章提取中…'
                : chapterResume && chapterResume.threadId === selectedThread?.id && chapterResume.turns === Number.parseInt(chapterTurnsInput, 10)
                  ? '继续分章节记忆（原文）'
                  : '分章节记忆（原文）'}
            </button>
          </div>
        </div>
        {threadExtractNotice ? <p className="tips">{threadExtractNotice}</p> : null}
      </section>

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
        </div>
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
              {renderGroupPicker(entry)}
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
