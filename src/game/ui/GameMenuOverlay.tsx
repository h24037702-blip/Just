import GameSystemModal from './GameSystemModal'

export type GameFeatureId = 'snacks' | 'syzygy' | 'checkin' | 'export'

type MenuEntry = {
  id: GameFeatureId
  title: string
  description: string
}

type GameMenuOverlayProps = {
  onClose: () => void
  onOpenFeature: (featureId: GameFeatureId) => void
  hasUnreadLetters: boolean
}

const GAME_MENU_ENTRIES: MenuEntry[] = [
  { id: 'snacks', title: '语言练习', description: '找词、句式、语感与自由写作。' },
  { id: 'syzygy', title: 'Veyr 动态', description: '从游戏模式查看 Veyr 的短观察与回复。' },
  { id: 'export', title: '数据导出', description: '以游戏模式外壳进入数据导出功能。' },
]

const GameMenuOverlay = ({ onClose, onOpenFeature, hasUnreadLetters }: GameMenuOverlayProps) => {
  return (
    <GameSystemModal
      title="小屋菜单"
      ariaLabel="小屋菜单"
      subtitle="从小屋直接进入常用功能。"
      onClose={onClose}
      contentClassName="game-system-modal__content--menu"
    >
      <div className="game-system-modal__content-shell">
        <section className="game-settings-section" aria-label="小屋菜单入口">
          <p className="game-menu-section__title">小屋快捷入口</p>
          <p className="game-menu-section__hint">
            常用功能留在同一个小屋面板里，内容较多时在面板内部滚动。
            {hasUnreadLetters ? <span className="game-menu-section__badge">新来信</span> : null}
          </p>
        </section>

        <div className="game-overlay-list game-overlay-list--scrollable">
          {GAME_MENU_ENTRIES.map((entry) => (
            <article key={entry.id} className="game-overlay-card game-overlay-card--menu">
              <div className="game-overlay-card__body">
                <h3>{entry.title}</h3>
                <p>{entry.description}</p>
              </div>
              <button type="button" className="game-overlay-card__button" onClick={() => onOpenFeature(entry.id)}>
                打开
              </button>
            </article>
          ))}
        </div>
      </div>
    </GameSystemModal>
  )
}

export default GameMenuOverlay
