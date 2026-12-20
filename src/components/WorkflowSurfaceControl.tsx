import { useMemo, useState } from 'react'
import type { WorkflowInstructionConfig } from '../lib/workflowInstructions'
import { setSurfaceWorkflowSelection } from '../storage/workflowInstructions'
import './WorkflowSurfaceControl.css'

type Props = {
  userId: string
  config: WorkflowInstructionConfig
  surfaceKeys: string[]
  label?: string
}

const selectionForKey = (config: WorkflowInstructionConfig, key: string) => {
  if (config.sessionDisabled[key] === true) return 'off'
  if (!Object.prototype.hasOwnProperty.call(config.sessionPresetIds, key)) return 'inherit'
  const value = config.sessionPresetIds[key]
  return value === null ? 'custom' : `preset:${value}`
}

const WorkflowSurfaceControl = ({ userId, config, surfaceKeys, label = '工作流指令' }: Props) => {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inheritedName = config.defaultPresetId
    ? config.presets.find((preset) => preset.id === config.defaultPresetId)?.name ?? '默认方案'
    : '全部已启用指令'
  const value = useMemo(() => {
    const values = [...new Set(surfaceKeys.map((key) => selectionForKey(config, key)))]
    return values.length === 1 ? values[0] : 'mixed'
  }, [config, surfaceKeys])

  const apply = async (next: string) => {
    setSaving(true)
    setError(null)
    try {
      const selection = next === 'off'
        ? 'off' as const
        : next.startsWith('preset:')
          ? { presetId: next.slice('preset:'.length) }
          : 'inherit' as const
      await setSurfaceWorkflowSelection(userId, surfaceKeys, selection)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '工作流设置保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="workflow-surface-control" aria-label={label}>
      <div className="workflow-surface-control__copy">
        <strong>{label}</strong>
        <span>继承全局 / 关闭 / 指定方案</span>
      </div>
      <select
        value={value}
        disabled={saving}
        onChange={(event) => { void apply(event.target.value) }}
        aria-label={label}
      >
        {value === 'mixed' ? <option value="mixed" disabled>当前子功能设置不一致</option> : null}
        {value === 'custom' ? <option value="custom" disabled>沿用旧的自定义开关</option> : null}
        <option value="inherit">继承全局 · {inheritedName}</option>
        <option value="off">关闭</option>
        {config.presets.map((preset) => (
          <option key={preset.id} value={`preset:${preset.id}`}>{preset.name}</option>
        ))}
      </select>
      {error ? <small className="workflow-surface-control__error">{error}</small> : null}
    </section>
  )
}

export default WorkflowSurfaceControl
