import { useEffect, useRef, useState } from 'react'
import {
  createDefaultWorkflowInstructionConfig,
  normalizeWorkflowInstructionConfig,
  type WorkflowExamplePair,
  type WorkflowInstructionConfig,
  type WorkflowInstructionItem,
  type WorkflowInstructionPreset,
} from '../lib/workflowInstructions'
import {
  loadWorkflowInstructionConfig,
  saveWorkflowInstructionConfig,
} from '../storage/workflowInstructions'
import './WorkflowInstructionSettingsPanel.css'

type WorkflowInstructionSettingsPanelProps = {
  userId: string
}

const makeId = (prefix: string) =>
  `${prefix}-${crypto.randomUUID()}`

const newInstruction = (
  title = '新规范',
  content = '',
  mount: WorkflowInstructionItem['mount'] = 'prefix',
): WorkflowInstructionItem => ({
  id: makeId('instruction'),
  title,
  content,
  enabled: true,
  mount,
  role: 'system',
  examples: [],
})

const newExample = (): WorkflowExamplePair => ({
  id: makeId('example'),
  user: '',
  assistant: '',
})

const downloadJson = (filename: string, value: unknown) => {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

const stripKnownExtension = (name: string) =>
  name.replace(/\.(?:md|txt)$/i, '').trim() || name

const WorkflowInstructionSettingsPanel = ({ userId }: WorkflowInstructionSettingsPanelProps) => {
  const [config, setConfig] = useState<WorkflowInstructionConfig>(createDefaultWorkflowInstructionConfig)
  const [loading, setLoading] = useState(true)
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [presetName, setPresetName] = useState('')
  const instructionFileRef = useRef<HTMLInputElement | null>(null)
  const configFileRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    void loadWorkflowInstructionConfig(userId, { force: true })
      .then((next) => {
        if (!active) return
        setConfig(next)
        setDirty(false)
      })
      .catch((loadError: unknown) => {
        if (!active) return
        setError(loadError instanceof Error ? loadError.message : '读取工作流配置失败')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [userId])

  const mutate = (updater: (current: WorkflowInstructionConfig) => WorkflowInstructionConfig) => {
    setConfig((current) => normalizeWorkflowInstructionConfig(updater(current)))
    setDirty(true)
    setStatus('idle')
    setError(null)
  }

  const updateInstruction = (id: string, patch: Partial<WorkflowInstructionItem>) => {
    mutate((current) => ({
      ...current,
      items: current.items.map((item) => item.id === id ? { ...item, ...patch } : item),
    }))
  }

  const moveInstruction = (index: number, direction: -1 | 1) => {
    mutate((current) => {
      const target = index + direction
      if (target < 0 || target >= current.items.length) return current
      const items = [...current.items]
      const [item] = items.splice(index, 1)
      if (!item) return current
      items.splice(target, 0, item)
      return { ...current, items }
    })
  }

  const removeInstruction = (id: string) => {
    mutate((current) => ({
      ...current,
      items: current.items.filter((item) => item.id !== id),
      presets: current.presets.map((preset) => ({
        ...preset,
        instructionIds: preset.instructionIds.filter((instructionId) => instructionId !== id),
      })),
    }))
  }

  const updateExample = (
    instructionId: string,
    exampleId: string,
    patch: Partial<WorkflowExamplePair>,
  ) => {
    mutate((current) => ({
      ...current,
      items: current.items.map((item) => item.id === instructionId
        ? {
            ...item,
            examples: item.examples.map((example) => example.id === exampleId ? { ...example, ...patch } : example),
          }
        : item),
    }))
  }

  const addExample = (instructionId: string) => {
    mutate((current) => ({
      ...current,
      items: current.items.map((item) => item.id === instructionId
        ? { ...item, examples: [...item.examples, newExample()] }
        : item),
    }))
  }

  const removeExample = (instructionId: string, exampleId: string) => {
    mutate((current) => ({
      ...current,
      items: current.items.map((item) => item.id === instructionId
        ? { ...item, examples: item.examples.filter((example) => example.id !== exampleId) }
        : item),
    }))
  }

  const handleImportInstruction = async (file: File | null) => {
    if (!file) return
    setStatus('saving')
    setError(null)
    try {
      if (!/\.(?:md|txt)$/i.test(file.name)) {
        throw new Error('这里只接收 .md 或 .txt 规范文档')
      }
      const content = await file.text()
      const prefillFile = /(?:^|[-_.])(assistant[-_.]?)?prefill(?:[-_.]|$)/iu.test(file.name)
      const next = normalizeWorkflowInstructionConfig({
        ...config,
        items: [
          ...config.items,
          newInstruction(
            stripKnownExtension(file.name),
            content,
            prefillFile ? 'prefill' : 'prefix',
          ),
        ],
      })
      // Import is a destructive boundary on mobile: Android may recreate the PWA
      // after the system file picker returns. Persist immediately so a reload
      // cannot erase the newly imported block before the user presses Save.
      const saved = await saveWorkflowInstructionConfig(userId, next)
      setConfig(saved)
      setDirty(false)
      setStatus('saved')
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : '导入规范失败')
      setStatus('error')
    } finally {
      if (instructionFileRef.current) instructionFileRef.current.value = ''
    }
  }

  const handleImportConfig = async (file: File | null) => {
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text()) as unknown
      setConfig(normalizeWorkflowInstructionConfig(parsed))
      setDirty(true)
      setStatus('idle')
      setError(null)
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : '导入配置 JSON 失败')
      setStatus('error')
    } finally {
      if (configFileRef.current) configFileRef.current.value = ''
    }
  }

  const addPreset = () => {
    const name = presetName.trim()
    if (!name) {
      setError('先给方案起一个名字')
      return
    }
    const preset: WorkflowInstructionPreset = {
      id: makeId('preset'),
      name,
      instructionIds: config.items.filter((item) => item.enabled).map((item) => item.id),
    }
    mutate((current) => ({
      ...current,
      presets: [...current.presets, preset],
    }))
    setPresetName('')
  }

  const updatePreset = (presetId: string, patch: Partial<WorkflowInstructionPreset>) => {
    mutate((current) => ({
      ...current,
      presets: current.presets.map((preset) => preset.id === presetId ? { ...preset, ...patch } : preset),
    }))
  }

  const togglePresetInstruction = (preset: WorkflowInstructionPreset, instructionId: string) => {
    const nextIds = preset.instructionIds.includes(instructionId)
      ? preset.instructionIds.filter((id) => id !== instructionId)
      : [...preset.instructionIds, instructionId]
    updatePreset(preset.id, { instructionIds: nextIds })
  }

  const removePreset = (presetId: string) => {
    mutate((current) => {
      const sessionPresetIds = Object.fromEntries(
        Object.entries(current.sessionPresetIds).filter(([, id]) => id !== presetId),
      )
      return {
        ...current,
        presets: current.presets.filter((preset) => preset.id !== presetId),
        defaultPresetId: current.defaultPresetId === presetId ? null : current.defaultPresetId,
        sessionPresetIds,
      }
    })
  }

  const save = async () => {
    setStatus('saving')
    setError(null)
    try {
      const saved = await saveWorkflowInstructionConfig(userId, config)
      setConfig(saved)
      setDirty(false)
      setStatus('saved')
    } catch (saveError) {
      setStatus('error')
      setError(saveError instanceof Error ? saveError.message : '保存工作流配置失败')
    }
  }

  if (loading) {
    return <p className="workflow-instructions-status">正在读取工作流与规范…</p>
  }

  return (
    <div className="workflow-instructions-panel">
      <div className="workflow-instructions-toolbar">
        <input
          ref={instructionFileRef}
          className="workflow-file-input"
          type="file"
          accept=".md,.txt,text/markdown,text/plain"
          onChange={(event) => void handleImportInstruction(event.target.files?.[0] ?? null)}
        />
        <button type="button" className="ghost" onClick={() => instructionFileRef.current?.click()}>
          导入 .md / .txt
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => mutate((current) => ({ ...current, items: [...current.items, newInstruction()] }))}
        >
          手动新建
        </button>
        <input
          ref={configFileRef}
          className="workflow-file-input"
          type="file"
          accept=".json,application/json"
          onChange={(event) => void handleImportConfig(event.target.files?.[0] ?? null)}
        />
        <button type="button" className="ghost" onClick={() => configFileRef.current?.click()}>
          导入配置 JSON
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => downloadJson('veyr-workflow-instructions.json', config)}
        >
          导出配置 JSON
        </button>
      </div>
      <p className="workflow-instructions-status">
        拼装规则：Prompt / 示例 / 尾部提醒可以并列；Assistant Prefill 是单槽位。导入文件名含 prefill 的 .md/.txt 会自动放进 Prefill 槽。
      </p>

      <div className="workflow-default-preset">
        <label htmlFor="workflow-default-preset">新会话默认方案</label>
        <select
          id="workflow-default-preset"
          value={config.defaultPresetId ?? ''}
          onChange={(event) => mutate((current) => ({
            ...current,
            defaultPresetId: event.target.value || null,
          }))}
        >
          <option value="">自定义开关</option>
          {config.presets.map((preset) => (
            <option key={preset.id} value={preset.id}>{preset.name}</option>
          ))}
        </select>
        <p>每个聊天线程可以单独覆盖这个默认值；已绑定的线程互不影响。</p>
      </div>

      <div className="workflow-instruction-list">
        {config.items.length === 0 ? (
          <p className="workflow-empty">还没有外部规范。可以直接导入 Markdown / TXT，文件名会成为标题；导入后立即保存，不需要再点一次保存。</p>
        ) : null}
        {config.items.map((item, index) => (
          <details className="workflow-instruction-card" key={item.id} open>
            <summary>
              <span className="workflow-instruction-summary-main">
                <input
                  type="checkbox"
                  checked={item.enabled}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => updateInstruction(item.id, { enabled: event.target.checked })}
                  aria-label={`启用 ${item.title}`}
                />
                <strong>{item.title}</strong>
                <small>
                  {item.mount === 'prefix'
                    ? `顶部前置 · ${item.role}`
                    : item.mount === 'examples'
                      ? '固定流程示范'
                      : item.mount === 'prefill'
                        ? 'Assistant Prefill'
                        : '当前轮次尾部'}
                </small>
              </span>
              <span className="workflow-order-actions" onClick={(event) => event.preventDefault()}>
                <button type="button" className="ghost small" disabled={index === 0} onClick={() => moveInstruction(index, -1)}>↑</button>
                <button type="button" className="ghost small" disabled={index === config.items.length - 1} onClick={() => moveInstruction(index, 1)}>↓</button>
              </span>
            </summary>

            <div className="workflow-instruction-editor">
              <label>
                标题
                <input
                  value={item.title}
                  onChange={(event) => updateInstruction(item.id, { title: event.target.value })}
                />
              </label>
              <label>
                挂载位置
                <select
                  value={item.mount}
                  onChange={(event) => updateInstruction(item.id, {
                    mount: event.target.value as WorkflowInstructionItem['mount'],
                  })}
                >
                  <option value="prefix">顶部前置规范</option>
                  <option value="examples">固定流程示范</option>
                  <option value="tail">当前轮次尾部提醒</option>
                  <option value="prefill">Assistant Prefill · Provider 前最后追加</option>
                </select>
              </label>

              {item.mount === 'prefix' ? (
                <label>
                  消息身份
                  <select
                    value={item.role}
                    onChange={(event) => updateInstruction(item.id, {
                      role: event.target.value as WorkflowInstructionItem['role'],
                    })}
                  >
                    <option value="system">system</option>
                    <option value="developer">developer</option>
                  </select>
                  <span className="workflow-field-hint">不接受 developer 的上游会在转发层兼容降为 system。</span>
                </label>
              ) : null}

              {item.mount === 'prefill' ? (
                <label>
                  Assistant Prefill
                  <textarea
                    rows={5}
                    value={item.content}
                    onChange={(event) => updateInstruction(item.id, { content: event.target.value })}
                  />
                  <span className="workflow-field-hint">
                    只在真实 Provider 请求的最后一刻作为 assistant 前缀使用，不写进聊天历史、摘要或记忆。
                    同一方案若启用多个 Prefill，列表中更靠后的一个生效，其余只保留为可见配置。
                  </span>
                </label>
              ) : item.mount === 'examples' ? (
                <div className="workflow-example-list">
                  {item.examples.map((example, exampleIndex) => (
                    <div className="workflow-example-pair" key={example.id}>
                      <div className="workflow-example-heading">
                        <strong>示范 {exampleIndex + 1}</strong>
                        <button type="button" className="ghost danger" onClick={() => removeExample(item.id, example.id)}>删除示范</button>
                      </div>
                      <label>
                        user
                        <textarea
                          rows={4}
                          value={example.user}
                          onChange={(event) => updateExample(item.id, example.id, { user: event.target.value })}
                        />
                      </label>
                      <label>
                        assistant
                        <textarea
                          rows={5}
                          value={example.assistant}
                          onChange={(event) => updateExample(item.id, example.id, { assistant: event.target.value })}
                        />
                      </label>
                    </div>
                  ))}
                  <button type="button" className="ghost" onClick={() => addExample(item.id)}>添加一对 user / assistant</button>
                </div>
              ) : (
                <label>
                  {item.mount === 'prefix' ? '规范全文' : '尾部提醒全文'}
                  <textarea
                    rows={8}
                    value={item.content}
                    onChange={(event) => updateInstruction(item.id, { content: event.target.value })}
                  />
                </label>
              )}

              <button type="button" className="ghost danger" onClick={() => removeInstruction(item.id)}>
                删除这条规范
              </button>
            </div>
          </details>
        ))}
      </div>

      <section className="workflow-presets">
        <div className="workflow-presets-heading">
          <div>
            <h3>工作流方案</h3>
            <p>方案保存一组规范开关。当前每条规范的“启用”状态会作为新方案的初始集合。</p>
          </div>
          <div className="workflow-preset-create">
            <input
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
              placeholder="例如：翻译校对"
            />
            <button type="button" className="ghost" onClick={addPreset}>保存为方案</button>
          </div>
        </div>

        <div className="workflow-preset-list">
          {config.presets.map((preset) => (
            <article className="workflow-preset-card" key={preset.id}>
              <div className="workflow-preset-title-row">
                <input
                  value={preset.name}
                  onChange={(event) => updatePreset(preset.id, { name: event.target.value })}
                  aria-label="方案名称"
                />
                <button type="button" className="ghost danger" onClick={() => removePreset(preset.id)}>删除方案</button>
              </div>
              <div className="workflow-preset-checks">
                {config.items.map((item) => (
                  <label key={item.id}>
                    <input
                      type="checkbox"
                      checked={preset.instructionIds.includes(item.id)}
                      onChange={() => togglePresetInstruction(preset, item.id)}
                    />
                    <span>{item.title}</span>
                  </label>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="workflow-save-row">
        <button type="button" className="primary" disabled={!dirty || status === 'saving'} onClick={() => void save()}>
          {status === 'saving' ? '保存中…' : '保存工作流配置'}
        </button>
        {dirty ? <span className="workflow-instructions-status">有未保存修改</span> : null}
        {status === 'saved' ? <span className="workflow-instructions-status">已保存到云端与本地副本</span> : null}
        {error ? <span className="field-error">{error}</span> : null}
      </div>
    </div>
  )
}

export default WorkflowInstructionSettingsPanel
