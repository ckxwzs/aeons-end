import { hasMessageKey, t as translateMessage, useI18n, type MessageKey } from '../../i18n'
import {
  translateOnlineBoard,
  type OnlineBoardMessageKey,
} from '../../i18n/messages/online-board'
import type {
  OnlineAction,
  OnlineBreach,
  OnlineChoice,
  OnlineChoiceCard,
  OnlineChoiceOption,
  OnlineNemesis,
  OnlineNemesisCard,
  OnlinePlayer,
  OnlineSnapshot,
  OnlineSubBoardToken,
  OnlineSupplyPile,
  OnlineView,
} from '../../game/useOnlineRoom'
import type { Locale } from '../../i18n'
import type { MessageParams } from '../../i18n/messages/en'
import { displayAbilityName, displayCardName, displayLocalizedMageName, displayNemesisSpecificDeckLabel } from '../../i18n/display'
import { isEngineMessageKey, translateEngineText } from '../../i18n/engine'

export interface BoardBreach extends OnlineBreach {
  index?: number
  focusCount?: number
  focusToOpen?: number
  focusDirection?: string
  present?: boolean
  special?: string
}

export interface BoardHandCardDisplay {
  cardId: string
  instanceId?: string
  handIndex: number
  presentationKey?: string
  typeClass?: string
  isSpell?: boolean
  pending?: boolean
  selected?: boolean
  repeatConfirmation?: boolean
  endTurnActionAttention?: boolean
  heldForPlay?: boolean
}

export interface BoardConjuredCardDisplay {
  cardId: string
  instanceId?: string
  typeClass?: string
}

export interface BoardZoneCardDisplay {
  key: string
  motionKey: string
  ownerId?: string
  cardId: string
  instanceId?: string
  index: number
  typeClass: string
  occurrence?: number
  pending?: boolean
  selected?: boolean
  preppedAction?: boolean
  actionAvailable?: boolean
  endTurnActionAttention?: boolean
  heldForDeparture?: boolean
}

export interface BoardSwapZoneDisplay {
  id: string
  cards: BoardZoneCardDisplay[]
}

export interface BoardZonesView {
  hasSwapZone: boolean
  hasDevelopZone: boolean
  isDiscard: boolean
  isAutoDiscarding: boolean
  swapZoneOwners: BoardSwapZoneDisplay[]
  playedCards: BoardZoneCardDisplay[]
  discardCards: BoardZoneCardDisplay[]
  developCards: BoardZoneCardDisplay[]
}

export interface BoardInPlayCardDisplay {
  cardId: string
  instanceId?: string
  cardIndex: number
  typeClass: string
  actionAvailable: boolean
  requiredConfirmation: boolean
  endTurnActionAttention: boolean
  powerTokens: number
}

export interface BoardHandAreaView {
  hasSpecificDeck: boolean
  specificDeckName: string
  specificDeckCards: string[]
  specificDeckCount: number
  specificDeckTopImage?: string
  specificDeckBackImage?: string
  specificDeckTopIsVisible: boolean
  canBuyFirethorn: boolean
  specificDeckActionAttention: boolean
  mageFormSide?: 'giver' | 'taker'
  playerCardsInPlay: BoardInPlayCardDisplay[]
  deckCount: number
  deckBackImageUrl: string
  deckBackImageAlt: string
  discardCount: number
  discardTopCard: string | null
  discardTopInstanceId?: string
  pendingBoardDiscardArrival: { cardId: string; count: number; instanceId: string; sourceZone: string } | null
  recallAvailable: boolean
  recallActionAttention: boolean
  displayDeckCount?: number
  displayDiscardCount?: number
}

export interface BoardPlayer extends OnlinePlayer {
  maxHp?: number
  chargeThreshold?: number
  exhausted?: boolean
  inPlay?: string[]
  breaches: BoardBreach[]
  handCards?: BoardHandCardDisplay[]
  conjuredCard?: BoardConjuredCardDisplay | null
  inPlayCards?: BoardInPlayCardDisplay[]
  zones?: BoardZonesView
  handArea?: BoardHandAreaView
}

export interface BoardNemesisCard extends OnlineNemesisCard {
  position?: number
  underCards?: string[]
}

export interface BoardNemesis extends OnlineNemesis {
  maxHp?: number
  difficulty?: string
  playArea: BoardNemesisCard[]
  counters?: Record<string, number>
  corruptionDeckCount?: number
  setAsideCards?: BoardNemesisCard[]
}

export interface BoardAllocationTarget {
  id: string
  kind: string
  playerId?: string
  cardId?: string
  placedAt?: number
  tokenId?: string
  regionId?: string
  amount: number
}

export interface BoardChoice extends OnlineChoice {
  targets?: BoardAllocationTarget[]
}

export interface BoardEventZone {
  zone: string
  zoneId?: string
  ownerId?: string | null
}

export interface BoardCardEvent {
  seq: number
  kind: string
  reason: string
  cardId?: string
  hidden?: boolean
  source?: BoardEventZone
  destination?: BoardEventZone
  zone?: BoardEventZone
}

export interface BoardFeedbackEvent {
  kind: 'damage' | 'healing' | 'charge' | string
  targetId?: string
  playerId?: string
  amount: number
}

export interface BoardCardEventBatch {
  seq?: number
  actionSeq?: number
  actorSeat?: number
  events: BoardCardEvent[]
  feedback?: BoardFeedbackEvent[]
}

export interface BoardMarketSetCard {
  cardId: string
  instanceId?: string
  ownerId: string
  cardIndex: number
  actionAvailable?: boolean
}

export interface BoardMarketPile {
  pileIndex: number
  cardId: string
  remaining: number
  displayRemaining?: number
  affordable?: boolean
  developCost?: number
  decisionChoice?: boolean
  decisionRequired?: boolean
  decisionKind?: string
  canDevelop?: boolean
  endTurnAttention?: boolean
  motionKey?: string
  setCards?: BoardMarketSetCard[]
}

export interface BoardMarketView {
  canBuy: boolean
  decisionKind?: string
  requiredChoice?: boolean
  piles: BoardMarketPile[]
}

export interface BoardControlPlayerSummary {
  id: string
  mageName: string
  turnOrderTokenUrl?: string
  hp: number
  charge: number
  chargeThreshold: number
  handCount: number
  destroyedCount: number
  handGain: number
  chargeGain: number
  exhausted: boolean
  selected: boolean
  currentTurn: boolean
  turnMarkerArrival: boolean
  endTurnActionAttention: boolean
}

export interface BoardAetherSummary {
  regularAvail: number
  gemAether: number
  spellAether: number
  cardAether: number
  breachAether: number
  aetherTokens: number
}

export interface BoardDoomTokenTrack {
  imageUrl: string
  label: string
  count: number
}

export interface BoardControlsPresentation {
  players: BoardControlPlayerSummary[]
  phaseLabel?: string
  aether: BoardAetherSummary
  pulseTokenCount: number | null
  currentPlayerSelected: boolean
  castingPhase: boolean
  mainPhase: boolean
  canEndTurn: boolean
  canAffordCharge: boolean
  showFreeSpellCast: boolean
  canFreeSpellCast: boolean
  showAbility: boolean
  canActivateAbility: boolean
  doomTokenTrack: BoardDoomTokenTrack | null
  knowledgeCount: number | null
  endTurnWarningVisible: boolean
  endTurnActionSummary: string
  endTurnActionTargetId: string | null
  prepNoticeTone: 'warn' | 'info' | null
  prepNoticeTitle: string
  prepNoticeDetail: string
}

export interface BoardPlayerPresentation {
  handCards?: BoardHandCardDisplay[]
  conjuredCard?: BoardConjuredCardDisplay | null
  inPlayCards?: BoardInPlayCardDisplay[]
  zones?: BoardZonesView
  handArea?: BoardHandAreaView
}

export interface BoardPresentation {
  players?: Record<number, BoardPlayerPresentation>
  market?: BoardMarketView
  controls?: BoardControlsPresentation
}

export interface BoardMarketCell {
  pileIndex: number
  cardId?: string
  remaining: number
  displayRemaining: number
  affordable: boolean
  developCost?: number
  canDevelop: boolean
  decisionChoice: boolean
  decisionRequired: boolean
  decisionKind?: string
  endTurnAttention: boolean
  motionKey?: string
  setCards: BoardMarketSetCard[]
  buyEntry?: BoardActionEntry
  decideEntry?: BoardActionEntry
  developEntry?: BoardActionEntry
}

export interface BoardView extends Omit<OnlineView, 'players' | 'nemesis' | 'choice'> {
  graveholdMaxHp?: number
  players: BoardPlayer[]
  nemesis: BoardNemesis
  actions: OnlineAction[]
  choice?: BoardChoice
  powerTargets?: { instanceId: string; cardId: string; position: number }[]
  specificPurchase?: string
  cardEvents?: BoardCardEventBatch
  market?: BoardMarketView
}

export interface BoardSnapshot extends Omit<OnlineSnapshot, 'view'> {
  view: BoardView
}

export interface OnlinePowerTargetLike {
  instanceId: string
  cardId: string
  position: number
}

export interface BoardActionEntry {
  key: string
  action: OnlineAction
  type: string
  label: string
  answerKind?: string
  answer?: Record<string, unknown>
}

export interface BoardZoomTarget {
  cardId?: string
  imageUrl?: string
  alt: string
  title?: string
  rotation?: number
}

export interface HandActionGroup {
  play: BoardActionEntry[]
  prep: BoardActionEntry[]
}

export interface BreachActionGroup {
  focus?: BoardActionEntry
  open?: BoardActionEntry
}

export interface BoardSubBoardAllocation {
  add?: BoardActionEntry
  remove?: BoardActionEntry
  amount: number
}

function boardTokenLabel(token: string, locale: Locale): string {
  const labels: Record<string, [string, string]> = {
    husk: ['Husk', '幼虫'],
    blight: ['Blight', '污染'],
    position: ['Position', '位置'],
    nemesis: ['Nemesis', '天罚'],
    terror: ['Terror', '黄铜恐魔'],
  }
  const entry = labels[token]
  return entry ? entry[locale === 'zh' ? 1 : 0] : token
}

function localizeBoardParams(locale: Locale, params?: MessageParams): MessageParams {
  if (!params) return {}
  const result: MessageParams = { ...params }
  for (const key of ['card', 'sourceCard', 'targetCardId']) {
    const value = result[key]
    if (typeof value === 'string') {
      try {
        result[key] = displayCardName(value, locale)
      } catch {
        // Keep the raw value when it is not a known card id.
      }
    }
  }
  for (const key of ['mage', 'playerMageType']) {
    const value = result[key]
    if (typeof value === 'string') result[key] = displayLocalizedMageName(value, locale)
  }
  if (typeof result.abilityMage === 'string') {
    const ability = displayAbilityName(result.abilityMage, locale)
    if (ability) result.ability = ability
  }
  if (typeof result.deckOwner === 'string' && typeof result.deck === 'string') {
    result.deck = displayNemesisSpecificDeckLabel(result.deckOwner, result.deck, locale)
  }
  if (typeof result.token === 'string') result.token = boardTokenLabel(result.token, locale)
  return result
}

/** Translate an engine/UI message key, including keys stored only in the main tables. */
export function translateBoardText(
  locale: Locale,
  fallback: string,
  key: string | undefined,
  params?: MessageParams,
): string {
  if (!key) return fallback
  let translated: string | undefined
  if (isEngineMessageKey(key)) {
    translated = translateEngineText(locale, fallback, key, params)
  } else if (hasMessageKey(key)) {
    translated = translateMessage(key as MessageKey, localizeBoardParams(locale, params))
  }
  if (!translated || translated.length === 0 || translated.includes('undefined')) return fallback
  return translated
}

export function useBoardText() {
  const { locale } = useI18n()
  return (key: OnlineBoardMessageKey, params: MessageParams = {}) =>
    translateOnlineBoard(locale.value, key, params)
}

export type {
  OnlineAction,
  OnlineChoice,
  OnlineChoiceCard,
  OnlineChoiceOption,
  OnlineSubBoardToken,
  OnlineSupplyPile,
}
export type { Locale }
