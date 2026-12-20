import { computed, watch } from 'vue'
import type { GameState, PendingDecision, PlayerState } from '@engine/types'
import {
  canActivateAbilityDuringMain,
  canGainCharge,
  getAllRemainingConditional,
  getBuyableCards,
  getConditionalAetherByType,
  getDevelopActions,
  getDevelopZoneCards,
  getGameZoneVisibility,
  getPlayerCardInPlayActions,
  getPlayerCardInstanceZone,
  getPreppedCardActions,
  getPreppedSpellChoices,
  getRecallActions,
  getSharedDevelopCardInstanceZone,
  getSpendableAether,
  getSupplyMechanics,
  getTotalAether,
} from '@engine/engine'
import { getCard, MAGES } from '@engine/data'
import {
  mageTokenImageUrl,
  playerDeckCardBackUrl,
  playerTurnOrderTokenUrl,
  specificDeckBackUrl,
  specificDeckCardImageUrl,
  trinketDeckBackUrl,
} from '../../card-images'
import { displayMageSpecificDeckName, displayLocalizedMageName } from '../../i18n/display'
import { t as translate, useI18n } from '../../i18n'
import type {
  BoardAllocationTarget,
  BoardChoice,
  BoardAetherSummary,
  BoardControlPlayerSummary,
  BoardControlsPresentation,
  BoardConjuredCardDisplay,
  BoardHandAreaView,
  BoardHandCardDisplay,
  BoardInPlayCardDisplay,
  BoardMarketPile,
  BoardMarketSetCard,
  BoardMarketView,
  BoardNemesis,
  BoardPlayer,
  BoardPlayerPresentation,
  BoardPresentation,
  BoardView,
  BoardZoneCardDisplay,
  BoardZonesView,
  BoardZoomTarget,
  BoardSwapZoneDisplay,
  OnlineAction,
  OnlinePowerTargetLike,
  OnlineSupplyPile,
} from '../../components/battle-board/types'
import { translateBoardText } from '../../components/battle-board/types'
import type { BattleBoardAdapter } from './adapter'
import { availableAetherForLocal, localActionsFor } from './local-actions'
import { projectLocalCardEvents } from './card-events'

type AnyRecord = Record<string, any>

const HIDDEN_CARD = 'unknown'

const PUBLIC_AUXILIARY_PILES: Record<string, { deck?: string; discard?: string }> = {
  rageborne: { deck: 'strikeDeck' },
  prince_of_gluttons: { deck: 'strikeDeck' },
  crooked_mask: { deck: 'corruptionDeck' },
  crooked_mask_core: { deck: 'corruptionDeck' },
  oracle_of_filth: { deck: 'strikeDeck' },
  twice_dead_prophet: { deck: 'strikeDeck' },
  the_timeless: { deck: 'strikeDeck', discard: 'strikeDiscard' },
  the_terror_in_brass: { deck: 'strikeDeck' },
  horde_crone: { deck: 'strikeDeck', discard: 'strikeDiscard' },
  blight_lord: { deck: 'strikeDeck' },
}

const PUBLIC_COUNTERS = ['fury', 'nemesis', 'unleash']

interface LocalActionObserverRecord {
  seq: number
  actorPlayerId: string
  events: AnyRecord[]
}
interface LocalActionObserverStore {
  seq: number
  byGame: WeakMap<object, LocalActionObserverRecord>
}
const localActionObserverKey = Symbol.for('aeons-end.local-action-observer')
function localActionObserverStore(): LocalActionObserverStore {
  const holder = globalThis as unknown as Record<symbol, LocalActionObserverStore | undefined>
  holder[localActionObserverKey] ??= { seq: 0, byGame: new WeakMap() }
  return holder[localActionObserverKey]!
}

export interface LocalGameApi {
  state: {
    game: GameState | null
    phase: string
    selectedPlayer: string
    log: unknown[]
    cardMotionBatchActive?: boolean
    cardPileDisplayOverrides?: AnyRecord
    endTurnActionHint?: AnyRecord | null
    handPlayPresentation?: AnyRecord | null
    handDiscardPresentation?: AnyRecord | null
    pendingPlayCardDecisionRelease?: AnyRecord | null
    pendingBoardCards?: AnyRecord[]
    discardRemaining?: string[]
    discardAutoResolving?: boolean
    swapZoneDisplayHolds?: AnyRecord
    swapZoneCardKeys?: AnyRecord
    deckPileDisplayOverrides?: AnyRecord
    deckDisplayOverride?: AnyRecord | null
    discardPileDisplayOverrides?: AnyRecord
    discardTopDisplayOverride?: AnyRecord | null
    drawPhaseHandGainTotals?: Record<string, number>
    turnTransitionActive?: boolean
    autoEndWaitPending?: boolean
    viewPile?: string | null
    helpOpen?: boolean
    exitPrompt?: boolean
    debugOpen?: boolean
    debugFreeSpellCastEnabled?: boolean
    endTurnWarningVisible?: boolean
    mainPhaseBlockedCards?: Array<{ cardId: string; breachIndex: number }>
    passivePrepHint?: AnyRecord | null
  }
  selectPlayer(id: string): void
  playCard(index: number): void | Promise<void>
  prepSpell(index: number, breachIndex: number): void | Promise<void>
  castSpell(breachIndex: number, spellIndex?: number): void | Promise<void>
  buyCard(pileIndex: number): void | Promise<void>
  buyNemesisSpecificTopCard(): void | Promise<void>
  gainCharge(amount?: number): void | Promise<void>
  focusBreach(breachIndex: number): void | Promise<void>
  openBreach(breachIndex: number): void | Promise<void>
  activateAbility(): void | Promise<void>
  activatePreppedCardAction(choice: unknown): void | Promise<void>
  activatePreppedSpellAction(breachIndex: number, spellIndex: number): void | Promise<void>
  activatePlayerCardInPlayAction(cardIndex: number, ownerId?: string): void | Promise<void>
  discardNemesisCard(instanceId: string): void | Promise<void>
  developCard(source: 'supply' | 'develop_zone', index: number): void | Promise<void>
  activateRecall(discardIndex: number, playerId?: string): void | Promise<void>
  gainFirethornTopCard(): void | Promise<void>
  placeNemesisSubBoardToken(regionId: string): void | Promise<void>
  toMainPhase(): void | Promise<void>
  endTurn(): void | Promise<void>
  resolveDecision(answer: unknown): void | Promise<void>
  openPile?(pile: 'deck' | 'discard'): void
  openSpecificDeckPile?(): void
  openTrinketDeckPile?(): void
  openPlayerCardsInPlayPile?(): void
  openDestroyedCardsPile?(): void
  getBoardCardSelection?(playerId: string, zone: string, index: number, cardId: string): AnyRecord | null
  togglePendingBoardCard?(selection: unknown): void
  requestEndTurn?(): void
  playAllGems?(): void
  toggleHelp?(): void
  debugCastAnyPreppedSpell?(): void
  confirmRepeatedSpell?(): void
  clickDiscardCard?(index: number): void
}

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function optionalFinite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function materializeCardInstances(game: GameState): void {
  for (const player of game.players ?? []) {
    for (const zone of ['hand', 'player_cards_in_play', 'swap_zone', 'played_this_turn', 'discard', 'deck', 'specific_deck', 'destroyed'] as const) {
      getPlayerCardInstanceZone(game, player.id, zone)
    }
  }
  getSharedDevelopCardInstanceZone(game)
}

function plainGame(game: GameState): GameState {
  return JSON.parse(JSON.stringify(game)) as GameState
}

function projectBreach(breach: AnyRecord): BoardPlayer['breaches'][number] {
  const spells = Array.isArray(breach.prepSpells) ? breach.prepSpells : []
  const faceDown = Array.isArray(breach.preppedSpellFaceDown) ? breach.preppedSpellFaceDown : []
  const partners = Array.isArray(breach.prepSpellPartnerBreach) ? breach.prepSpellPartnerBreach : []
  const preppedSpells: string[] = []
  const partnerList: Array<number | null> = []
  let hasPartner = false
  for (let index = 0; index < spells.length; index += 1) {
    const cardId = spells[index]
    if (typeof cardId !== 'string') continue
    preppedSpells.push(faceDown[index] === true ? HIDDEN_CARD : cardId)
    const partner = partners[index]
    if (Number.isInteger(partner) && partner >= 0) {
      partnerList.push(partner)
      hasPartner = true
    } else {
      partnerList.push(null)
    }
  }
  const view: BoardPlayer['breaches'][number] = {
    status: breach.opened === true ? 'open' : 'closed',
    preppedSpells,
    focusCount: finite(breach.focusCount),
    focusToOpen: finite(breach.focusToOpen),
    present: breach.present !== false,
  }
  if (Number.isInteger(breach.index)) view.index = breach.index
  if (typeof breach.focusDirection === 'string') view.focusDirection = breach.focusDirection
  if (typeof breach.special === 'string' && breach.special.length > 0) view.special = breach.special
  if (hasPartner) view.preppedSpellPartnerBreaches = partnerList
  return view
}

function projectPlayer(player: PlayerState, isSelf: boolean): BoardPlayer {
  const raw = player as unknown as AnyRecord
  const view: BoardPlayer = {
    id: player.id,
    mageType: player.mageType,
    hp: finite(player.hp),
    charges: finite(raw.charge),
    aether: availableAetherForLocal(raw),
    handCount: Array.isArray(player.hand) ? player.hand.length : 0,
    deckCount: Array.isArray(player.deck) ? player.deck.length : 0,
    discardCount: Array.isArray(player.discard) ? player.discard.length : 0,
    maxHp: finite(raw.maxHp),
    chargeThreshold: finite(raw.chargeThreshold),
    exhausted: raw.exhausted === true,
    playedThisTurn: Array.isArray(player.playedThisTurn)
      ? player.playedThisTurn.filter((cardId: unknown): cardId is string => typeof cardId === 'string')
      : [],
    inPlay: Array.isArray(raw.playerCardsInPlay)
      ? raw.playerCardsInPlay.filter((cardId: unknown): cardId is string => typeof cardId === 'string')
      : [],
    breaches: Array.isArray(raw.breaches) ? raw.breaches.map(projectBreach) : [],
  }
  if (isSelf) {
    view.hand = Array.isArray(player.hand)
      ? player.hand.filter((cardId: unknown): cardId is string => typeof cardId === 'string')
      : []
  }
  return view
}

function projectPlayAreaCard(card: AnyRecord): BoardNemesis['playArea'][number] {
  const projected: AnyRecord = {
    cardId: card.cardId,
    lifeTokens: finite(card.lifeTokens),
    powerTokens: finite(card.powerTokens),
  }
  if (Number.isInteger(card.placedAt)) projected.position = card.placedAt
  if (typeof card.minionTag === 'string' && card.minionTag.length > 0) projected.minionTag = card.minionTag
  if (Array.isArray(card.underCards)) {
    const underCards = card.underCards.filter((cardId: unknown) => typeof cardId === 'string')
    if (underCards.length > 0) projected.underCards = underCards
  }
  return projected as BoardNemesis['playArea'][number]
}

function projectNemesis(nemesis: AnyRecord): BoardNemesis {
  const playArea = Array.isArray(nemesis.playArea) ? nemesis.playArea : []
  const view: AnyRecord = {
    type: nemesis.type,
    hp: finite(nemesis.hp),
    maxHp: finite(nemesis.maxHp),
    deckCount: Array.isArray(nemesis.deck) ? nemesis.deck.length : 0,
    playArea: playArea.map(projectPlayAreaCard),
  }
  if (typeof nemesis.difficulty === 'string') view.difficulty = nemesis.difficulty
  if (nemesis.counters && typeof nemesis.counters === 'object' && !Array.isArray(nemesis.counters)) {
    const counters: Record<string, number> = {}
    for (const name of PUBLIC_COUNTERS) {
      const value = optionalFinite(nemesis.counters[name])
      if (value !== undefined) counters[name] = value
    }
    if (Object.keys(counters).length > 0) view.counters = counters
  }
  if (Array.isArray(nemesis.subBoardTokens)) {
    const tokens = nemesis.subBoardTokens.flatMap((token: AnyRecord) => {
      if (!token || typeof token.tokenId !== 'string' || typeof token.regionId !== 'string') return []
      const item: AnyRecord = { tokenId: token.tokenId, regionId: token.regionId }
      const life = optionalFinite(token.lifeTokens)
      if (life !== undefined) item.lifeTokens = life
      const maxLife = optionalFinite(token.maxLifeTokens)
      if (maxLife !== undefined) item.maxLifeTokens = maxLife
      return [item]
    })
    if (tokens.length > 0) view.subBoardTokens = tokens
  }
  if (Array.isArray(nemesis.setAsideCards)) {
    const setAside = nemesis.setAsideCards
      .filter((card: AnyRecord) => card && typeof card === 'object' && typeof card.cardId === 'string')
      .map(projectPlayAreaCard)
    if (setAside.length > 0) view.setAsideCards = setAside
  }
  const auxiliary = PUBLIC_AUXILIARY_PILES[nemesis.type]
  if (auxiliary) {
    if (auxiliary.deck) {
      const deck = auxiliary.deck === 'corruptionDeck' ? nemesis.corruptionDeck : nemesis.strikeDeck
      view.specificDeckCount = Array.isArray(deck) ? deck.length : 0
    }
    if (auxiliary.discard) {
      view.specificDiscardCount = Array.isArray(nemesis.strikeDiscard) ? nemesis.strikeDiscard.length : 0
    }
  }
  if (nemesis.type === 'crooked_mask' || nemesis.type === 'crooked_mask_core') {
    view.corruptionDeckCount = Array.isArray(nemesis.corruptionDeck) ? nemesis.corruptionDeck.length : 0
  }
  return view as BoardNemesis
}

function sanitizeParams(params: unknown): Record<string, string | number> | undefined {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return undefined
  const result: Record<string, string | number> = {}
  for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) {
      result[key] = value
    }
  }
  return Object.keys(result).length > 0 ? result : undefined
}

function projectOptions(options: unknown, includeRegionContext: boolean): AnyRecord[] {
  if (!Array.isArray(options)) return []
  const result: AnyRecord[] = []
  for (const option of options as AnyRecord[]) {
    if (!option || typeof option !== 'object' || option.disabled === true || typeof option.id !== 'string') continue
    const item: AnyRecord = {
      id: option.id,
      label: typeof option.label === 'string' ? option.label : '',
    }
    if (typeof option.labelKey === 'string') item.labelKey = option.labelKey
    const labelParams = sanitizeParams(option.labelParams)
    const needsRegion = includeRegionContext || (labelParams !== undefined && typeof labelParams.region === 'string')
    if (needsRegion) {
      if (typeof option.regionId === 'string') item.regionId = option.regionId
      if (labelParams) item.labelParams = labelParams
    }
    result.push(item)
  }
  return result
}

function projectAllocationTarget(target: AnyRecord, amounts: AnyRecord | undefined): BoardAllocationTarget | null {
  if (!target || typeof target.id !== 'string' || typeof target.kind !== 'string') return null
  if (!['nemesis', 'gravehold', 'player', 'minion', 'sub_board_token'].includes(target.kind)) return null
  const item: BoardAllocationTarget = { id: target.id, kind: target.kind, amount: 0 }
  if (typeof target.playerId === 'string') item.playerId = target.playerId
  if (typeof target.cardId === 'string') item.cardId = target.cardId
  if (Number.isInteger(target.placedAt)) item.placedAt = target.placedAt
  if (typeof target.tokenId === 'string') item.tokenId = target.tokenId
  if (typeof target.regionId === 'string') item.regionId = target.regionId
  const amount = amounts ? amounts[target.id] : undefined
  item.amount = finite(amount)
  return item
}

function projectDecisionChoice(game: GameState, decision: PendingDecision): BoardChoice | null {
  const d = decision as unknown as AnyRecord
  if (!d || typeof d.kind !== 'string') return null
  const choice: AnyRecord = { kind: d.kind }
  if (typeof d.promptKey === 'string') choice.promptKey = d.promptKey
  const params = sanitizeParams(d.promptParams)
  if (params) choice.promptParams = params
  if (d.kind === 'choose_one') {
    choice.options = projectOptions(d.options, d.layout === 'sub-board-region-choice')
  }
  if (typeof d.cardId === 'string') choice.cardId = d.cardId
  if (d.kind === 'select_cards' && d.reorderable === true) choice.reorderable = true
  if (d.kind === 'reorder_turn_order' && Array.isArray(d.cards)) {
    choice.cards = d.cards.flatMap((card: AnyRecord) => {
      if (!card || !Number.isInteger(card.index) || typeof card.cardId !== 'string') return []
      const item: AnyRecord = { index: card.index, cardId: card.cardId }
      if (typeof card.instanceId === 'string') item.instanceId = card.instanceId
      return [item]
    })
  }
  if (d.kind === 'distribute_cards' && Array.isArray(d.cards)) {
    choice.cards = d.cards.flatMap((card: AnyRecord, index: number) => {
      if (!card || typeof card.cardId !== 'string') return []
      const item: AnyRecord = {
        index: Number.isInteger(card.index) ? card.index : index,
        cardId: card.cardId,
      }
      if (typeof card.instanceId === 'string') item.instanceId = card.instanceId
      return [item]
    })
    if (typeof d.destination === 'string') choice.destination = d.destination
  }
  if (d.kind === 'allocate_divided_damage') {
    if (typeof d.total === 'number' && Number.isFinite(d.total)) choice.total = d.total
    const allocation = (game.pendingEffect as AnyRecord | null)?.dividedDamageAllocation
    if (allocation && typeof allocation.remaining === 'number' && Number.isFinite(allocation.remaining)) {
      choice.remaining = allocation.remaining
    }
    if (Array.isArray(d.targets)) {
      const targets = d.targets
        .map((target: AnyRecord) => projectAllocationTarget(target, allocation?.amounts))
        .filter((target: BoardAllocationTarget | null): target is BoardAllocationTarget => target !== null)
      if (targets.length > 0) choice.targets = targets
    }
  }
  return choice as BoardChoice
}

function cardTypeClass(cardId: string): string {
  try {
    const type = getCard(cardId).type
    if (type === 'gem' || type === 'relic' || type === 'treasure') return type
  } catch {
    // Unknown card ids fall back to the spell slot style.
  }
  return 'spell'
}

function cardIsSpell(cardId: string): boolean {
  try {
    return getCard(cardId).type === 'spell'
  } catch {
    return false
  }
}

function decisionUsesBoardCards(decision: AnyRecord | null): boolean {
  if (!decision) return false
  const zones = new Set(['hand', 'played_this_turn', 'swap_zone'])
  if (decision.kind === 'select_cards') {
    const candidates = Array.isArray(decision.candidates) ? decision.candidates : []
    return candidates.length > 0 && candidates.every((candidate: AnyRecord) => zones.has(candidate?.zone))
  }
  if (decision.kind === 'select_collective_cards') {
    const candidates = Array.isArray(decision.candidates) ? decision.candidates : []
    return candidates.length > 0 && candidates.every((candidate: AnyRecord) =>
      zones.has(candidate?.choice?.zone))
  }
  return false
}

function boardCardCandidate(
  game: GameState,
  playerId: string,
  zone: string,
  index: number,
  cardId: string,
): AnyRecord | null {
  const decision = game.pendingDecision as unknown as AnyRecord | null
  if (!decisionUsesBoardCards(decision) || !decision) return null
  if (decision.kind === 'select_collective_cards') {
    const candidates = Array.isArray(decision.candidates) ? decision.candidates : []
    const match = candidates.find((candidate: AnyRecord) =>
      candidate?.playerId === playerId && candidate.choice?.zone === zone &&
      candidate.choice?.index === index && candidate.choice?.cardId === cardId)
    return match?.choice ?? null
  }
  const pending = game.pendingEffect as unknown as AnyRecord | null
  const ownerId = pending?.effectPlayerId ?? pending?.sourcePlayerId
    ?? (game as unknown as AnyRecord).pendingNemesisDiscard?.playerId
  const candidates = Array.isArray(decision.candidates) ? decision.candidates : []
  if (ownerId && ownerId !== playerId) return null
  if (zone === 'swap_zone') {
    return candidates.find((candidate: AnyRecord) =>
      candidate?.zone === zone && candidate?.index === index && candidate?.cardId === cardId) ?? null
  }
  return (ownerId === playerId ? candidates : []).find((candidate: AnyRecord) =>
    candidate?.zone === zone && candidate?.index === index && candidate?.cardId === cardId) ?? null
}

function boardCardSelected(
  state: AnyRecord,
  playerId: string,
  zone: string,
  index: number,
  cardId: string,
): boolean {
  const pending = Array.isArray(state.pendingBoardCards) ? state.pendingBoardCards : []
  return pending.some((item: AnyRecord) =>
    item?.playerId === playerId && item.choice?.zone === zone &&
    item.choice?.index === index && item.choice?.cardId === cardId)
}

function projectHandCards(player: AnyRecord, game: GameState, state: AnyRecord): BoardHandCardDisplay[] {
  const hand = Array.isArray(player.hand)
    ? player.hand.filter((cardId: unknown): cardId is string => typeof cardId === 'string')
    : []
  const instanceIds = getPlayerCardInstanceZone(game, player.id, 'hand').instanceIds
  const discardPresentation = state.handDiscardPresentation?.playerId === player.id
    ? state.handDiscardPresentation.cards
    : null
  const cards: Array<AnyRecord> = Array.isArray(discardPresentation)
    ? discardPresentation.map((card: AnyRecord, index: number) => ({ ...card, handIndex: card.handIndex ?? index }))
    : hand.map((cardId, handIndex) => ({
      cardId,
      instanceId: instanceIds[handIndex],
      handIndex,
      presentationKey: undefined,
    }))
  const heldPlay = state.handPlayPresentation?.playerId === player.id ? state.handPlayPresentation : null
  if (heldPlay) {
    cards.splice(Math.min(Math.max(0, Number(heldPlay.handIndex) || 0), cards.length), 0, {
      cardId: heldPlay.cardId,
      instanceId: heldPlay.instanceId,
      handIndex: heldPlay.handIndex,
      presentationKey: heldPlay.presentationKey,
      heldForPlay: true,
    })
  }
  const decision = game.pendingDecision as unknown as AnyRecord | null
  const endTurnTarget = state.endTurnActionHint?.targetId
  return cards.map((card, fallbackIndex) => {
    const handIndex = Number.isInteger(card.handIndex) ? card.handIndex : fallbackIndex
    const cardId = String(card.cardId)
    const heldForPlay = card.heldForPlay === true
    const repeatConfirmation = !heldForPlay && decision?.kind === 'select_collective_cards' &&
      decision.repeat === true && Array.isArray(decision.candidates) &&
      decision.candidates.some((candidate: AnyRecord) =>
        candidate?.playerId === player.id && candidate.choice?.zone === 'hand' &&
        candidate.choice?.index === handIndex && candidate.choice?.cardId === cardId)
    const candidate = boardCardCandidate(game, player.id, 'hand', handIndex, cardId)
    const pending = !heldForPlay && !repeatConfirmation && !!candidate
    return {
      cardId,
      instanceId: typeof card.instanceId === 'string' ? card.instanceId : undefined,
      handIndex,
      presentationKey: typeof card.presentationKey === 'string' ? card.presentationKey : undefined,
      typeClass: cardTypeClass(cardId),
      isSpell: cardIsSpell(cardId),
      pending,
      selected: pending && boardCardSelected(state, player.id, 'hand', handIndex, cardId),
      repeatConfirmation,
      endTurnActionAttention: !heldForPlay && endTurnTarget === `hand-card:${player.id}:${handIndex}`,
      heldForPlay,
    }
  })
}

function projectConjuredCard(game: GameState, playerId: string): BoardConjuredCardDisplay | null {
  const decision = game.pendingDecision as unknown as AnyRecord | null
  const revealed = (game.pendingEffect as unknown as AnyRecord | null)?.conjuredCard
  if (decision?.kind !== 'select_conjure_breach' || revealed?.playerId !== playerId ||
    revealed?.cardId !== decision.cardId) return null
  return {
    cardId: revealed.cardId,
    instanceId: typeof revealed.instanceId === 'string' ? revealed.instanceId : undefined,
    typeClass: cardTypeClass(revealed.cardId),
  }
}

function projectInPlayCards(
  player: AnyRecord,
  game: GameState,
  state: AnyRecord,
): BoardInPlayCardDisplay[] {
  const placements = (Array.isArray(player.playerCardsInPlay) ? player.playerCardsInPlay : [])
    .map((cardId: unknown, cardIndex: number) => ({ cardId, cardIndex }))
    .filter(({ cardId, cardIndex }: AnyRecord) =>
      typeof cardId === 'string' && player.playerCardSupplyTargets?.[cardIndex] == null)
  const actions = getPlayerCardInPlayActions(game, player.id)
  const instanceIds = getPlayerCardInstanceZone(game, player.id, 'player_cards_in_play').instanceIds
  const decision = game.pendingDecision as unknown as AnyRecord | null
  const endTurnTarget = state.endTurnActionHint?.targetId
  return placements.map((placement: AnyRecord) => {
    const { cardId, cardIndex } = placement
    const actionAvailable = actions.some(action =>
      action.cardIndex === cardIndex && action.cardId === cardId)
    const requiredConfirmation = decision?.kind === 'confirm_player_card_effect' &&
      decision.playerId === player.id && decision.cardIndex === cardIndex && decision.cardId === cardId
    return {
      cardId,
      instanceId: instanceIds[cardIndex],
      cardIndex,
      typeClass: cardTypeClass(cardId),
      actionAvailable,
      requiredConfirmation,
      endTurnActionAttention: endTurnTarget === `player-card-in-play:${player.id}:${cardIndex}`,
      powerTokens: Number(player.playerCardPowerTokens?.[cardIndex] ?? 0),
    }
  })
}

function projectZones(
  game: GameState,
  player: AnyRecord,
  state: AnyRecord,
): BoardZonesView {
  const visibility = getGameZoneVisibility(game)
  const endTurnTarget = state.endTurnActionHint?.targetId
  const players = Array.isArray(game.players) ? game.players : []
  const swapZoneOwners: BoardSwapZoneDisplay[] = visibility.swap
    ? players
      .filter((candidate: AnyRecord) => (candidate.swapZone?.length ?? 0) > 0 ||
        (MAGES as AnyRecord)[candidate.mageType]?.hasSwapZone === true ||
        ((MAGES as AnyRecord)[candidate.mageType]?.swapZone?.length ?? 0) > 0)
      .map((owner: AnyRecord) => {
        const seen = new Map<string, number>()
        const held = state.swapZoneDisplayHolds?.[owner.id]
        const remembered = state.swapZoneCardKeys?.[owner.id]
        const swapZone = Array.isArray(owner.swapZone) ? owner.swapZone : []
        const rememberedKeys = remembered && Array.isArray(remembered.cardIds) &&
          remembered.cardIds.length === swapZone.length &&
          remembered.cardIds.every((cardId: string, index: number) => cardId === swapZone[index])
          ? remembered.motionKeys
          : null
        const instanceIds = getPlayerCardInstanceZone(game, owner.id, 'swap_zone').instanceIds
        const cards: AnyRecord[] = swapZone.map((cardId: string, index: number) => {
          const occurrence = seen.get(cardId) ?? 0
          seen.set(cardId, occurrence + 1)
          return {
            cardId,
            instanceId: instanceIds[index] ?? '',
            index,
            motionKey: held?.survivorKeys?.[index] ?? rememberedKeys?.[index]
              ?? `swap-${owner.id}-${cardId}-${occurrence}`,
            heldForDeparture: false,
          }
        })
        if (held && !held.departing) {
          cards.splice(Math.min(Math.max(0, Number(held.index) || 0), cards.length), 0, {
            cardId: held.cardId,
            instanceId: held.instanceId,
            index: -1,
            motionKey: held.motionKey,
            heldForDeparture: true,
          })
        }
        return {
          id: owner.id,
          cards: cards.map((card: AnyRecord) => {
            const heldForDeparture = card.heldForDeparture === true
            const candidate = heldForDeparture ? null
              : boardCardCandidate(game, owner.id, 'swap_zone', card.index, card.cardId)
            return {
              key: card.motionKey,
              motionKey: card.motionKey,
              ownerId: owner.id,
              cardId: card.cardId,
              instanceId: card.instanceId,
              index: card.index,
              typeClass: cardTypeClass(card.cardId),
              heldForDeparture,
              pending: !heldForDeparture && !!candidate,
              selected: !heldForDeparture && !!candidate &&
                boardCardSelected(state, owner.id, 'swap_zone', card.index, card.cardId),
            }
          }),
        }
      })
    : []

  const playedThisTurn = Array.isArray(player.playedThisTurn) ? player.playedThisTurn : []
  const playedInstanceIds = getPlayerCardInstanceZone(game, player.id, 'played_this_turn').instanceIds
  const presentation = state.handPlayPresentation
  const release = state.pendingPlayCardDecisionRelease
  const heldOccurrence = presentation?.playerId === player.id &&
    (!!game.pendingDecision || !!game.pendingEffect) &&
    !(release?.instanceId === presentation.instanceId && release.revealedInPlayedZone)
    ? { instanceId: presentation.instanceId }
    : null
  const preppedActions = getPreppedCardActions(game, player.id)
  const seenPlayed = new Map<string, number>()
  const playedCards: BoardZoneCardDisplay[] = []
  playedThisTurn.forEach((cardId: string, index: number) => {
    const instanceId = playedInstanceIds[index] ?? ''
    const occurrence = seenPlayed.get(cardId) ?? 0
    seenPlayed.set(cardId, occurrence + 1)
    if (heldOccurrence && heldOccurrence.instanceId === instanceId) return
    const candidate = boardCardCandidate(game, player.id, 'played_this_turn', index, cardId)
    const preppedAction = preppedActions.some(action =>
      Array.isArray(action.choices) && action.choices.some((choice: AnyRecord) =>
        choice.zone === 'played_this_turn' && choice.index === index && choice.cardId === cardId))
    playedCards.push({
      key: `${cardId}${index}`,
      motionKey: `played-${player.id}-${cardId}-${occurrence}`,
      ownerId: player.id,
      cardId,
      instanceId,
      index,
      occurrence,
      typeClass: cardTypeClass(cardId),
      preppedAction,
      pending: !!candidate,
      selected: !!candidate &&
        boardCardSelected(state, player.id, 'played_this_turn', index, cardId),
      endTurnActionAttention: endTurnTarget === `played-card:${player.id}:${index}`,
    })
  })

  const discardCards: BoardZoneCardDisplay[] = (Array.isArray(state.discardRemaining) ? state.discardRemaining : [])
    .map((cardId: string, index: number) => ({
      key: `discard-slot-${index}`,
      motionKey: `discard-slot-${index}`,
      cardId,
      index,
      typeClass: cardTypeClass(cardId),
    }))

  const developCards: BoardZoneCardDisplay[] = []
  if (visibility.develop) {
    const developZone = getDevelopZoneCards(game)
    const developInstanceIds = getSharedDevelopCardInstanceZone(game).instanceIds
    const developActions = getDevelopActions(game, state.selectedPlayer)
    const seenDevelop = new Map<string, number>()
    developZone.forEach((cardId, index) => {
      const occurrence = seenDevelop.get(cardId) ?? 0
      seenDevelop.set(cardId, occurrence + 1)
      developCards.push({
        key: `develop-${cardId}-${index}`,
        motionKey: `develop-${cardId}-${occurrence}`,
        cardId,
        instanceId: developInstanceIds[index] ?? '',
        index,
        typeClass: cardTypeClass(cardId),
        actionAvailable: developActions.some(action =>
          action.source === 'develop_zone' && action.index === index),
        endTurnActionAttention: endTurnTarget === `develop-zone-card:${index}`,
      })
    })
  }

  return {
    hasSwapZone: visibility.swap,
    hasDevelopZone: visibility.develop,
    isDiscard: state.phase === 'discard_order' && state.selectedPlayer === game.currentTurn,
    isAutoDiscarding: state.discardAutoResolving === true,
    swapZoneOwners,
    playedCards,
    discardCards,
    developCards,
  }
}

function recallActionsVisible(game: GameState, playerId: string, state: AnyRecord): number {
  const actions = getRecallActions(game, playerId)
  const player = game.players.find(candidate => candidate.id === playerId) as AnyRecord | undefined
  if (!player) return 0
  const pileMotion = state.cardPileDisplayOverrides?.[`player:${playerId}:discard`]
  const discardDisplay = state.discardPileDisplayOverrides?.[playerId]
  const legacy = state.discardTopDisplayOverride?.playerId === playerId
    ? state.discardTopDisplayOverride
    : null
  const displayedCount = pileMotion?.count ?? discardDisplay?.count ?? legacy?.count ??
    (Array.isArray(player.discard) ? player.discard.length : 0)
  const incoming = Math.max(0, (Array.isArray(player.discard) ? player.discard.length : 0) - displayedCount)
  return incoming === 0 ? actions.length : actions.filter(action => action.discardIndex >= incoming).length
}

function projectHandArea(
  game: GameState,
  player: AnyRecord,
  state: AnyRecord,
  handCards: BoardHandCardDisplay[],
  conjuredCard: BoardConjuredCardDisplay | null,
  inPlayCards: BoardInPlayCardDisplay[],
): BoardHandAreaView {
  const mageDefinition = (MAGES as AnyRecord)[player.mageType] as AnyRecord | undefined
  const canActMain = game.currentTurn === player.id && state.selectedPlayer === player.id &&
    state.phase === 'main' && !game.pendingDecision && !game.pendingEffect && !game.gameOver
  const endTurnTarget = state.endTurnActionHint?.targetId
  const specificDisplay = state.cardPileDisplayOverrides?.[`player:${player.id}:specific_deck`]
  const specificDeckCards: string[] = [
    ...(Array.isArray(specificDisplay?.cardIds) ? specificDisplay.cardIds : player.specificDeck ?? []),
  ].filter((cardId: unknown): cardId is string => typeof cardId === 'string')
  const specificDeckTopIsVisible = mageDefinition?.specificDeckDisplay === 'face_up' ||
    mageDefinition?.specificDeckDisplay === 'top_revealed'
  const specificDeckTopImage = specificDeckCards[0]
    ? specificDeckCardImageUrl(player.mageType, specificDeckCards[0], player.mageFormSide)
    : undefined
  const specificDeckBackImage = mageDefinition?.specificDeckBack
    ? specificDeckBackUrl(mageDefinition.specificDeckBack)
    : undefined
  const canBuyFirethorn = player.mageType === 'inco' && specificDeckCards.length > 0 && canActMain &&
    getSpendableAether(player as unknown as PlayerState, 'spell') >= 5
  const deckOverride = state.deckPileDisplayOverrides?.[player.id] ??
    (state.deckDisplayOverride?.playerId === player.id ? state.deckDisplayOverride : null)
  const deckMotion = state.cardPileDisplayOverrides?.[`player:${player.id}:deck`]
  const deckCount = deckMotion?.count ?? deckOverride?.count ?? (player.deck?.length ?? 0)
  const deckTopCard = deckMotion?.topCardId !== undefined
    ? deckMotion.topCardId
    : deckOverride ? deckOverride.cardId : player.deck?.[0] ?? null
  const deckBackImageUrl = playerDeckCardBackUrl(deckTopCard)
  const deckBackImageAlt = deckBackImageUrl === trinketDeckBackUrl()
    ? translate('piles.trinketDeckBack')
    : translate('piles.playerDeckBack')
  const discardOverride = state.discardPileDisplayOverrides?.[player.id] ??
    (state.discardTopDisplayOverride?.playerId === player.id ? state.discardTopDisplayOverride : null)
  const discardMotion = state.cardPileDisplayOverrides?.[`player:${player.id}:discard`]
  const discardTopCard = discardMotion?.topCardId !== undefined
    ? discardMotion.topCardId
    : discardOverride ? discardOverride.cardId : player.discard?.[0] ?? null
  const discardTopInstanceId = state.discardPileDisplayOverrides?.[player.id] ||
    discardMotion?.topCardId !== undefined
    ? undefined
    : getPlayerCardInstanceZone(game, player.id, 'discard').instanceIds[0]
  const discardCount = discardMotion?.count ?? discardOverride?.count ?? (player.discard?.length ?? 0)
  const pendingBoardDiscardArrival = state.discardPileDisplayOverrides?.[player.id]?.boardArrival ?? null
  return {
    hasSpecificDeck: mageDefinition?.hasSpecificDeck === true,
    specificDeckName: displayMageSpecificDeckName(
      player.mageType,
      mageDefinition?.specificDeckName ?? 'Specific Deck',
    ),
    specificDeckCards,
    specificDeckCount: specificDisplay?.count ?? specificDeckCards.length,
    specificDeckTopImage,
    specificDeckBackImage,
    specificDeckTopIsVisible,
    canBuyFirethorn,
    specificDeckActionAttention: endTurnTarget === `specific-deck:${player.id}`,
    mageFormSide: player.mageFormSide,
    playerCardsInPlay: inPlayCards,
    deckCount,
    deckBackImageUrl,
    deckBackImageAlt,
    discardCount,
    discardTopCard,
    discardTopInstanceId,
    pendingBoardDiscardArrival,
    recallAvailable: recallActionsVisible(game, player.id, state) > 0,
    recallActionAttention: endTurnTarget === `discard-pile:${player.id}`,
    handCards,
    conjuredCard,
  } as BoardHandAreaView
}

function projectMarket(game: GameState, state: AnyRecord): BoardMarketView {
  const pending = game.pendingDecision as unknown as AnyRecord | null
  const marketDecision = pending && ['select_market_pile', 'select_setup_devour_pile',
    'select_setup_exiled_pile', 'select_setup_supply_replacement'].includes(String(pending.kind))
    ? pending
    : null
  const requiredChoice = marketDecision?.kind === 'select_market_pile' &&
    marketDecision.emphasis === 'required'
  const candidates = Array.isArray(marketDecision?.candidates) ? marketDecision.candidates : []
  const canBuy = game.currentTurn !== 'nemesis' && state.phase === 'main' &&
    !game.pendingDecision && !game.pendingEffect && !game.gameOver
  const developActions = getDevelopActions(game, state.selectedPlayer)
  const endTurnTarget = state.endTurnActionHint?.targetId
  const buyables = getBuyableCards(game)
  const piles: BoardMarketPile[] = buyables.map((buyable) => {
    const pileIndex = buyable.pileIndex
    const motionDisplay = state.cardPileDisplayOverrides?.[`supply:${pileIndex}`]
    const choice = marketDecision
      ? candidates.find((candidate: AnyRecord) => candidate?.pileIndex === pileIndex) ?? null
      : null
    const setCards: BoardMarketSetCard[] = []
    for (const owner of game.players) {
      const ownerRecord = owner as unknown as AnyRecord
      const inPlay = Array.isArray(ownerRecord.playerCardsInPlay) ? ownerRecord.playerCardsInPlay : []
      const supplyTargets = ownerRecord.playerCardSupplyTargets ?? []
      const instanceIds = getPlayerCardInstanceZone(game, owner.id, 'player_cards_in_play').instanceIds
      const actions = getPlayerCardInPlayActions(game, owner.id)
      inPlay.forEach((cardId: unknown, cardIndex: number) => {
        if (typeof cardId !== 'string' || supplyTargets[cardIndex] !== pileIndex) return
        setCards.push({
          cardId,
          ownerId: owner.id,
          cardIndex,
          instanceId: instanceIds[cardIndex] ?? '',
          actionAvailable: actions.some(action =>
            action.cardIndex === cardIndex && action.cardId === cardId),
        })
      })
    }
    return {
      pileIndex,
      cardId: buyable.cardId,
      remaining: buyable.remaining,
      displayRemaining: motionDisplay?.count ?? buyable.remaining,
      affordable: buyable.affordable,
      developCost: buyable.developCost,
      canDevelop: developActions.some(action =>
        action.source === 'supply' && action.index === pileIndex),
      decisionChoice: Boolean(choice),
      decisionRequired: Boolean(choice) && requiredChoice,
      decisionKind: choice ? String(marketDecision?.kind) : undefined,
      endTurnAttention: endTurnTarget === `market-pile:${pileIndex}`,
      motionKey: `supply:${pileIndex}`,
      setCards,
    }
  })
  return {
    canBuy,
    decisionKind: marketDecision ? String(marketDecision.kind) : undefined,
    requiredChoice,
    piles,
  }
}


function aetherSummary(player: AnyRecord): BoardAetherSummary {
  const record = player as unknown as PlayerState
  const total = getTotalAether(record)
  const tokenTotal = Number(player.aetherTokens ?? 0)
  const remainingConditional = getAllRemainingConditional(record)
  const conditionalTypes = new Set([
    ...Object.keys(remainingConditional),
    ...Object.keys(player.condAetherSpent ?? {}),
  ])
  let conditionalEarned = 0
  for (const type of conditionalTypes) conditionalEarned += getConditionalAetherByType(record, type)
  const regularAvail = Math.max(0, (total - tokenTotal - conditionalEarned) - Number(player.regularAetherSpent ?? 0))
  const conds: Record<string, number> = {}
  for (const [key, value] of Object.entries(remainingConditional)) {
    if (Number(value) > 0) conds[key] = Number(value)
  }
  const gemAether = conds.gem ?? 0
  const spellAether = conds.spell ?? 0
  const cardAether = conds.gain ?? 0
  const breachAether = conds.breach ?? 0
  return {
    regularAvail,
    gemAether,
    spellAether,
    cardAether,
    breachAether,
    aetherTokens: tokenTotal,
  }
}

function phaseText(phase: string, game: GameState): string {
  if (phase === 'casting' && (game.pendingEffect as unknown as AnyRecord | null)?.preppedPhase === 'casting_phase_end') {
    return translate('phase.castingEnd')
  }
  const key = ({
    setup: 'phase.setup',
    casting: 'phase.casting',
    main: 'phase.main',
    discard_order: 'phase.discard',
    nemesis_main: 'phase.nemesisMain',
    nemesis_draw: 'phase.nemesisDraw',
    gameover: 'phase.gameover',
  } as Record<string, string>)[phase]
  return key ? translate(key as Parameters<typeof translate>[0]) : ''
}

function projectControls(
  game: GameState,
  state: AnyRecord,
  seatIndex: number,
): BoardControlsPresentation {
  const { locale } = useI18n()
  const phase = String(state.phase ?? game.currentPhase ?? '')
  const selectedId = String(state.selectedPlayer || game.currentTurn || '')
  const selected = game.players.find(player => player.id === selectedId) as unknown as AnyRecord | undefined
    ?? game.players[0] as unknown as AnyRecord | undefined
  const currentTurn = String(game.currentTurn ?? '')
  const currentPlayerSelected = !!selected && currentTurn !== 'nemesis' && selectedId === currentTurn
  const endTurnHint = state.endTurnActionHint as AnyRecord | null | undefined
  const endTurnTarget = typeof endTurnHint?.targetId === 'string' ? endTurnHint.targetId : null
  const players: BoardControlPlayerSummary[] = game.players.map((candidate, playerIndex) => {
    const raw = candidate as unknown as AnyRecord
    return {
      id: candidate.id,
      mageName: displayLocalizedMageName(candidate.mageType, locale.value),
      turnOrderTokenUrl: playerTurnOrderTokenUrl(playerIndex + 1),
      hp: Number(candidate.hp ?? 0),
      charge: Number(raw.charge ?? 0),
      chargeThreshold: Number(raw.chargeThreshold ?? 0),
      handCount: state.cardPileDisplayOverrides?.[`player:${candidate.id}:hand`]?.count ??
        (Array.isArray(candidate.hand) ? candidate.hand.length : 0),
      destroyedCount: state.cardPileDisplayOverrides?.[`player:${candidate.id}:destroyed`]?.count ??
        (Array.isArray(raw.destroyedCards) ? raw.destroyedCards.length : 0),
      handGain: 0,
      chargeGain: 0,
      exhausted: raw.exhausted === true,
      selected: selectedId === candidate.id,
      currentTurn: currentTurn === candidate.id,
      turnMarkerArrival: false,
      endTurnActionAttention: !!endTurnHint && endTurnHint.viewPlayerId === candidate.id &&
        selectedId !== candidate.id,
    }
  })
  const aether = selected ? aetherSummary(selected) : {
    regularAvail: 0, gemAether: 0, spellAether: 0, cardAether: 0, breachAether: 0, aetherTokens: 0,
  }
  const isMain = phase === 'main'
  const isCasting = phase === 'casting'
  const mageDefinition = selected ? (MAGES as AnyRecord)[selected.mageType] as AnyRecord | undefined : undefined
  const ready = !!selected && Number(selected.charge ?? 0) >= Number(selected.chargeThreshold ?? 0)
  const hasPreppedSpell = getPreppedSpellChoices(game).length > 0
  const abilityNeedsPreppedSpell = (mageDefinition?.abilityEffects ?? []).some(
    (effect: AnyRecord) => effect?.kind === 'cast_prepped_spell')
  let endTurnActionSummary = ''
  if (endTurnHint) {
    const label = translateBoardText(
      locale.value,
      typeof endTurnHint.label === 'string' ? endTurnHint.label : '',
      typeof endTurnHint.labelKey === 'string' ? endTurnHint.labelKey : undefined,
      endTurnHint.labelParams as Record<string, string | number> | undefined,
    )
    const targetPlayer = game.players.find(player => player.id === endTurnHint.viewPlayerId)
    if (selectedId === endTurnHint.viewPlayerId || !targetPlayer) {
      endTurnActionSummary = label
    } else {
      endTurnActionSummary = translate('controls.switchArea', {
        label,
        name: displayLocalizedMageName(targetPlayer.mageType, locale.value),
      })
    }
  }
  const doomImage = mageDefinition?.tracksDoom ? mageTokenImageUrl('doom_token_transparent') : undefined
  const doomCount = Math.min(Number(selected?.doomTokens ?? 0), 5)
  const doomTokenTrack = doomImage && mageDefinition?.tracksDoom
    ? {
      imageUrl: doomImage,
      label: translate('controls.doomTokens', { count: doomCount }),
      count: doomCount,
    }
    : null
  const canEndTurn = !game.gameOver && phase === 'main' && currentTurn !== 'nemesis' &&
    selectedId === currentTurn && !game.pendingDecision && !game.pendingEffect &&
    state.cardMotionBatchActive !== true && state.turnTransitionActive !== true &&
    state.autoEndWaitPending !== true && !state.viewPile && !state.helpOpen &&
    !state.exitPrompt && !state.debugOpen
  const supplyMechanics = getSupplyMechanics(game)
  return {
    players,
    phaseLabel: phaseText(phase, game),
    aether,
    pulseTokenCount: supplyMechanics.includes('pulse_token')
      ? Number(selected?.pulseTokens ?? 0)
      : null,
    currentPlayerSelected,
    castingPhase: isCasting,
    mainPhase: isMain,
    canEndTurn,
    canAffordCharge: !!selected && currentPlayerSelected && canGainCharge(game, selectedId),
    showFreeSpellCast: state.debugFreeSpellCastEnabled === true && isMain && currentPlayerSelected,
    canFreeSpellCast: hasPreppedSpell && !game.pendingDecision && !game.pendingEffect,
    showAbility: isMain && currentPlayerSelected && canActivateAbilityDuringMain(game, selectedId),
    canActivateAbility: ready && !(abilityNeedsPreppedSpell && !hasPreppedSpell),
    doomTokenTrack,
    knowledgeCount: mageDefinition?.tracksKnowledge ? Number(selected?.knowledge ?? 0) : null,
    endTurnWarningVisible: state.endTurnWarningVisible === true,
    endTurnActionSummary,
    endTurnActionTargetId: endTurnTarget,
    prepNoticeTone: null,
    prepNoticeTitle: '',
    prepNoticeDetail: '',
  }
}

function projectPresentation(
  game: GameState,
  seatIndex: number,
  state: AnyRecord,
): BoardPresentation {
  const players: Record<number, BoardPlayerPresentation> = {}
  ;(game.players ?? []).forEach((player, index) => {
    const record = player as unknown as AnyRecord
    const handCards = projectHandCards(record, game, state)
    const conjuredCard = projectConjuredCard(game, player.id)
    const inPlayCards = projectInPlayCards(record, game, state)
    players[index] = {
      handCards: index === seatIndex ? handCards : [],
      conjuredCard: index === seatIndex ? conjuredCard : null,
      inPlayCards,
      zones: projectZones(game, record, state),
      handArea: projectHandArea(game, record, state, handCards, conjuredCard, inPlayCards),
    }
  })
  return {
    players,
    market: projectMarket(game, state),
    controls: projectControls(game, state, seatIndex),
  }
}

function projectView(game: GameState, seatIndex: number): BoardView {
  const raw = game as unknown as AnyRecord
  const players = game.players ?? []
  const nemesis = raw.nemesis ?? {}
  const piles = raw.market?.piles ?? []
  const supply: OnlineSupplyPile[] = piles.map((pile: AnyRecord) => ({
    cardId: pile.cardId,
    remaining: finite(pile.remaining),
  }))
  const actions = localActionsFor(game, seatIndex)
  const view: BoardView = {
    currentTurn: raw.currentTurn,
    currentPhase: raw.currentPhase,
    gameOver: raw.gameOver === true,
    winner: raw.gameOver === true && ['players', 'nemesis'].includes(raw.winner) ? raw.winner : null,
    graveholdHp: finite(raw.gravehold?.hp),
    graveholdMaxHp: finite(raw.gravehold?.maxHp),
    nemesis: projectNemesis(nemesis),
    players: players.map((player, index) => projectPlayer(player, index === seatIndex)),
    supply,
    actions,
  }
  if (actions.some((action) => action.type === 'buySpecific')) {
    const top = raw.nemesis?.strikeDeck?.[0]
    if (typeof top === 'string') view.specificPurchase = top
  }
  const powerIds = new Set(actions
    .filter((action) => action.type === 'discardPower')
    .map((action) => action.args[1]))
  if (powerIds.size > 0) {
    const powerTargets: OnlinePowerTargetLike[] = []
    const playArea = Array.isArray(raw.nemesis?.playArea) ? raw.nemesis.playArea : []
    playArea.forEach((card: AnyRecord, index: number) => {
      if (powerIds.has(card.instanceId)) {
        powerTargets.push({ instanceId: card.instanceId, cardId: card.cardId, position: index + 1 })
      }
    })
    view.powerTargets = powerTargets
  }
  if (actions.some((action) => action.type === 'decide') && raw.pendingDecision) {
    const choice = projectDecisionChoice(game, raw.pendingDecision)
    if (choice) view.choice = choice
  }
  return view
}

function remoteSeatIndex(api: LocalGameApi): number {
  const game = api.state.game
  if (!game) return 0
  const selected = game.players.findIndex((player) => player.id === api.state.selectedPlayer)
  if (selected >= 0) return selected
  const active = game.players.findIndex((player) => player.id === game.currentTurn)
  return active >= 0 ? active : 0
}

function callWithSeat(api: LocalGameApi, playerId: string, action: () => void | Promise<void>) {
  if (api.state.selectedPlayer !== playerId) api.selectPlayer(playerId)
  return action()
}

export function createLocalBattleAdapter(api: LocalGameApi): BattleBoardAdapter {
  watch(() => api.state.game, (current) => {
    if (current) materializeCardInstances(current)
  }, { immediate: true, flush: 'sync' })
  const seatIndex = computed(() => remoteSeatIndex(api))
  const game = computed(() => {
    const current = api.state.game
    return current ? plainGame(current) : null
  })
  const view = computed<BoardView>(() => {
    const current = game.value
    if (!current) {
      return {
        currentTurn: '',
        currentPhase: '',
        gameOver: false,
        winner: null,
        graveholdHp: 0,
        graveholdMaxHp: 0,
        nemesis: { type: '', hp: 0, deckCount: 0, playArea: [] },
        players: [],
        supply: [],
        actions: [],
      }
    }
    const projected = projectView(current, seatIndex.value)
    const sourceGame = api.state.game
    const record = sourceGame ? localActionObserverStore().byGame.get(sourceGame) : undefined
    if (record) {
      const actorSeat = current.players.findIndex(player => player.id === record.actorPlayerId)
      const batch = projectLocalCardEvents(current, record.events, {
        seq: record.seq,
        seatIndex: seatIndex.value,
        actorSeat: actorSeat >= 0 ? actorSeat : seatIndex.value,
        feedback: { health: [], charge: [] },
      })
      if (batch) projected.cardEvents = batch
    }
    return projected
  })
  const presentation = computed<BoardPresentation | undefined>(() => {
    const current = game.value
    if (!current) return undefined
    return projectPresentation(current, seatIndex.value, api.state as unknown as AnyRecord)
  })
  const seq = computed(() => api.state.log.length)
  const disabled = computed(() => api.state.cardMotionBatchActive === true || !api.state.game)

  async function submit(action: OnlineAction): Promise<void> {
    const current = api.state.game
    if (!current || disabled.value) return
    materializeCardInstances(current)
    const args = Array.isArray(action.args) ? action.args : []
    const playerId = typeof args[0] === 'string' ? args[0] : api.state.selectedPlayer
    try {
      await submitAction(action, args, playerId)
    } finally {
      const latest = api.state.game
      if (latest) materializeCardInstances(latest)
    }
  }

  async function submitAction(action: OnlineAction, args: unknown[], playerId: string): Promise<void> {
    switch (action.type) {
      case 'play':
        await callWithSeat(api, playerId, () => api.playCard(Number(args[2])))
        return
      case 'prep':
        await callWithSeat(api, playerId, () => api.prepSpell(Number(args[3]), Number(args[2])))
        return
      case 'cast':
        await callWithSeat(api, playerId, () => api.castSpell(Number(args[1]), Number(args[2])))
        return
      case 'buy':
        await callWithSeat(api, playerId, () => api.buyCard(Number(args[1])))
        return
      case 'buySpecific':
        await callWithSeat(api, playerId, () => api.buyNemesisSpecificTopCard())
        return
      case 'charge':
        await callWithSeat(api, playerId, () => api.gainCharge(Number(args[1] ?? 1)))
        return
      case 'focus':
        await callWithSeat(api, playerId, () => api.focusBreach(Number(args[1])))
        return
      case 'open':
        await callWithSeat(api, playerId, () => api.openBreach(Number(args[1])))
        return
      case 'ability':
        await callWithSeat(api, playerId, () => api.activateAbility())
        return
      case 'preppedCard':
        await callWithSeat(api, playerId, () => api.activatePreppedCardAction(args[1]))
        return
      case 'preppedSpell':
        await callWithSeat(api, playerId, () => api.activatePreppedSpellAction(Number(args[1]), Number(args[2])))
        return
      case 'inPlay':
        await callWithSeat(api, playerId, () => api.activatePlayerCardInPlayAction(Number(args[1]), playerId))
        return
      case 'discardPower':
        await callWithSeat(api, playerId, () => api.discardNemesisCard(String(args[1])))
        return
      case 'developSupply':
        await callWithSeat(api, playerId, () => api.developCard('supply', Number(args[1])))
        return
      case 'developZone':
        await callWithSeat(api, playerId, () => api.developCard('develop_zone', Number(args[1])))
        return
      case 'recall':
        await callWithSeat(api, playerId, () => api.activateRecall(Number(args[1]), playerId))
        return
      case 'firethorn':
        await callWithSeat(api, playerId, () => api.gainFirethornTopCard())
        return
      case 'placeToken':
        await callWithSeat(api, playerId, () => api.placeNemesisSubBoardToken(String(args[2])))
        return
      case 'main':
        await api.toMainPhase()
        return
      case 'endTurn':
        await api.endTurn()
        return
      case 'decide':
        await api.resolveDecision(args[1])
        return
      default:
        return
    }
  }

  return {
    mode: 'local',
    get view() { return view.value },
    get presentation() { return presentation.value },
    get seatIndex() { return seatIndex.value },
    get seq() { return seq.value },
    get connected() { return view.value.players.map((_, index) => index) },
    get disabled() { return disabled.value },
    selectSeat(index: number) {
      const player = api.state.game?.players?.[index]
      if (player) api.selectPlayer(player.id)
    },
    openPile(pile) {
      if (pile === 'specific_deck') api.openSpecificDeckPile?.()
      else if (pile === 'player_cards_in_play') api.openPlayerCardsInPlayPile?.()
      else api.openPile?.(pile)
    },
    openTrinketDeck() {
      api.openTrinketDeckPile?.()
    },
    trinketDeckCount() {
      const current = api.state.game as unknown as AnyRecord | null
      if (!current) return 0
      return api.state.cardPileDisplayOverrides?.['nemesis:trinket_deck']?.count ??
        (Array.isArray(current.trinketDeck) ? current.trinketDeck.length : 0)
    },
    toggleBoardCard(ownerId, zone, index, cardId) {
      const selection = api.getBoardCardSelection?.(ownerId, zone, index, cardId)
      if (selection) api.togglePendingBoardCard?.(selection)
    },
    requestEndTurn() {
      if (api.requestEndTurn) api.requestEndTurn()
      else void submit({ type: 'endTurn', args: [api.state.selectedPlayer] })
    },
    playAllGems() {
      void api.playAllGems?.()
    },
    toggleHelp() {
      api.toggleHelp?.()
    },
    openDestroyedCardsPile() {
      api.openDestroyedCardsPile?.()
    },
    debugCastAnyPreppedSpell() {
      void api.debugCastAnyPreppedSpell?.()
    },
    confirmRepeatedSpell() {
      api.confirmRepeatedSpell?.()
    },
    clickDiscardCard(index) {
      api.clickDiscardCard?.(index)
    },
    submit,
  }
}
