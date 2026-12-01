import GameSystemModal from './GameSystemModal'

type GameSettingsOverlayProps = {
  onClose: () => void
  onSwitchToPhoneMode: () => void
  onOpenSharedSettings: () => void
}

const GameSettingsOverlay = ({ onClose, onSwitchToPhoneMode, onOpenSharedSettings }: GameSettingsOverlayProps) => (
  <GameSystemModal
    title="小屋设置"
    ariaLabel="小屋设置"
    subtitle="小屋沿用 Veyr 的视觉与模型配置，不再维护另一套旧主题设置。"
    onClose={onClose}
    contentClassName="game-system-modal__content--settings"
    footer={
      <>
        <button type="button" className="game-settings-action game-settings-action--secondary" onClick={onClose}>
          返回小屋
        </button>
        <button type="button" className="game-settings-action game-settings-action--primary" onClick={onSwitchToPhoneMode}>
          返回标准界面
        </button>
      </>
    }
  >
    <div className="game-system-modal__content-shell game-settings-layout">
      <section className="game-settings-section" aria-label="小屋显示说明">
        <p className="game-settings-section__title">小屋界面</p>
        <p className="game-shared-settings-entry__text">当前使用 Veyr Nightmist / 暮羽紫 / 黄铜色板；Veyr 与橡父的像素角色保留在场景中。</p>
      </section>

      <section className="game-settings-section game-settings-section--shared" aria-label="模型与通用设置">
        <p className="game-settings-section__title">模型与通用设置</p>
        <p className="game-shared-settings-entry__text">聊天、识图、生图、摘要、记忆和 Provider Key 都在统一设置页维护，小屋直接复用这些配置。</p>
        <button type="button" className="game-settings-action game-settings-action--secondary" onClick={onOpenSharedSettings}>
          打开统一设置
        </button>
      </section>
    </div>
  </GameSystemModal>
)

export default GameSettingsOverlay
