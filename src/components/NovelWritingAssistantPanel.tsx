import MarkdownRenderer from './MarkdownRenderer'
import type { NovelExplicitSuggestion } from '../lib/novelExplicitAssist'
import './NovelWritingAssistantPanel.css'

type WritingAssistMarker = {
  emoji: string
  label: string
  instruction: string
  enabled: boolean
}

type WritingAssistNote = {
  text: string
  reason: string
  createdAt: string
}

type WritingAssistMemory = {
  lockedTerms: string[]
  preferences: WritingAssistNote[]
  corrections: WritingAssistNote[]
  markers: WritingAssistMarker[]
}

type WritingAssistOption = {
  label: 'A' | 'B' | 'C'
  text: string
  note: string
}

type WritingAssistItem = {
  index: number
  marker: string
  source: string
  options: WritingAssistOption[]
}

type ModelOption = {
  providerId: string
  modelId: string
  displayName?: string | null
  providerDisplayName?: string | null
}

type CompanionOption = {
  id: string
  displayName: string
}

type NovelWritingAssistantPanelProps = {
  memory: WritingAssistMemory
  selectedStyleSkillNames: string[]
  effectiveExplicitModel: string
  explicitRouteValue: string
  modelOptions: ModelOption[]
  onChangeExplicitRoute: (value: string) => void
  explicitGenerating: boolean
  onGenerateExplicit: () => void
  onOpenStyleForge: () => void
  onUseLastParagraph: () => void
  onUseWholeChapter: () => void
  onUsePageSelection: () => void

  assistText: string
  onAssistTextChange: (value: string) => void
  assistQuestion: string
  onAssistQuestionChange: (value: string) => void

  markers: WritingAssistMarker[]
  onMarkerChange: (index: number, patch: Partial<WritingAssistMarker>) => void
  onMoveMarker: (index: number, direction: -1 | 1) => void
  onDeleteMarker: (index: number) => void
  newMarkerEmoji: string
  newMarkerLabel: string
  newMarkerInstruction: string
  onNewMarkerEmojiChange: (value: string) => void
  onNewMarkerLabelChange: (value: string) => void
  onNewMarkerInstructionChange: (value: string) => void
  onAddMarker: () => void
  onSaveMarkers: () => void
  memorySaving: boolean

  companionId: string
  companionOptions: CompanionOption[]
  onCompanionChange: (value: string) => void

  verificationEnabled: boolean
  literaryEnabled: boolean
  onToggleVerification: () => void
  onToggleLiterary: () => void
  assistGenerating: boolean
  onGenerateAssist: () => void

  assistError: string | null
  explicitError: string | null
  notice: string | null

  explicitSuggestions: NovelExplicitSuggestion[]
  onUseExplicitSuggestion: (instruction: string) => void

  assistItems: WritingAssistItem[]
  onUseAssistOption: (text: string) => void
  companionNote: string

  memoryInput: string
  memoryReason: string
  onMemoryInputChange: (value: string) => void
  onMemoryReasonChange: (value: string) => void
  onSaveLockedTerm: () => void
  onSavePreference: () => void
  onSaveCorrection: () => void
  onRemoveLockedTerm: (term: string) => void
}

const NovelWritingAssistantPanel = ({
  memory,
  selectedStyleSkillNames,
  effectiveExplicitModel,
  explicitRouteValue,
  modelOptions,
  onChangeExplicitRoute,
  explicitGenerating,
  onGenerateExplicit,
  onOpenStyleForge,
  onUseLastParagraph,
  onUseWholeChapter,
  onUsePageSelection,
  assistText,
  onAssistTextChange,
  assistQuestion,
  onAssistQuestionChange,
  markers,
  onMarkerChange,
  onMoveMarker,
  onDeleteMarker,
  newMarkerEmoji,
  newMarkerLabel,
  newMarkerInstruction,
  onNewMarkerEmojiChange,
  onNewMarkerLabelChange,
  onNewMarkerInstructionChange,
  onAddMarker,
  onSaveMarkers,
  memorySaving,
  companionId,
  companionOptions,
  onCompanionChange,
  verificationEnabled,
  literaryEnabled,
  onToggleVerification,
  onToggleLiterary,
  assistGenerating,
  onGenerateAssist,
  assistError,
  explicitError,
  notice,
  explicitSuggestions,
  onUseExplicitSuggestion,
  assistItems,
  onUseAssistOption,
  companionNote,
  memoryInput,
  memoryReason,
  onMemoryInputChange,
  onMemoryReasonChange,
  onSaveLockedTerm,
  onSavePreference,
  onSaveCorrection,
  onRemoveLockedTerm,
}: NovelWritingAssistantPanelProps) => {
  return (
    <section className="novel-writing-studio" aria-label="写作辅助">
      <header className="novel-writing-studio__header">
        <div>
          <strong>✍️ 写作辅助</strong>
          <p>始终显示。直接取本章文字、粘贴片段，或用标记指定要处理的位置。</p>
        </div>
        <span className="novel-writing-studio__memory-count">
          锁定 {memory.lockedTerms.length} · 偏好 {memory.preferences.length} · 纠正 {memory.corrections.length}
        </span>
      </header>

      <div className="novel-writing-studio__toolbar">
        <button type="button" className="novel-writing-studio__btn" onClick={onOpenStyleForge}>
          📜 文风{selectedStyleSkillNames.length ? ` · ${selectedStyleSkillNames.length}` : ''}
        </button>

        <label className="novel-writing-studio__model">
          <span>🔥 Explicit 模型</span>
          <select
            value={explicitRouteValue}
            onChange={(event) => onChangeExplicitRoute(event.target.value)}
            title={`当前实际 Explicit：${effectiveExplicitModel}`}
          >
            <option value="">继承全局写作模型</option>
            {modelOptions.map((item) => (
              <option key={`${item.providerId}::${item.modelId}`} value={`${item.providerId}::${item.modelId}`}>
                {item.displayName || item.modelId}{item.providerDisplayName ? ` · ${item.providerDisplayName}` : ''}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="novel-writing-studio__btn"
          onClick={onGenerateExplicit}
          disabled={explicitGenerating}
          title={`当前 Explicit 模型：${effectiveExplicitModel}`}
        >
          {explicitGenerating ? '🔥 生成中…' : '🔥 Explicit'}
        </button>

        <button type="button" className="novel-writing-studio__btn novel-writing-studio__btn--primary" onClick={onUseLastParagraph}>
          取最后一段
        </button>
        <button type="button" className="novel-writing-studio__btn" onClick={onUseWholeChapter}>
          取本章全部
        </button>
        <button type="button" className="novel-writing-studio__btn novel-writing-studio__desktop-only" onClick={onUsePageSelection}>
          读取页面选区
        </button>
      </div>

      <div className="novel-writing-studio__input-stack">
        <label>
          <span>要处理的文字</span>
          <textarea
            rows={6}
            value={assistText}
            onChange={(event) => onAssistTextChange(event.target.value)}
            placeholder="把要找词、改句、调语感或核准表达的文字放这里。"
          />
        </label>
        <label>
          <span>整体要求（可选）</span>
          <textarea
            rows={3}
            value={assistQuestion}
            onChange={(event) => onAssistQuestionChange(event.target.value)}
            placeholder="例如：保留语义，只调整节奏；或让某一处更准确。原文已有标记时可以留空。"
          />
        </label>
      </div>

      <section className="novel-writing-studio__section">
        <div className="novel-writing-studio__section-head">
          <div>
            <h4>标记定义</h4>
            <p>emoji 的含义由咪咪定义；开关只影响本轮 Writing Assist。</p>
          </div>
          <button type="button" className="novel-writing-studio__btn" onClick={onSaveMarkers} disabled={memorySaving}>
            保存标记
          </button>
        </div>

        <div className="novel-writing-studio__marker-list">
          {markers.map((marker, index) => (
            <div className="novel-writing-studio__marker-row" key={`${marker.emoji}-${index}`}>
              <input
                aria-label={`标记 ${index + 1} emoji`}
                value={marker.emoji}
                onChange={(event) => onMarkerChange(index, { emoji: event.target.value })}
              />
              <input
                aria-label={`标记 ${index + 1} 名称`}
                value={marker.label}
                onChange={(event) => onMarkerChange(index, { label: event.target.value })}
              />
              <input
                aria-label={`标记 ${index + 1} 含义`}
                value={marker.instruction}
                onChange={(event) => onMarkerChange(index, { instruction: event.target.value })}
              />
              <div className="novel-writing-studio__marker-actions">
                <button type="button" onClick={() => onMoveMarker(index, -1)} disabled={index === 0}>↑</button>
                <button type="button" onClick={() => onMoveMarker(index, 1)} disabled={index === markers.length - 1}>↓</button>
                <button type="button" onClick={() => onMarkerChange(index, { enabled: !marker.enabled })}>
                  {marker.enabled ? '开' : '关'}
                </button>
                <button type="button" onClick={() => onDeleteMarker(index)}>删</button>
              </div>
            </div>
          ))}
        </div>

        <div className="novel-writing-studio__marker-new">
          <input value={newMarkerEmoji} onChange={(event) => onNewMarkerEmojiChange(event.target.value)} placeholder="emoji" />
          <input value={newMarkerLabel} onChange={(event) => onNewMarkerLabelChange(event.target.value)} placeholder="名称" />
          <input value={newMarkerInstruction} onChange={(event) => onNewMarkerInstructionChange(event.target.value)} placeholder="这个标记要模型做什么" />
          <button type="button" className="novel-writing-studio__btn" onClick={onAddMarker}>添加</button>
        </div>
      </section>

      <div className="novel-writing-studio__controls">
        <label className="novel-writing-studio__companion">
          <span>陪写角色</span>
          <select value={companionId} onChange={(event) => onCompanionChange(event.target.value)}>
            <option value="none">无 · 只看 Writing Assist 结果</option>
            <option value="veyr">Veyr</option>
            {companionOptions.map((card) => (
              <option key={card.id} value={`rp:${card.id}`}>RP · {card.displayName}</option>
            ))}
          </select>
        </label>

        <div className="novel-writing-studio__switches">
          <button
            type="button"
            role="switch"
            aria-checked={verificationEnabled}
            className={verificationEnabled ? 'novel-writing-studio__btn novel-writing-studio__btn--primary' : 'novel-writing-studio__btn'}
            onClick={onToggleVerification}
          >
            查证 {verificationEnabled ? '开' : '关'}
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={literaryEnabled}
            className={literaryEnabled ? 'novel-writing-studio__btn novel-writing-studio__btn--primary' : 'novel-writing-studio__btn'}
            onClick={onToggleLiterary}
          >
            文学参考 {literaryEnabled ? '开' : '关'}
          </button>
          <button
            type="button"
            className="novel-writing-studio__btn novel-writing-studio__btn--primary"
            onClick={onGenerateAssist}
            disabled={assistGenerating || !assistText.trim()}
          >
            {assistGenerating ? '逐处生成中…' : '逐处生成 A/B/C'}
          </button>
        </div>
      </div>

      {assistError ? <p className="novel-writing-studio__error">{assistError}</p> : null}
      {explicitError ? <p className="novel-writing-studio__error">{explicitError}</p> : null}
      {notice ? <p className="novel-writing-studio__notice">{notice}</p> : null}

      {explicitSuggestions.length > 0 ? (
        <section className="novel-writing-studio__section">
          <div className="novel-writing-studio__section-head">
            <div>
              <h4>🔥 Explicit · 当前小说路线</h4>
              <p>只生成路线；选中后放进导演指令。</p>
            </div>
          </div>
          <div className="novel-writing-studio__explicit-grid">
            {explicitSuggestions.map((item, index) => (
              <article key={`${item.title}-${index}`} className="novel-writing-studio__result-card">
                <strong>{String.fromCharCode(65 + index)}. {item.title}</strong>
                <p>{item.description}</p>
                <details>
                  <summary>导演指令</summary>
                  <p>{item.directorInstruction}</p>
                </details>
                <button
                  type="button"
                  className="novel-writing-studio__btn novel-writing-studio__btn--primary"
                  onClick={() => onUseExplicitSuggestion(item.directorInstruction)}
                >
                  填入导演指令
                </button>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {assistItems.length > 0 ? (
        <section className="novel-writing-studio__section">
          <div className="novel-writing-studio__section-head">
            <div>
              <h4>Writing Assist 结果</h4>
              <p>每一处保留 A / B / C 三个方向。</p>
            </div>
          </div>
          <div className="novel-writing-studio__result-list">
            {assistItems.map((item) => (
              <article key={`${item.index}-${item.marker}-${item.source}`} className="novel-writing-studio__result-group">
                <div className="novel-writing-studio__result-title">
                  <strong>{item.index}. {item.marker || '全文'}</strong>
                  <span>{item.source}</span>
                </div>
                <div className="novel-writing-studio__option-grid">
                  {item.options.map((option) => (
                    <div key={option.label} className="novel-writing-studio__result-card">
                      <div className="novel-writing-studio__result-title">
                        <strong>{option.label}</strong>
                        <button type="button" className="novel-writing-studio__btn" onClick={() => onUseAssistOption(option.text)}>
                          放回辅助框
                        </button>
                      </div>
                      <p>{option.text}</p>
                      {option.note ? <small>{option.note}</small> : null}
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {companionNote ? (
        <section className="novel-writing-studio__companion-note">
          <strong>陪写感想</strong>
          <MarkdownRenderer content={companionNote} />
        </section>
      ) : null}

      <section className="novel-writing-studio__section">
        <div className="novel-writing-studio__section-head">
          <div>
            <h4>本书写作记忆</h4>
            <p>只写入当前书的 model_config。</p>
          </div>
        </div>

        {memory.lockedTerms.length > 0 ? (
          <div className="novel-writing-studio__chips">
            {memory.lockedTerms.map((term) => (
              <button
                key={term}
                type="button"
                className="novel-writing-studio__chip"
                onClick={() => onRemoveLockedTerm(term)}
                disabled={memorySaving}
                title="点击解除锁定"
              >
                🔒 {term} ×
              </button>
            ))}
          </div>
        ) : null}

        <div className="novel-writing-studio__memory-inputs">
          <input
            value={memoryInput}
            onChange={(event) => onMemoryInputChange(event.target.value)}
            placeholder="要锁定的词 / 要记住的偏好 / 这次纠正"
          />
          <input
            value={memoryReason}
            onChange={(event) => onMemoryReasonChange(event.target.value)}
            placeholder="理由或说明（可选）"
          />
        </div>

        <div className="novel-writing-studio__switches">
          <button type="button" className="novel-writing-studio__btn" onClick={onSaveLockedTerm} disabled={memorySaving || !memoryInput.trim()}>
            🔒 保留
          </button>
          <button type="button" className="novel-writing-studio__btn" onClick={onSavePreference} disabled={memorySaving || !memoryInput.trim()}>
            ✓ 记住偏好
          </button>
          <button type="button" className="novel-writing-studio__btn" onClick={onSaveCorrection} disabled={memorySaving || !memoryInput.trim()}>
            ↩ 记住这次纠正
          </button>
        </div>
      </section>
    </section>
  )
}

export default NovelWritingAssistantPanel
