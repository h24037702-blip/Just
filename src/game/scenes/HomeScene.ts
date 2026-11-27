import Phaser from 'phaser'
import { MINI_MEADOW_GRASS_TILE_URI } from '../assets/miniMeadowGrass'
import { EventBus, GAME_EVENTS } from '../EventBus'
import { MINI_MEADOW_GRASS_TILE_URI } from '../assets/miniMeadowGrass'

const FLOOR_KEY = 'floor_tile'
const CHUAN_KEY = 'chuan1'
const SYZYGY_KEY = 'syzygy1'

export class HomeScene extends Phaser.Scene {
  private playerSprite?: Phaser.GameObjects.Image
  private syzygySprite?: Phaser.GameObjects.Image

  private getSpriteCanvasAnchor(sprite: Phaser.GameObjects.Image) {
    const bounds = sprite.getBounds()

    return {
      x: bounds.x + bounds.width * 0.5,
      y: bounds.top,
      width: bounds.width,
      height: bounds.height,
      sceneWidth: this.scale.width,
      sceneHeight: this.scale.height,
    }
  }

  constructor() {
    super('HomeScene')
  }

  preload() {
    const baseUrl = import.meta.env.BASE_URL
    const normalizedBaseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
    const assetBase = `${normalizedBaseUrl}assets/game/`

    this.load.image(FLOOR_KEY, MINI_MEADOW_GRASS_TILE_URI)
    this.load.image(CHUAN_KEY, `${assetBase}chuan1.png`)
    this.load.image(SYZYGY_KEY, `${assetBase}syzygy1.png`)
  }

  private emitPlayerPosition() {
    if (!this.playerSprite) {
      return
    }
    const bounds = this.playerSprite.getBounds()

    EventBus.emit(GAME_EVENTS.PLAYER_POSITION_UPDATE, {
      x: bounds.x + bounds.width * 0.5,
      y: bounds.top,
      sceneWidth: this.scale.width,
      sceneHeight: this.scale.height,
    })
  }

  private emitSyzygyPosition() {
    if (!this.syzygySprite) {
      return
    }
    const bounds = this.syzygySprite.getBounds()

    EventBus.emit(GAME_EVENTS.SYZYGY_POSITION_UPDATE, {
      x: bounds.x + bounds.width * 0.5,
      y: bounds.top,
      sceneWidth: this.scale.width,
      sceneHeight: this.scale.height,
    })
  }

  /**
   * Keep Veyr and Voss readable on narrow phones and after viewport resize.
   * Both source sprites are 64px and normally render at 2x, so a minimum
   * 72px half-spacing leaves ~16px between their 128px display bounds.
   */
  private layoutCharacters() {
    if (!this.playerSprite || !this.syzygySprite) {
      return
    }

    const { width, height } = this.scale
    const centerX = Math.round(width * 0.5)
    const baseY = Math.round(height * 0.72)
    const desiredSpacing = Math.min(220, width * 0.18)
    const minimumSpacing = 72
    const edgeSafeMaximum = Math.max(minimumSpacing, centerX - 64 - 8)
    const spacing = Math.round(Math.min(edgeSafeMaximum, Math.max(minimumSpacing, desiredSpacing)))

    this.playerSprite.setPosition(centerX - spacing, baseY)
    this.syzygySprite.setPosition(centerX + spacing, baseY)

    this.emitSyzygyPosition()
    this.emitPlayerPosition()
  }

  create() {
    const { width, height } = this.scale

    this.add.tileSprite(0, 0, width, height, FLOOR_KEY).setOrigin(0, 0)

    const centerX = Math.round(width * 0.5)
    const baseY = Math.round(height * 0.72)

    this.playerSprite = this.add
      .image(centerX, baseY, CHUAN_KEY)
      .setOrigin(0.5, 1)
      .setScale(2)

    this.syzygySprite = this.add
      .image(centerX, baseY, SYZYGY_KEY)
      .setOrigin(0.5, 1)
      .setScale(2)

    this.syzygySprite.setInteractive({ useHandCursor: true })
    this.syzygySprite.on('pointerover', () => {
      this.syzygySprite?.setTint(0x75878d)
    })
    this.syzygySprite.on('pointerout', () => {
      this.syzygySprite?.clearTint()
    })
    this.syzygySprite.on('pointerdown', () => {
      if (!this.syzygySprite) {
        return
      }

      EventBus.emit(GAME_EVENTS.OPEN_NPC_ACTIONS, {
        npcId: 'syzygy',
        anchor: this.getSpriteCanvasAnchor(this.syzygySprite),
      })
    })

    this.layoutCharacters()
    this.scale.on('resize', () => {
      this.layoutCharacters()
    })
  }
}
