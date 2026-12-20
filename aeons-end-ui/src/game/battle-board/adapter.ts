import type { InjectionKey } from 'vue'
import type {
  BoardPresentation,
  BoardView,
  OnlineAction,
} from '../../components/battle-board/types'

export type BattleBoardMode = 'local' | 'online'

export interface BattleBoardAdapter {
  mode: BattleBoardMode
  view: BoardView
  presentation?: BoardPresentation
  seatIndex: number
  seq: number
  connected: number[]
  disabled: boolean
  selectSeat?(seatIndex: number): void
  openPile?(pile: 'deck' | 'discard' | 'specific_deck' | 'player_cards_in_play'): void
  openTrinketDeck?(): void
  trinketDeckCount?(): number
  toggleBoardCard?(ownerId: string, zone: string, index: number, cardId: string): void
  requestEndTurn?(): void
  playAllGems?(): void
  toggleHelp?(): void
  openDestroyedCardsPile?(): void
  debugCastAnyPreppedSpell?(): void
  confirmRepeatedSpell?(): void
  clickDiscardCard?(index: number): void
  submit(action: OnlineAction): void | Promise<void>
}

export const BATTLE_BOARD_ADAPTER_KEY: InjectionKey<BattleBoardAdapter> = Symbol('battle-board-adapter')
