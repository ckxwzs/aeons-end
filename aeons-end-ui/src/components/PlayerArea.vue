<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  getCastableSpells, getBreachActionCosts, getPreppedSpellChoices, getSpellBreachTargets,
  getSpellDamagePreviewRange, getSupplyMechanics, getGameZoneVisibility, canGainCharge,
  getSpendableAether,
  getDevelopZoneCards, getDevelopActions, getTrinketDeckCards, isTrinketDeckCardRevealed,
  getPlayerCardInstanceZone, getBreachCardInstanceZone, getBreachAttachedRelicZone,
  getSharedDevelopCardInstanceZone,
} from '@engine/engine'
import { getCard, MAGES } from '@engine/data'
import { cardImageUrl, cardThumbUrl, mageTokenImageUrl, playerCardBackUrl, playerDeckCardBackUrl, playerTurnOrderTokenUrl, specificDeckBackUrl, specificDeckCardImageUrl, trinketDeckBackUrl } from '../card-images'
import type { BreachState, CardChoice, PlayerState } from '@engine/types'
import { useGame } from '../game/useGame'
import { BATTLE_BOARD_ADAPTER_KEY } from '../game/battle-board/adapter'
import CardHoverPreview from './CardHoverPreview.vue'
import CardSurface from './CardSurface.vue'
import { displayCardName, displayLocalizedMageName, displayMageSpecificDeckName } from '../i18n/display'
import { useEngineI18n } from '../i18n/engine'
import { prepHelpEn, prepHelpZh, type PrepHelpKey } from '../i18n/messages/prep-help'
import PileCountBadge from './PileCountBadge.vue'
import PlayerControls from './PlayerControls.vue'
import PlayerBreachArea from './PlayerBreachArea.vue'
import PlayerZoneArea from './PlayerZoneArea.vue'
import PlayerHandArea from './PlayerHandArea.vue'
import { breachPresentation } from '../breach-images'
import { mageImageUrls } from '../mage-images'
import { preloadImages } from '../image-preloader'

const {
  state, displayPlayer, isCurrentSelected, canActMain, canCast, canRequestEndTurn,
  canActivateAbilityInMain,
  aetherInfo, prepSpell, focusBreach, openBreach, gainCharge, activateAbility,
  debugCastAnyPreppedSpell,
  activatePreppedCardAction, activatePreppedSpellAction, preppedCardActions,
  activatePlayerCardInPlayAction, playerCardInPlayActions,
  isPendingPreppedSpellSelected, togglePendingPreppedSpell,
  getBoardCardSelection, isPendingBoardCardSelected, togglePendingBoardCard,
  playCard, playAllGems, castSpell, requestEndTurn, toMainPhase,
  gainFirethornTopCard,
  selectPlayer, clickDiscardCard, openPile, openDestroyedCardsPile, openSpecificDeckPile, openTrinketDeckPile, openPlayerCardsInPlayPile, resolveDecision, toggleHelp,
  getRecallActionsForPlayer, developCard, confirmRepeatedSpell,
  toRoman, showPreppedPassiveHint,
} = useGame()
const battleBoard = inject(BATTLE_BOARD_ADAPTER_KEY, null)

function submitSharedAction(
  predicate: (action: { type: string; args: unknown[] }) => boolean,
  fallback: () => void,
) {
  const action = battleBoard?.view.actions.find(candidate => predicate(candidate as { type: string; args: unknown[] }))
  if (battleBoard && action) {
    void battleBoard.submit(action)
    return
  }
  fallback()
}
const { t, optionLabel, locale } = useEngineI18n()

function prepMessage(key: PrepHelpKey, params: Record<string, string | number> = {}): string {
  const message = (locale.value === 'zh' ? prepHelpZh : prepHelpEn)[key]
  return typeof message === 'function' ? message(params) : message
}

const players = computed(() => state.game?.players ?? [])
const player = computed(() => displayPlayer.value!)
const playerAreaTurnArrival = ref(false)
const turnMarkerArrivalPlayerId = ref<string | null>(null)
let playerAreaTurnArrivalFrame: number | null = null
const handIncrease = ref<Record<string, number>>({})
const handIncreaseTimers = new Map<string, ReturnType<typeof setTimeout>>()
const chargeIncrease = ref<Record<string, number>>({})
const chargeIncreaseTimers = new Map<string, ReturnType<typeof setTimeout>>()
let imageWarmupTimer: ReturnType<typeof setTimeout> | null = null
const trinketDeckCards = computed(() => state.game ? getTrinketDeckCards(state.game) : [])
const trinketDeckTopCardKnown = computed(() => state.game ? isTrinketDeckCardRevealed(state.game, 0) : false)

function cardThumb(cardId: string): string | undefined {
  return cardThumbUrl(cardId) ?? cardImageUrl(cardId)
}

function visiblePlayerImageUrls(candidate: PlayerState): string[] {
  const urls = new Set<string>()
  const addUrl = (url?: string) => { if (url) urls.add(url) }
  const addCard = (cardId: string) => addUrl(cardThumb(cardId))

  addUrl(mageImageUrls(candidate.mageType)?.front)
  for (const breach of candidate.breaches) {
    if (breach.present === false) continue
    addUrl(breachPresentation(breach).imageUrl)
    breach.installedUpgrades?.forEach(addCard)
    if (breach.attachedRelic) addCard(breach.attachedRelic.cardId)
    breach.prepSpells.forEach((cardId, index) => {
      if (breach.preppedSpellFaceDown?.[index]) addUrl(playerCardBackUrl())
      else addCard(cardId)
    })
  }

  candidate.hand.forEach(addCard)
  candidate.playedThisTurn.forEach(addCard)
  candidate.swapZone?.forEach(addCard)
  candidate.developZone?.forEach(addCard)
  candidate.playerCardsInPlay?.forEach((cardId, index) => {
    if (candidate.playerCardSupplyTargets?.[index] == null) addCard(cardId)
  })
  if (candidate.discard[0]) addCard(candidate.discard[0])
  if (candidate.deck.length > 0) addUrl(playerDeckCardBackUrl(candidate.deck[0]))

  const specificDeck = candidate.specificDeck ?? []
  const mageDefinition = MAGES[candidate.mageType]
  const specificDeckIsVisible = mageDefinition?.specificDeckDisplay === 'face_up'
    || mageDefinition?.specificDeckDisplay === 'top_revealed'
  if (specificDeck[0] && specificDeckIsVisible) {
    const cardId = specificDeck[0]
    const specificUrl = specificDeckCardImageUrl(candidate.mageType, cardId, candidate.mageFormSide)
    if (specificUrl && specificUrl !== cardImageUrl(cardId)) addUrl(specificUrl)
    else addCard(cardId)
  } else if (specificDeck.length > 0 && mageDefinition?.specificDeckBack) {
    addUrl(specificDeckBackUrl(mageDefinition.specificDeckBack))
  }

  return [...urls]
}

watch(
  () => {
    const playerImages = [...players.value]
      .sort((left, right) => Number(left.id === state.selectedPlayer) - Number(right.id === state.selectedPlayer))
      .flatMap(visiblePlayerImageUrls)
    const developImages = state.game
      ? getDevelopZoneCards(state.game).flatMap(cardId => {
        const url = cardThumb(cardId)
        return url ? [url] : []
      })
      : []
    const trinketDeckImages = state.game
      ? [trinketDeckBackUrl(), ...(trinketDeckTopCardKnown.value && trinketDeckCards.value[0]
        ? [cardThumb(trinketDeckCards.value[0])].filter((url): url is string => !!url)
        : [])]
      : []
    return [...new Set([...playerImages, ...developImages, ...trinketDeckImages])]
  },
  (imageUrls) => {
    if (imageWarmupTimer) clearTimeout(imageWarmupTimer)
    imageWarmupTimer = setTimeout(() => {
      imageWarmupTimer = null
      void preloadImages(imageUrls)
    }, 0)
  },
  { immediate: true, flush: 'post' },
)

function clearHandIncrease(playerId: string) {
  const timer = handIncreaseTimers.get(playerId)
  if (timer) clearTimeout(timer)
  handIncreaseTimers.delete(playerId)
  delete handIncrease.value[playerId]
}

function clearAllHandIncreases() {
  for (const playerId of handIncreaseTimers.keys()) clearHandIncrease(playerId)
  handIncrease.value = {}
}
function clearChargeIncrease(playerId: string) {
  const timer = chargeIncreaseTimers.get(playerId)
  if (timer) clearTimeout(timer)
  chargeIncreaseTimers.delete(playerId)
  delete chargeIncrease.value[playerId]
}
function clearAllChargeIncreases() {
  for (const playerId of chargeIncreaseTimers.keys()) clearChargeIncrease(playerId)
  chargeIncrease.value = {}
}
watch(
  () => ({
    game: state.game,
    selectedPlayer: state.selectedPlayer,
    hands: state.game?.players.map(candidate => ({ id: candidate.id, count: candidate.hand.length })) ?? [],
    drawPhaseHandGainTotals: { ...state.drawPhaseHandGainTotals },
  }),
  (current, previous) => {
    if (current.game !== previous.game) {
      clearAllHandIncreases()
      clearAllChargeIncreases()
      return
    }
    if (current.selectedPlayer !== previous.selectedPlayer) clearHandIncrease(current.selectedPlayer)
    const previousCounts = new Map(previous.hands.map(({ id, count }) => [id, count]))
    for (const { id, count } of current.hands) {
      const delta = count - (previousCounts.get(id) ?? count)
      const drawPhaseGain = (current.drawPhaseHandGainTotals[id] ?? 0) - (previous.drawPhaseHandGainTotals[id] ?? 0)
      const visibleGain = delta - drawPhaseGain
      if (delta < 0) clearHandIncrease(id)
      if (visibleGain <= 0 || id === current.selectedPlayer) continue
      handIncrease.value[id] = (handIncrease.value[id] ?? 0) + visibleGain
      const timer = handIncreaseTimers.get(id)
      if (timer) clearTimeout(timer)
      handIncreaseTimers.set(id, setTimeout(() => clearHandIncrease(id), 3000))
    }
  },
)
watch(
  () => state.game?.chargeGainEvents?.length ?? 0,
  eventCount => {
    const game = state.game
    if (!game || eventCount <= 0) return
    const events = [...(game.chargeGainEvents ?? [])]
    delete game.chargeGainEvents
    for (const event of events) {
      chargeIncrease.value[event.playerId] = (chargeIncrease.value[event.playerId] ?? 0) + event.amount
      const timer = chargeIncreaseTimers.get(event.playerId)
      if (timer) clearTimeout(timer)
      chargeIncreaseTimers.set(event.playerId, setTimeout(() => clearChargeIncrease(event.playerId), 3000))
    }
  },
  { flush: 'sync' },
)
const aether = computed(() => aetherInfo(player.value))
const ready = computed(() => player.value.charge >= player.value.chargeThreshold)
const canAffordCharge = computed(() => !!state.game && canGainCharge(state.game, player.value.id))
const hasPreppedSpell = computed(() => !!state.game && getPreppedSpellChoices(state.game).length > 0)
const abilityNeedsPreppedSpell = computed(() =>
  MAGES[player.value?.mageType ?? '']?.abilityEffects.some(effect => effect.kind === 'cast_prepped_spell') ?? false,
)
const isMain = computed(() => state.phase === 'main')
const isCasting = computed(() => state.phase === 'casting')
const isDiscard = computed(() => state.phase === 'discard_order' && state.selectedPlayer === state.game?.currentTurn)
const deckPileDisplayOverride = computed(() =>
  state.deckPileDisplayOverrides[player.value.id] ??
    (state.deckDisplayOverride?.playerId === player.value.id ? state.deckDisplayOverride : null)
)
const deckPileCount = computed(() => deckPileDisplayOverride.value?.count ?? player.value.deck.length)
const displayedDeckCount = computed(() =>
  state.cardPileDisplayOverrides[`player:${player.value.id}:deck`]?.count ?? deckPileCount.value,
)
const deckTopCard = computed(() => {
  const motionDisplay = state.cardPileDisplayOverrides[`player:${player.value.id}:deck`]
  if (motionDisplay?.topCardId !== undefined) return motionDisplay.topCardId
  return deckPileDisplayOverride.value ? deckPileDisplayOverride.value.cardId : player.value.deck[0] ?? null
})
const deckBackImageUrl = computed(() => playerDeckCardBackUrl(deckTopCard.value))
const deckTopUsesTrinketBack = computed(() => deckBackImageUrl.value === trinketDeckBackUrl())
const deckBackImageAlt = computed(() => deckTopUsesTrinketBack.value
  ? t('piles.trinketDeckBack')
  : t('piles.playerDeckBack'))
const discardDisplayOverride = computed(() => state.discardPileDisplayOverrides[player.value.id] ??
  (state.discardTopDisplayOverride?.playerId === player.value.id ? state.discardTopDisplayOverride : null))
const discardTopCard = computed(() => {
  const motionDisplay = state.cardPileDisplayOverrides[`player:${player.value.id}:discard`]
  if (motionDisplay?.topCardId !== undefined) return motionDisplay.topCardId
  return discardDisplayOverride.value
    ? discardDisplayOverride.value.cardId
    : player.value.discard[0] ?? null
})
const discardTopInstanceId = computed(() => state.discardPileDisplayOverrides[player.value.id]
  || state.cardPileDisplayOverrides[`player:${player.value.id}:discard`]?.topCardId !== undefined
  ? undefined
  : state.game ? getPlayerCardInstanceZone(state.game, player.value.id, 'discard').instanceIds[0] : undefined)
const discardPileCount = computed(() => {
  return discardDisplayOverride.value?.count ?? player.value.discard.length
})
const displayedDiscardCount = computed(() =>
  state.cardPileDisplayOverrides[`player:${player.value.id}:discard`]?.count ?? discardPileCount.value,
)
const specificDeckCount = computed(() => state.cardPileDisplayOverrides[
  `player:${player.value.id}:specific_deck`
]?.count ?? specificDeckCards.value.length)
const trinketDeckCount = computed(() =>
  state.cardPileDisplayOverrides['nemesis:trinket_deck']?.count ?? trinketDeckCards.value.length,
)
const pendingBoardDiscardArrival = computed(() =>
  state.discardPileDisplayOverrides[player.value.id]?.boardArrival ?? null)
const eligibleRecallActions = computed(() => getRecallActionsForPlayer(player.value.id))
const hasRecallAction = computed(() => eligibleRecallActions.value.length > 0)
const showPulseTokens = computed(() => !!state.game && getSupplyMechanics(state.game).includes('pulse_token'))
const swapZoneOwners = computed(() => players.value.filter(candidate =>
  (candidate.swapZone?.length ?? 0) > 0 || MAGES[candidate.mageType]?.hasSwapZone === true ||
  (MAGES[candidate.mageType]?.swapZone?.length ?? 0) > 0,
))
const developZoneCards = computed(() => state.game ? getDevelopZoneCards(state.game) : [])
const mageDefinition = computed(() => MAGES[player.value?.mageType ?? ''])
const gameZoneVisibility = computed(() => state.game
  ? getGameZoneVisibility(state.game)
  : { swap: false, develop: false })
const breachCardInstanceIds = computed(() => state.game
  ? Object.fromEntries(player.value.breaches.map(breach => [breach.index, {
    spells: getBreachCardInstanceZone(state.game!, player.value.id, breach.index).instanceIds,
    attachedRelic: getBreachAttachedRelicZone(state.game!, player.value.id, breach.index)?.instanceIds[0],
  }]))
  : {})
const hasSwapZone = computed(() => gameZoneVisibility.value.swap)
const hasDevelopZone = computed(() => gameZoneVisibility.value.develop)
const developActions = computed(() => state.game ? getDevelopActions(state.game, state.selectedPlayer) : [])
const controlPlayers = computed(() => players.value.map((candidate, playerIndex) => ({
  id: candidate.id,
  mageName: displayLocalizedMageName(candidate.mageType),
  turnOrderTokenUrl: playerTurnOrderTokenUrl(playerIndex + 1),
  hp: candidate.hp,
  charge: candidate.charge,
  chargeThreshold: candidate.chargeThreshold,
  handCount: state.cardPileDisplayOverrides[`player:${candidate.id}:hand`]?.count ?? candidate.hand.length,
  destroyedCount: state.cardPileDisplayOverrides[`player:${candidate.id}:destroyed`]?.count ?? candidate.destroyedCards.length,
  handGain: handIncrease.value[candidate.id] ?? 0,
  chargeGain: chargeIncrease.value[candidate.id] ?? 0,
  exhausted: candidate.exhausted,
  selected: state.selectedPlayer === candidate.id,
  currentTurn: state.game?.currentTurn === candidate.id,
  turnMarkerArrival: turnMarkerArrivalPlayerId.value === candidate.id,
  endTurnActionAttention: !!state.endTurnActionHint
    && state.endTurnActionHint.viewPlayerId === candidate.id
    && state.selectedPlayer !== candidate.id,
})))
const endTurnActionSummary = computed(() => {
  const hint = state.endTurnActionHint
  if (!hint) return ''
  const targetPlayer = players.value.find(candidate => candidate.id === hint.viewPlayerId)
  const label = optionLabel(hint)
  if (state.selectedPlayer === hint.viewPlayerId || !targetPlayer) return label
  return t('controls.switchArea', {
    label,
    name: displayLocalizedMageName(targetPlayer.mageType),
  })
})
const isEndTurnActionTarget = (targetId: string) =>
  state.endTurnActionHint?.targetId === targetId
const hasSpecificDeck = computed(() => mageDefinition.value?.hasSpecificDeck === true)
const specificDeckName = computed(() => displayMageSpecificDeckName(
  player.value.mageType,
  mageDefinition.value?.specificDeckName ?? 'Specific Deck',
))
const specificDeckFaceUp = computed(() => mageDefinition.value?.specificDeckDisplay === 'face_up')
const specificDeckTopRevealed = computed(() => mageDefinition.value?.specificDeckDisplay === 'top_revealed')
const specificDeckTopIsVisible = computed(() => specificDeckFaceUp.value || specificDeckTopRevealed.value)
const specificDeckCards = computed(() => {
  const motionDisplay = state.cardPileDisplayOverrides[`player:${player.value.id}:specific_deck`]
  return [...(motionDisplay?.cardIds ?? player.value.specificDeck ?? [])]
})
const specificDeckTopImage = computed(() => specificDeckCards.value[0]
  ? specificDeckCardImageUrl(player.value.mageType, specificDeckCards.value[0], player.value.mageFormSide)
  : undefined)
const canBuyFirethorn = computed(() => player.value.mageType === 'inco' &&
  specificDeckCards.value.length > 0 && canActMain.value &&
  getSpendableAether(player.value, 'spell') >= 5)
const specificDeckActionAttention = computed(() =>
  isEndTurnActionTarget(`specific-deck:${player.value.id}`))
const recallActionAttention = computed(() =>
  isEndTurnActionTarget(`discard-pile:${player.value.id}`))
const doomTokenImage = computed(() => mageTokenImageUrl('doom_token_transparent'))
const doomTokenLabel = computed(() => t('controls.doomTokens', { count: Math.min(player.value.doomTokens ?? 0, 5) }))
const doomTokenTrack = computed(() => mageDefinition.value?.tracksDoom && doomTokenImage.value
  ? { imageUrl: doomTokenImage.value, label: doomTokenLabel.value, count: player.value.doomTokens ?? 0 }
  : null)
const knowledgeCount = computed(() => mageDefinition.value?.tracksKnowledge
  ? player.value.knowledge ?? 0
  : null)
const playerCardPlacementsInPlay = computed(() =>
  (player.value.playerCardsInPlay ?? [])
    .map((cardId, cardIndex) => ({ cardId, cardIndex }))
    .filter(({ cardIndex }) => player.value.playerCardSupplyTargets?.[cardIndex] == null),
)
const playerCardsInPlay = computed(() => playerCardPlacementsInPlay.value.map(({ cardId }) => cardId))
const specificDeckBackImage = computed(() =>
  mageDefinition.value?.specificDeckBack
    ? specificDeckBackUrl(mageDefinition.value.specificDeckBack)
    : undefined,
)
function onSpecificDeckBuyClick() {
  if (canBuyFirethorn.value) gainFirethornTopCard()
}
const draggingSpell = ref(false)
const draggedSpellId = ref<string | null>(null)
const draggedSpellIndex = ref<number | null>(null)
const draggedConjuredCard = ref(false)
// A real drag should not also trigger the click handler when the pointer is
// released. A short click still activates a while-prepped spell normally.
const suppressSpellClick = ref(false)
const dragPosition = ref({ x: 0, y: 0 })
let dragPointerId = -1
let dragStartX = 0
let dragStartY = 0
let dragCardWidth = 122
let dragCardHeight = 178
const phaseLabel = computed(() => {
  if (state.phase === 'casting' && state.game?.pendingEffect?.preppedPhase === 'casting_phase_end') {
    return t('phase.castingEnd')
  }
  return ({
    setup: t('phase.setup'),
    casting: t('phase.casting'),
    main: t('phase.main'),
    discard_order: t('phase.discard'),
    nemesis_main: t('phase.nemesisMain'),
    nemesis_draw: t('phase.nemesisDraw'),
    gameover: t('phase.gameover'),
  }[state.phase])
})

const DIR: Record<string, string> = { east: '→', south: '↓', west: '←', north: '↑' }

const conjuredCard = computed(() => {
  const decision = state.game?.pendingDecision
  const revealed = state.game?.pendingEffect?.conjuredCard
  return decision?.kind === 'select_conjure_breach' && revealed?.playerId === player.value.id
    && revealed.cardId === decision.cardId ? revealed : null
})

const conjureBreachChoice = (b: BreachState) => {
  const decision = state.game?.pendingDecision
  return decision?.kind === 'select_conjure_breach'
    ? decision.candidates.find(choice => choice.playerId === player.value.id && choice.breachIndex === b.index) ?? null
    : null
}

function isDualBreachCardId(cardId: string): boolean {
  return getCard(cardId).dualBreach === true
}

function spellPrepTargetIndex(b: BreachState, cardId = draggedSpellId.value ?? ''): number | null {
  const game = state.game
  if (!game || !cardId || !canActMain.value) return null
  const targets = getSpellBreachTargets(game, player.value.id, cardId)
  if (targets.includes(b.index)) return b.index
  // Dual-breach spells use the smaller returned Breach as the primary and
  // occupy primary + 1 as the partner. Drop targets on either side submit the
  // same primary Breach so prepSpell still performs one action.
  if (isDualBreachCardId(cardId) && targets.includes(b.index - 1)) return b.index - 1
  return null
}

const canPrep = (b: BreachState, cardId = draggedSpellId.value ?? '') =>
  spellPrepTargetIndex(b, cardId) !== null

interface DualPrepInfo {
  primaryIndex: number
  partnerIndex: number
  role: 'primary' | 'partner'
  pairs: string[]
}

function dualPrepInfo(b: BreachState): DualPrepInfo | null {
  const cardId = draggedSpellId.value ?? ''
  const game = state.game
  if (!draggingSpell.value || !game || !cardId || !canActMain.value || !isDualBreachCardId(cardId)) return null
  const targets = getSpellBreachTargets(game, player.value.id, cardId)
  if (targets.length === 0) return null
  const pairs = targets
    .filter(primary => primary === b.index || primary + 1 === b.index)
    .map(primary => `${primary}-${primary + 1}`)
  if (pairs.length === 0) return null
  const primaryIndex = targets.includes(b.index) ? b.index : b.index - 1
  return {
    primaryIndex,
    partnerIndex: primaryIndex + 1,
    role: primaryIndex === b.index ? 'primary' : 'partner',
    pairs,
  }
}

const isMustCastBreach = (b: BreachState) => {
  if (!canCast.value || state.game?.pendingDecision) return false
  if (b.prepSpells.length === 0 && !b.dualBreachReservation) return false
  return getCastableSpells(state.game!, player.value.id).some(spell => {
    if (!spell.mustCast) return false
    if (spell.breachIndex === b.index) return true
    const primary = player.value.breaches.find(breach => breach.index === spell.breachIndex)
    return primary?.prepSpellPartnerBreach?.[spell.spellIndex] === b.index
  })
}

const isCastableBreach = (b: BreachState) =>
  canCast.value && !state.game?.pendingDecision && b.prepSpells.length > 0

const isMandatoryPreppedEffect = (b: BreachState, spellIndex = 0) => {
  const decision = state.game?.pendingDecision
  return decision?.kind === 'confirm_prepped_effect'
    && decision.cardId === b.prepSpells[spellIndex]
    && decision.breachIndex === b.index
    && decision.spellIndex === spellIndex
}

const preppedSpellCastChoice = (b: BreachState, spellIndex = 0) => {
  const decision = state.game?.pendingDecision
  if (decision?.kind !== 'select_prepped_spell' || !b.prepSpells[spellIndex]) return null
  return decision.candidates.find(choice =>
    choice.playerId === player.value.id &&
    choice.breachIndex === b.index &&
    choice.spellIndex === spellIndex &&
    choice.cardId === b.prepSpells[spellIndex],
  ) ?? null
}

const isRepeatCastConfirmation = (b: BreachState, spellIndex = 0) => {
  const decision = state.game?.pendingDecision
  return decision?.kind === 'select_prepped_spell' && decision.repeat === true
    && !!preppedSpellCastChoice(b, spellIndex)
}

const pendingPreppedSpellChoice = (b: BreachState, spellIndex = 0) => {
  const decision = state.game?.pendingDecision
  if (decision?.kind !== 'select_prepped_spells' || !b.prepSpells[spellIndex]) return null
  return decision.candidates.find(choice =>
    choice.playerId === player.value.id &&
    choice.breachIndex === b.index &&
    choice.spellIndex === spellIndex &&
    choice.cardId === b.prepSpells[spellIndex],
  ) ?? null
}

const pendingCastSpell = (b: BreachState, spellIndex = 0) => {
  const pending = state.game?.pendingEffect?.pendingSpellCast
  if (!pending || !state.game?.pendingDecision || !b.prepSpells[spellIndex]) return false
  return pending.playerId === player.value.id
    && pending.breachIndex === b.index
    && pending.spellIndex === spellIndex
    && pending.cardId === b.prepSpells[spellIndex]
}

function isAwaitingDividedDamageConfirmation(b: BreachState, spellIndex: number): boolean {
  const decision = state.game?.pendingDecision
  const pending = state.game?.pendingEffect?.pendingSpellCast
  return decision?.kind === 'allocate_divided_damage'
    && !!pending
    && pending.playerId === player.value.id
    && pending.breachIndex === b.index
    && pending.spellIndex === spellIndex
    && pending.cardId === b.prepSpells[spellIndex]
}

function dividedDamageConfirmationSpell(b: BreachState) {
  const decision = state.game?.pendingDecision
  const pending = state.game?.pendingEffect?.pendingSpellCast
  if (decision?.kind !== 'allocate_divided_damage' || !pending) return null
  if (pending.playerId !== player.value.id || pending.breachIndex !== b.index) return null
  // The engine removes a spell from its breach when casting starts. Keep its
  // art in the original breach while damage is being allocated so the player
  // can click the spell a second time to confirm the allocation.
  if (!pending.discard) return null
  return pending
}

function displayedSpellStackIndex(b: BreachState, spellIndex: number): number {
  const pending = dividedDamageConfirmationSpell(b)
  return pending && spellIndex >= pending.spellIndex ? spellIndex + 1 : spellIndex
}

function confirmDividedDamageAllocation() {
  resolveDecision({ kind: 'allocate_divided_damage', action: 'confirm' })
}

const spellDamagePreview = (b: BreachState, spellIndex = 0) => {
  if (!state.game || !b.prepSpells[spellIndex]) return null

  const pending = state.game.pendingEffect?.pendingSpellCast
  if (pendingCastSpell(b, spellIndex) && pending) {
    const casterId = state.game.pendingEffect?.effectPlayerId ?? pending.playerId
    return getSpellDamagePreviewRange(state.game, casterId, player.value.id, b.index, spellIndex)
  }

  // Ability and card effects can ask the player to choose any player's
  // prepped spell, including during Main Phase. The decision owner is the
  // caster for this preview, while the displayed player's breach is the owner
  // of the prepped spell.
  const castChoice = preppedSpellCastChoice(b, spellIndex)
  const pendingChoice = pendingPreppedSpellChoice(b, spellIndex)
  const decision = state.game.pendingDecision
  const awaitingEffect = state.game.pendingEffect?.awaiting
  // Spell discard effects (such as Dispel) share the same decision kinds;
  // only cast effects should show an upcoming-damage badge.
  const isCastingSelection = awaitingEffect?.kind === 'cast_prepped_spell'
    || awaitingEffect?.kind === 'cast_any_number_prepped_spells'
  if (isCastingSelection && ((castChoice && decision?.kind === 'select_prepped_spell')
    || (pendingChoice && decision?.kind === 'select_prepped_spells'))) {
    const choice = castChoice ?? pendingChoice!
    const casterId = state.game.pendingEffect?.effectPlayerId
      ?? state.game.pendingEffect?.sourcePlayerId
      ?? choice.playerId
    return getSpellDamagePreviewRange(state.game, casterId, player.value.id, b.index, spellIndex)
  }

  // During casting, preview a prepped spell only while its card is hovered.
  // A pending decision belongs to another interaction and must not show a stale preview.
  if (!isCasting.value || !canCast.value || state.game.pendingDecision) return null
  return getSpellDamagePreviewRange(state.game, player.value.id, player.value.id, b.index, spellIndex)
}

const spellDamagePreviewLabel = (b: BreachState, spellIndex = 0) => {
  const preview = spellDamagePreview(b, spellIndex)
  if (!preview) return null
  return preview.min === preview.max ? `${preview.min}` : `${preview.min}/${preview.max}`
}

const typeClass = (cid: string) => {
  const type = getCard(cid).type
  if (type === 'gem' || type === 'relic' || type === 'treasure') return type
  return 'spell'
}

const handCardDisplay = computed(() => {
  const handInstanceIds = state.game
    ? getPlayerCardInstanceZone(state.game, player.value.id, 'hand').instanceIds
    : player.value.handInstanceIds ?? []
  const presentation = state.handDiscardPresentation?.playerId === player.value.id
    ? state.handDiscardPresentation.cards
    : null
  const cards: Array<{
    cardId: string
    instanceId?: string
    handIndex: number
    presentationKey?: string
    heldForPlay?: boolean
  }> = [...(presentation ?? player.value.hand.map((cardId, handIndex) => ({
    cardId,
    instanceId: handInstanceIds[handIndex],
    handIndex,
    presentationKey: undefined as string | undefined,
  })))]
  const heldPlay = state.handPlayPresentation?.playerId === player.value.id
    ? state.handPlayPresentation
    : null
  if (heldPlay) {
    cards.splice(Math.min(heldPlay.handIndex, cards.length), 0, {
      cardId: heldPlay.cardId,
      instanceId: heldPlay.instanceId,
      handIndex: heldPlay.handIndex,
      presentationKey: heldPlay.presentationKey,
      heldForPlay: true,
    })
  }
  return cards.map(({ cardId, instanceId, handIndex, presentationKey, heldForPlay }) => {
    const selection = boardCardChoice('hand', handIndex, cardId)
    const repeatConfirmation = !heldForPlay && isRepeatedHandSpellConfirmation(
      player.value.id, handIndex, cardId,
    )
    return {
      cardId,
      instanceId,
      handIndex,
      presentationKey,
      heldForPlay: !!heldForPlay,
      typeClass: typeClass(cardId),
      isSpell: getCard(cardId).type === 'spell',
      pending: !heldForPlay && !repeatConfirmation && !!selection,
      selected: !heldForPlay && !repeatConfirmation && !!selection && isPendingBoardCardSelected(selection),
      repeatConfirmation,
      endTurnActionAttention: !heldForPlay && isEndTurnActionTarget(`hand-card:${player.value.id}:${handIndex}`),
    }
  })
})
const conjuredCardDisplay = computed(() => conjuredCard.value
  ? {
    cardId: conjuredCard.value.cardId,
    instanceId: conjuredCard.value.instanceId,
    typeClass: typeClass(conjuredCard.value.cardId),
  }
  : null)
const playerCardsInPlayDisplay = computed(() => playerCardPlacementsInPlay.value.map((placement, index) => ({
  cardId: placement.cardId,
  instanceId: state.game
    ? getPlayerCardInstanceZone(state.game, player.value.id, 'player_cards_in_play').instanceIds[placement.cardIndex]
    : undefined,
  cardIndex: placement.cardIndex,
  typeClass: typeClass(placement.cardId),
  actionAvailable: isPlayerCardInPlayAction(index, placement.cardId),
  requiredConfirmation: isRequiredPlayerCardEffect(placement.cardIndex, placement.cardId),
  endTurnActionAttention: isEndTurnActionTarget(`player-card-in-play:${player.value.id}:${placement.cardIndex}`),
  powerTokens: player.value.playerCardPowerTokens?.[placement.cardIndex] ?? 0,
})))

const isFaceDownPreppedSpell = (b: BreachState, spellIndex: number) =>
  b.preppedSpellFaceDown?.[spellIndex] === true
const isPendingConjureBreachArrival = (b: BreachState, spellIndex: number) => {
  const pending = state.pendingConjureBreachArrival
  return pending?.playerId === player.value.id && pending.breachIndex === b.index &&
    breachCardInstanceIds.value[b.index]?.spells[spellIndex] === pending.instanceId
}

const draggedSpellPreviewUrl = computed(() => {
  const cardId = draggedSpellId.value
  if (!cardId) return undefined
  return cardImageUrl(cardId)
})

function breachCosts(b: BreachState) {
  return getBreachActionCosts(state.game!, player.value.id, b.index) ?? { focus: 0, open: 0 }
}

function isPreppedActionCard(index: number, cardId: string): boolean {
  return preppedCardActions.value.some(action =>
    action.choices.some(choice =>
      choice.zone === 'played_this_turn' && choice.index === index && choice.cardId === cardId))
}

function isPreppedSpellAction(b: BreachState, spellIndex: number): boolean {
  return preppedCardActions.value.some(action =>
    action.kind === 'activate_effect'
      && action.breachIndex === b.index
      && action.spellIndex === spellIndex)
}

function passivePreppedDamageBlocks(cardId: string) {
  return (getCard(cardId).effects ?? []).filter(block =>
    block.trigger.kind === 'while_prepped' && block.trigger.phase === 'on_suffer_damage')
}

function passivePreppedChargeAmount(cardId: string): number {
  const blocks = passivePreppedDamageBlocks(cardId)
  if (blocks.length === 0) return 0
  let total = 0
  for (const block of blocks) {
    for (const effect of block.effects) {
      if (effect.kind !== 'gain_charge') return 0
      total += Math.max(0, effect.amount)
    }
  }
  return total
}

function hasPreppedPassiveTrigger(b: BreachState, spellIndex = 0): boolean {
  const cardId = b.prepSpells[spellIndex]
  return !!cardId && passivePreppedDamageBlocks(cardId).length > 0
}

function preppedPassiveBadge(b: BreachState, spellIndex = 0): string | null {
  const cardId = b.prepSpells[spellIndex]
  if (!cardId || passivePreppedDamageBlocks(cardId).length === 0) return null
  const amount = passivePreppedChargeAmount(cardId)
  return amount > 0
    ? prepMessage('prepHelp.passive.chargeBadge', { amount })
    : prepMessage('prepHelp.passive.damageBadge')
}

function preppedPassiveTooltip(b: BreachState, spellIndex = 0): string | null {
  const cardId = b.prepSpells[spellIndex]
  if (!cardId || passivePreppedDamageBlocks(cardId).length === 0) return null
  return prepMessage('prepHelp.passive.tooltip', { card: displayCardName(cardId) })
}

const prepNotice = computed<{ tone: 'warn' | 'info'; title: string; detail: string } | null>(() => {
  const game = state.game
  if (!game) return null
  if (state.phase === 'casting' && state.mainPhaseBlockedCards.length > 0) {
    const spells = state.mainPhaseBlockedCards.map(item =>
      prepMessage('prepHelp.mustCast.item', {
        card: displayCardName(item.cardId),
        breach: toRoman(item.breachIndex),
      }))
    return {
      tone: 'warn',
      title: prepMessage('prepHelp.mustCast.title'),
      detail: prepMessage('prepHelp.mustCast.detail', {
        spells: spells.join(locale.value === 'zh' ? '；' : '; '),
      }),
    }
  }
  const pending = game.pendingDecision
  if (state.phase === 'casting' && game.pendingEffect?.preppedPhase === 'casting_phase_end' &&
    pending?.kind === 'choose_one' && pending.options.some(option => option.id === 'use') &&
    pending.options.some(option => option.id === 'skip')) {
    const cardId = game.pendingEffect.sourceCardId ??
      (typeof pending.promptParams?.card === 'string' ? pending.promptParams.card : undefined)
    return {
      tone: 'info',
      title: prepMessage('prepHelp.castingEnd.title'),
      detail: prepMessage('prepHelp.castingEnd.detail', {
        card: cardId ? displayCardName(cardId) : '',
      }),
    }
  }
  if (state.passivePrepHint) {
    const cardId = state.passivePrepHint.cardId
    return {
      tone: 'info',
      title: displayCardName(cardId),
      detail: prepMessage('prepHelp.passive.clickHint', {
        card: displayCardName(cardId),
        amount: passivePreppedChargeAmount(cardId) || 1,
      }),
    }
  }
  return null
})

/** Identify repeatable Main Phase while-prepped effects even when their
 * activation condition is currently unavailable (for example, Wildfire Whip
 * with less than two Aether). This keeps the card visibly actionable while
 * preventing a click from falling through to normal spell casting. */
function isRepeatablePreppedSpell(b: BreachState, spellIndex: number): boolean {
  if (!isMain.value || !isCurrentSelected.value) return false
  const cardId = b.prepSpells[spellIndex]
  if (!cardId) return false
  return (getCard(cardId).effects ?? []).some(block =>
    block.trigger.kind === 'while_prepped'
      && block.trigger.phase === 'main_phase'
      && block.manualActivation === true
      && block.oncePerTurn !== true)
}

function handleEndTurn() {
  requestEndTurn()
}

function dismissEndTurnWarning(event: PointerEvent) {
  if (!state.endTurnWarningVisible && !state.endTurnActionHint) return
  const target = event.target
  if (target instanceof Element && target.closest('.end-turn-action')) return
  const playerButton = target instanceof Element ? target.closest<HTMLElement>('[data-player-control-id]') : null
  const clickedPlayerId = playerButton?.dataset.playerControlId
  const actionTarget = target instanceof Element ? target.closest<HTMLElement>('[data-main-action-id]') : null
  const clickedActionId = actionTarget?.dataset.mainActionId
  state.endTurnWarningVisible = false
  if (clickedPlayerId === state.endTurnActionHint?.viewPlayerId) return
  if (clickedActionId === state.endTurnActionHint?.targetId) {
    state.endTurnActionHint = null
    return
  }
  state.endTurnActionHint = null
}

function isDecisionBreachTarget(b: BreachState): boolean {
  const decision = state.game?.pendingDecision
  return (decision?.kind === 'select_breach' || decision?.kind === 'select_exhaust_breach')
    && decision.candidates.some(choice => choice.playerId === player.value.id && choice.breachIndex === b.index)
}

function effectFocusChoice(b: BreachState) {
  const decision = state.game?.pendingDecision
  if (decision?.kind !== 'select_breach' || decision.action === 'attach' || b.opened || b.focusCount >= b.focusToOpen) return null
  return decision.candidates.find(choice =>
    choice.playerId === player.value.id && choice.breachIndex === b.index) ?? null
}

function boardCardChoice(zone: CardChoice['zone'], index: number, cardId: string) {
  return getBoardCardSelection(player.value.id, zone, index, cardId)
}

function isRepeatedHandSpellConfirmation(playerId: string, index: number, cardId: string): boolean {
  const decision = state.game?.pendingDecision
  return decision?.kind === 'select_collective_cards' && decision.repeat === true &&
    decision.candidates.some(candidate => candidate.playerId === playerId &&
      candidate.choice.zone === 'hand' && candidate.choice.index === index &&
      candidate.choice.cardId === cardId)
}

function clickPlayedCard(index: number) {
  const cardId = player.value.playedThisTurn[index]
  if (!cardId) return
  const boardChoice = boardCardChoice('played_this_turn', index, cardId)
  if (boardChoice) {
    togglePendingBoardCard(boardChoice)
    return
  }
  if (state.game?.pendingDecision) return
  if (!canActMain.value) return
  if (!isPreppedActionCard(index, cardId)) return
  activatePreppedCardAction({
    zone: 'played_this_turn', index, cardId, cardName: displayCardName(cardId),
  })
}

function clickSwapZoneCard(ownerId: string, index: number, cardId: string) {
  if (!cardId) return
  const boardChoice = getBoardCardSelection(ownerId, 'swap_zone', index, cardId)
  if (boardChoice) togglePendingBoardCard(boardChoice)
}

function isPlayerCardInPlayAction(index: number, cardId: string): boolean {
  const placement = playerCardPlacementsInPlay.value[index]
  return !!placement && placement.cardId === cardId && playerCardInPlayActions.value.some(action =>
    action.cardIndex === placement.cardIndex && action.cardId === cardId,
  )
}

function isRequiredPlayerCardEffect(cardIndex: number, cardId: string): boolean {
  const decision = state.game?.pendingDecision
  return decision?.kind === 'confirm_player_card_effect'
    && decision.playerId === player.value.id
    && decision.cardIndex === cardIndex
    && decision.cardId === cardId
}

function preferredAutoPrepBreachIndex(candidateIndexes: number[]): number | undefined {
  const candidates = new Set(candidateIndexes)
  const eligible = player.value.breaches.filter(breach => candidates.has(breach.index))
  const rightmost = (breaches: BreachState[]) =>
    [...breaches].sort((left, right) => right.index - left.index)[0]?.index

  return rightmost(eligible.filter(breach => breach.opened))
    ?? rightmost(eligible.filter(breach => breach.focusedThisTurn))
    ?? rightmost(eligible)
}

function clickPlayerCardInPlay(index: number) {
  const placement = playerCardPlacementsInPlay.value[index]
  const decision = state.game?.pendingDecision
  if (decision?.kind === 'confirm_player_card_effect' && decision.playerId === player.value.id) {
    if (placement && decision.cardIndex === placement.cardIndex && decision.cardId === placement.cardId) {
      resolveDecision({ kind: 'confirm_player_card_effect', accepted: true })
    } else if (playerCardsInPlay.value.length > 1) {
      openPlayerCardsInPlayPile()
    }
    return
  }
  if (!state.game || state.phase !== 'main' || state.game.currentTurn === 'nemesis' || state.game.pendingDecision || state.game.pendingEffect) return
  if (playerCardsInPlay.value.length > 1) {
    const hasVisibleAction = playerCardPlacementsInPlay.value.some((placement, visibleIndex) =>
      isPlayerCardInPlayAction(visibleIndex, placement.cardId),
    )
    if (hasVisibleAction) openPlayerCardsInPlayPile()
    return
  }
  if (!placement || !isPlayerCardInPlayAction(index, placement.cardId)) return
  activatePlayerCardInPlayAction(placement.cardIndex)
}

function clickHand(i: number) {
  if (state.cardMotionBatchActive) return
  const cid = player.value.hand[i]
  if (!cid) return
  if (isRepeatedHandSpellConfirmation(player.value.id, i, cid)) {
    confirmRepeatedSpell()
    return
  }
  const boardChoice = boardCardChoice('hand', i, cid)
  if (boardChoice) {
    togglePendingBoardCard(boardChoice)
    return
  }
  if (state.game?.pendingDecision) return
  if (!canActMain.value) return
  if (getCard(cid).type === 'spell') {
    const candidateIndexes = getSpellBreachTargets(state.game!, player.value.id, cid)
    const breachIndex = preferredAutoPrepBreachIndex(candidateIndexes)
    if (breachIndex !== undefined) {
      submitSharedAction(
        action => action.type === 'prep' && action.args[0] === player.value.id &&
          action.args[1] === cid && action.args[2] === breachIndex && action.args[3] === i,
        () => prepSpell(i, breachIndex),
      )
    }
    return
  }
  submitSharedAction(
    action => action.type === 'play' && action.args[0] === player.value.id &&
      action.args[1] === cid && action.args[2] === i,
    () => playCard(i),
  )
}

function clickConjuredCard() {
  if (suppressSpellClick.value) {
    suppressSpellClick.value = false
    return
  }
  const decision = state.game?.pendingDecision
  if (decision?.kind !== 'select_conjure_breach' || !conjuredCard.value ||
    decision.cardId !== conjuredCard.value.cardId) return
  const candidates = decision.candidates.filter(candidate => candidate.playerId === player.value.id)
  const breachIndex = preferredAutoPrepBreachIndex(candidates.map(candidate => candidate.breachIndex))
  const choice = candidates.find(candidate => candidate.breachIndex === breachIndex)
  if (choice) void resolveDecision({ kind: 'select_conjure_breach', choice })
}

function startSpellPointerDrag(i: number, event: PointerEvent) {
  if (state.cardMotionBatchActive) return
  if (boardCardChoice('hand', i, player.value.hand[i] ?? '')) return
  if (state.game?.pendingDecision) return
  if (event.button !== 0 || !canActMain.value || getCard(player.value.hand[i]).type !== 'spell') return
  suppressSpellClick.value = false
  const source = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null
  dragCardWidth = source?.width ?? 122
  dragCardHeight = source?.height ?? 178
  state.prepTarget = null
  draggedSpellId.value = player.value.hand[i]!
  draggedSpellIndex.value = i
  draggedConjuredCard.value = false
  dragPosition.value = { x: event.clientX, y: event.clientY }
  dragPointerId = event.pointerId
  dragStartX = event.clientX
  dragStartY = event.clientY
  window.addEventListener('pointermove', handleSpellPointerMove, { passive: false })
  window.addEventListener('pointerup', finishSpellPointerDrag, { once: true })
  window.addEventListener('pointercancel', cancelSpellPointerDrag, { once: true })
}

function developZoneActionAvailable(index: number): boolean {
  return developActions.value.some(action => action.source === 'develop_zone' && action.index === index)
}

function clickDevelopZoneCard(index: number) {
  if (!developZoneActionAvailable(index)) return
  developCard('develop_zone', index)
}

const swapZoneDisplay = computed(() => swapZoneOwners.value.map(owner => {
  const seen = new Map<string, number>()
  const held = state.swapZoneDisplayHolds[owner.id]
  const remembered = state.swapZoneCardKeys[owner.id]
  const rememberedKeys = remembered?.cardIds.length === (owner.swapZone ?? []).length &&
    remembered.cardIds.every((cardId, index) => cardId === owner.swapZone?.[index])
    ? remembered.motionKeys
    : null
  const cards = (owner.swapZone ?? []).map((cardId, index) => {
    const occurrence = seen.get(cardId) ?? 0
    seen.set(cardId, occurrence + 1)
    return {
      cardId,
      instanceId: state.game ? getPlayerCardInstanceZone(state.game, owner.id, 'swap_zone').instanceIds[index] ?? '' : '',
      index,
      motionKey: held?.survivorKeys[index] ?? rememberedKeys?.[index] ?? `swap-${owner.id}-${cardId}-${occurrence}`,
      heldForDeparture: false,
    }
  })
  if (held && !held.departing) {
    cards.splice(Math.min(Math.max(0, held.index), cards.length), 0, {
      cardId: held.cardId,
      instanceId: held.instanceId,
      index: -1,
      motionKey: held.motionKey,
      heldForDeparture: true,
    })
  }
  return {
    id: owner.id,
    cards: cards.map(({ cardId, instanceId, index, motionKey, heldForDeparture }) => {
      const selection = heldForDeparture ? null : getBoardCardSelection(owner.id, 'swap_zone', index, cardId)
      return {
        key: motionKey,
        motionKey,
        instanceId,
        cardId,
        index,
        typeClass: typeClass(cardId),
        heldForDeparture,
        pending: !heldForDeparture && !!selection,
        selected: !heldForDeparture && !!selection && isPendingBoardCardSelected(selection),
      }
    }),
  }
}))
const playedZoneDisplay = computed(() => {
  // While a played card is held in hand waiting for its own decision, keep the
  // Played Zone layout as it was: the held copy must not reserve a slot or
  // trigger a reflow until its decision resolves and it actually flies in.
  // The pending state is what ends the hold in finishPendingPlayCardFlight.
  const presentation = state.handPlayPresentation
  const heldOccurrence = presentation?.playerId === player.value.id
    && (!!state.game?.pendingDecision || !!state.game?.pendingEffect)
    && !(state.pendingPlayCardDecisionRelease?.instanceId === presentation.instanceId &&
      state.pendingPlayCardDecisionRelease.revealedInPlayedZone)
    ? { instanceId: presentation.instanceId }
    : null
  const seen = new Map<string, number>()
  const playedInstanceIds = state.game
    ? getPlayerCardInstanceZone(state.game, player.value.id, 'played_this_turn').instanceIds
    : player.value.playedThisTurnInstanceIds ?? []
  return player.value.playedThisTurn.flatMap((cardId, index) => {
    const instanceId = playedInstanceIds[index] ?? ''
    const occurrence = seen.get(cardId) ?? 0
    seen.set(cardId, occurrence + 1)
    if (heldOccurrence && heldOccurrence.instanceId === instanceId) {
      return []
    }
    const selection = boardCardChoice('played_this_turn', index, cardId)
    return [{
      key: `${cardId}${index}`,
      motionKey: `played-${player.value.id}-${cardId}-${occurrence}`,
      instanceId,
      ownerId: player.value.id,
      cardId,
      index,
      occurrence,
      typeClass: typeClass(cardId),
      preppedAction: isPreppedActionCard(index, cardId),
      endTurnActionAttention: isEndTurnActionTarget(`played-card:${player.value.id}:${index}`),
      pending: !!selection,
      selected: !!selection && isPendingBoardCardSelected(selection),
    }]
  })
})
const discardZoneDisplay = computed(() => state.discardRemaining.map((cardId, index) => ({
  key: `discard-slot-${index}`,
  motionKey: `discard-slot-${index}`,
  cardId,
  index,
  typeClass: typeClass(cardId),
})))
const developZoneDisplay = computed(() => {
  const instanceIds = state.game ? getSharedDevelopCardInstanceZone(state.game).instanceIds : []
  const seen = new Map<string, number>()
  return developZoneCards.value.map((cardId, index) => {
    const actionAvailable = developZoneActionAvailable(index)
    const occurrence = seen.get(cardId) ?? 0
    seen.set(cardId, occurrence + 1)
    return {
      key: `develop-${cardId}-${index}`,
      motionKey: `develop-${cardId}-${occurrence}`,
      cardId,
      instanceId: instanceIds[index] ?? '',
      index,
      typeClass: typeClass(cardId),
      actionAvailable,
      endTurnActionAttention: isEndTurnActionTarget(`develop-zone-card:${index}`),
    }
  })
})

function startConjuredCardDrag(event: PointerEvent) {
  if (event.button !== 0 || !conjuredCard.value) return
  suppressSpellClick.value = false
  const source = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null
  dragCardWidth = source?.width ?? 122
  dragCardHeight = source?.height ?? 178
  state.prepTarget = null
  draggedSpellId.value = conjuredCard.value.cardId
  draggedSpellIndex.value = null
  draggedConjuredCard.value = true
  dragPosition.value = { x: event.clientX, y: event.clientY }
  dragPointerId = event.pointerId
  dragStartX = event.clientX
  dragStartY = event.clientY
  window.addEventListener('pointermove', handleSpellPointerMove, { passive: false })
  window.addEventListener('pointerup', finishSpellPointerDrag, { once: true })
  window.addEventListener('pointercancel', cancelSpellPointerDrag, { once: true })
}

function handleSpellPointerMove(event: PointerEvent) {
  if (event.pointerId !== dragPointerId) return
  dragPosition.value = { x: event.clientX, y: event.clientY }
  const distance = Math.hypot(event.clientX - dragStartX, event.clientY - dragStartY)
  if (distance > 5) {
    if (!draggingSpell.value) {
      draggingSpell.value = true
      // A real drag is a modal pointer interaction: close any preview that
      // was already visible and prevent the click produced on release from
      // activating whichever card is underneath the pointer.
      window.dispatchEvent(new Event('card-preview-dismiss'))
      window.addEventListener('click', blockSpellDragClick, true)
    }
    suppressSpellClick.value = true
  }
  if (draggingSpell.value) event.preventDefault()
}

function blockSpellDragClick(event: MouseEvent) {
  if (!suppressSpellClick.value) return
  event.preventDefault()
  event.stopImmediatePropagation()
  suppressSpellClick.value = false
  window.removeEventListener('click', blockSpellDragClick, true)
}

function finishSpellPointerDrag(event: PointerEvent) {
  if (event.pointerId !== dragPointerId) return
  const wasDragging = draggingSpell.value
  const spellIndex = draggedSpellIndex.value
  const conjuredSource = draggedConjuredCard.value
  // A spell is prepared when the dragged card overlaps a legal Breach. The
  // pointer may be just outside the Breach when the player releases, so the
  // drop target is based on rectangle intersection rather than pointer hit
  // testing. Pick the Breach with the greatest overlap if two are touched.
  const dragPreview = document.querySelector<HTMLElement>('.spell-drag-preview')
  const dragWidth = dragPreview?.offsetWidth ?? dragCardWidth
  const dragHeight = dragPreview?.offsetHeight ?? dragCardHeight
  const draggedRect = {
    left: event.clientX - dragWidth / 2,
    right: event.clientX + dragWidth / 2,
    top: event.clientY - dragHeight / 2,
    bottom: event.clientY + dragHeight / 2,
  }
  const overlapArea = (a: typeof draggedRect, b: DOMRect) => {
    const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
    const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
    return width * height
  }
  const breachCandidates = [...document.querySelectorAll<HTMLElement>('[data-breach-index]')]
    .map(element => {
      const rect = element.getBoundingClientRect()
      return {
        element,
        area: overlapArea(draggedRect, rect),
        touches: draggedRect.left <= rect.right && draggedRect.right >= rect.left
          && draggedRect.top <= rect.bottom && draggedRect.bottom >= rect.top,
      }
    })
    .filter(candidate => candidate.touches)
  const handBreachTarget = breachCandidates
    .map(candidate => ({
      ...candidate,
      breach: player.value.breaches.find(item => item.index === Number(candidate.element.dataset.breachIndex)),
    }))
    .filter(candidate => !!candidate.breach && (conjuredSource
      ? !!conjureBreachChoice(candidate.breach)
      : canPrep(candidate.breach, draggedSpellId.value ?? '')))
    .sort((a, b) => b.area - a.area || Number(a.element.dataset.breachIndex) - Number(b.element.dataset.breachIndex))[0]?.element
  const target = handBreachTarget
  const breachIndex = target ? Number(target.dataset.breachIndex) : NaN
  removeSpellPointerListeners()
  draggingSpell.value = false
  draggedSpellId.value = null
  draggedSpellIndex.value = null
  draggedConjuredCard.value = false
  if (wasDragging) {
    // Browsers may still dispatch click after a pointer drag. Keep the flag
    // until that synthetic click is consumed, then clear it as a fallback for
    // releases outside the card.
    suppressSpellClick.value = true
    window.setTimeout(() => {
      suppressSpellClick.value = false
      window.removeEventListener('click', blockSpellDragClick, true)
    }, 0)
  }
  if (wasDragging) {
    if (conjuredSource && target) {
      const breach = player.value.breaches.find(item => item.index === breachIndex)
      const choice = breach && conjureBreachChoice(breach)
      if (choice) resolveDecision({ kind: 'select_conjure_breach', choice })
    } else if (spellIndex !== null && target) {
      const breach = player.value.breaches.find((item) => item.index === breachIndex)
      if (breach) {
        // A hand spell uses the normal prep flow even if the target Breach
        // already contains a spell. Multi-spell Breaches can still stack;
        // an existing spell is never replaced by a hand drag.
        const prepTargetIndex = spellPrepTargetIndex(breach, player.value.hand[spellIndex])
        if (prepTargetIndex !== null) {
          const handSpellId = player.value.hand[spellIndex]
          submitSharedAction(
            action => action.type === 'prep' && action.args[0] === player.value.id &&
              action.args[1] === handSpellId && action.args[2] === breach.index &&
              action.args[3] === spellIndex,
            () => prepSpell(spellIndex, prepTargetIndex, { animate: false }),
          )
        }
      }
    }
  }
}

function cancelSpellPointerDrag() {
  removeSpellPointerListeners()
  window.removeEventListener('click', blockSpellDragClick, true)
  draggingSpell.value = false
  draggedSpellId.value = null
  draggedSpellIndex.value = null
  draggedConjuredCard.value = false
  state.prepTarget = null
  suppressSpellClick.value = false
}

function removeSpellPointerListeners() {
  window.removeEventListener('pointermove', handleSpellPointerMove)
  window.removeEventListener('pointerup', finishSpellPointerDrag)
  window.removeEventListener('pointercancel', cancelSpellPointerDrag)
  dragPointerId = -1
}

onBeforeUnmount(removeSpellPointerListeners)
onMounted(() => {
  window.addEventListener('pointerdown', dismissEndTurnWarning)
})
watch(() => state.selectedPlayer, (selectedPlayer, previousSelectedPlayer) => {
  if (!previousSelectedPlayer || selectedPlayer === previousSelectedPlayer) return

  playerAreaTurnArrival.value = false
  turnMarkerArrivalPlayerId.value = null
  if (playerAreaTurnArrivalFrame !== null) cancelAnimationFrame(playerAreaTurnArrivalFrame)
  playerAreaTurnArrivalFrame = requestAnimationFrame(() => {
    playerAreaTurnArrivalFrame = null
    playerAreaTurnArrival.value = true
    if (state.game?.currentTurn === selectedPlayer) turnMarkerArrivalPlayerId.value = selectedPlayer
  })
})
watch(draggingSpell, (dragging) => {
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('spell-dragging', dragging)
  }
  if (dragging && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('card-preview-dismiss'))
  }
})
watch(
  [() => state.phase, () => state.selectedPlayer, () => state.game?.currentTurn],
  ([phase, , currentTurn], previous) => {
    state.endTurnWarningVisible = false
    if (phase !== 'main' || currentTurn !== previous[2]) state.endTurnActionHint = null
  },
)
  onBeforeUnmount(() => {
    clearAllHandIncreases()
  clearAllChargeIncreases()
  if (imageWarmupTimer) clearTimeout(imageWarmupTimer)
  if (playerAreaTurnArrivalFrame !== null) cancelAnimationFrame(playerAreaTurnArrivalFrame)
  window.removeEventListener('click', blockSpellDragClick, true)
  if (typeof document !== 'undefined') document.body.classList.remove('spell-dragging')
  window.removeEventListener('pointerdown', dismissEndTurnWarning)
})

function clickBreach(b: BreachState) {
  if (b.present === false) return
  const breachDecision = state.game?.pendingDecision
  if (breachDecision?.kind === 'select_breach') {
    const choice = breachDecision.candidates.find(candidate =>
      candidate.playerId === player.value.id && candidate.breachIndex === b.index)
    if (choice) resolveDecision({ kind: 'select_breach', choice })
    return
  }
  if (breachDecision?.kind === 'select_exhaust_breach') {
    const choice = breachDecision.candidates.find(candidate =>
      candidate.playerId === player.value.id && candidate.breachIndex === b.index)
    if (choice) resolveDecision({ kind: 'select_exhaust_breach', choice })
    return
  }
  if (isMandatoryPreppedEffect(b)) {
    return
  }
  if (state.game?.pendingDecision) return
  if (isCastableBreach(b)) { castSpell(b.index); return }
}

function clickFocusButton(b: BreachState) {
  if (b.present === false || b.opened) return
  const choice = effectFocusChoice(b)
  if (choice) {
    resolveDecision({ kind: 'select_breach', choice })
    return
  }
  if (state.game?.pendingDecision || !canActMain.value) return
  focusBreach(b.index)
}

function confirmMandatoryPreppedEffect(b: BreachState) {
  if (b.present === false) return
  if (!isMandatoryPreppedEffect(b)) return
  resolveDecision({ kind: 'confirm_prepped_effect', accepted: true })
}

function clickSpellFrame(b: BreachState, spellIndex: number) {
  if (b.present === false) return
  if (suppressSpellClick.value) {
    suppressSpellClick.value = false
    return
  }
  if (isAwaitingDividedDamageConfirmation(b, spellIndex)) {
    resolveDecision({ kind: 'allocate_divided_damage', action: 'confirm' })
    return
  }
  const pendingChoice = pendingPreppedSpellChoice(b, spellIndex)
  if (pendingChoice) {
    togglePendingPreppedSpell(pendingChoice)
    return
  }
  const castChoice = preppedSpellCastChoice(b, spellIndex)
  if (castChoice) {
    resolveDecision({ kind: 'select_prepped_spell', choice: castChoice })
    return
  }
  if (isMandatoryPreppedEffect(b, spellIndex)) {
    confirmMandatoryPreppedEffect(b)
    return
  }
  if (isRepeatablePreppedSpell(b, spellIndex) && !isPreppedSpellAction(b, spellIndex)) {
    return
  }
  if (isPreppedSpellAction(b, spellIndex)) {
    activatePreppedSpellAction(b.index, spellIndex)
    return
  }
  if (isCastableBreach(b)) { castSpell(b.index, spellIndex); return }
  if (!state.game?.pendingDecision && hasPreppedPassiveTrigger(b, spellIndex)) {
    const cardId = b.prepSpells[spellIndex]
    if (cardId) showPreppedPassiveHint(cardId, b.index, spellIndex)
  }
}

const breachDisplayBindings = {
  canPrep,
  dualPrepInfo,
  conjureBreachChoice,
  isCastableBreach,
  isMustCastBreach,
  isMandatoryPreppedEffect,
  preppedSpellCastChoice,
  isRepeatCastConfirmation,
  pendingPreppedSpellChoice,
  pendingCastSpell,
  isPreppedSpellAction,
  isRepeatablePreppedSpell,
  preppedPassiveBadge,
  preppedPassiveTooltip,
  isAwaitingDividedDamageConfirmation,
  dividedDamageConfirmationSpell,
  displayedSpellStackIndex,
  isDecisionBreachTarget,
  effectFocusChoice,
  breachCosts,
  isFaceDownPreppedSpell,
  isPendingConjureBreachArrival,
  isPendingPreppedSpellSelected,
  spellDamagePreviewLabel,
  isEndTurnActionTarget,
}

function finishPlayerTurnArrival(event: AnimationEvent) {
  if (event.animationName !== 'player-area-turn-arrival') return
  playerAreaTurnArrival.value = false
  turnMarkerArrivalPlayerId.value = null
}
</script>

<template>
  <div
    class="player-area"
    :data-player-area-id="player.id"
    :class="{ 'turn-arrival': playerAreaTurnArrival }"
    @animationend="finishPlayerTurnArrival"
  >
    <div
      v-if="draggingSpell && draggedSpellId"
      class="spell-drag-preview game-highlight game-highlight--context"
      :style="{ left: `${dragPosition.x}px`, top: `${dragPosition.y}px` }"
    >
      <img
        v-if="draggedSpellPreviewUrl"
        :src="draggedSpellPreviewUrl"
        :alt="displayCardName(draggedSpellId)"
        draggable="false"
      />
      <span v-else>{{ displayCardName(draggedSpellId) }}</span>
    </div>
    <div class="char-row"></div>

    <PlayerBreachArea
      :owner-id="player.id"
      :breaches="player.breaches"
      :card-instance-ids-by-breach="breachCardInstanceIds"
      :can-act-main="canActMain"
      :has-pending-decision="!!state.game?.pendingDecision"
      :dragging-spell="draggingSpell"
      :dragged-spell-id="draggedSpellId"
      :dragged-conjured-card="draggedConjuredCard"
      :ui="breachDisplayBindings"
      @click-breach="clickBreach"
      @click-focus="clickFocusButton"
      @open-breach="openBreach"
      @click-spell="clickSpellFrame"
      @confirm-divided-damage="confirmDividedDamageAllocation"
    />
    <button
      class="trinket-deck-pile"
      type="button"
      :aria-label="t('piles.openTrinket')"
      @click.stop="openTrinketDeckPile()"
    >
      <CardHoverPreview
        :image-url="trinketDeckCount > 0 ? trinketDeckBackUrl() : undefined"
        :image-alt="t('piles.trinketDeckBack')"
      >
        <CardSurface
          base-class="player-pile-card"
          size="pile"
          :image-url="trinketDeckCount > 0 ? trinketDeckBackUrl() : undefined"
          :image-alt="t('piles.trinketDeckBack')"
          class="trinket-deck-top-card"
          data-card-flight-source="trinket-deck"
          data-card-flight-target="trinket-deck"
        >
          <span v-if="trinketDeckCount === 0">{{ t('piles.trinketDeck') }}</span>
        </CardSurface>
      </CardHoverPreview>
      <PileCountBadge :count="trinketDeckCount" :label="t('piles.trinkets')" />
    </button>

    <PlayerZoneArea
      :player-id="player.id"
      :has-swap-zone="hasSwapZone"
      :has-develop-zone="hasDevelopZone"
      :is-discard="isDiscard"
      :is-auto-discarding="state.discardAutoResolving"
      :swap-zone-owners="swapZoneDisplay"
      :played-cards="playedZoneDisplay"
      :discard-cards="discardZoneDisplay"
      :develop-cards="developZoneDisplay"
      @click-swap-card="clickSwapZoneCard"
      @click-played-card="clickPlayedCard"
      @click-discard-card="clickDiscardCard"
      @click-develop-card="clickDevelopZoneCard"
    />
    <PlayerHandArea
      :player-id="player.id"
      :mage-type="player.mageType"
      :mage-form-side="player.mageFormSide"
      :has-specific-deck="hasSpecificDeck"
      :specific-deck-name="specificDeckName"
      :specific-deck-cards="specificDeckCards"
      :specific-deck-count="specificDeckCount"
      :specific-deck-top-image="specificDeckTopImage"
      :specific-deck-back-image="specificDeckBackImage"
      :specific-deck-top-is-visible="specificDeckTopIsVisible"
      :can-buy-firethorn="canBuyFirethorn"
      :specific-deck-action-attention="specificDeckActionAttention"
      :player-cards-in-play="playerCardsInPlayDisplay"
      :deck-count="displayedDeckCount"
      :deck-back-image-url="deckBackImageUrl"
      :deck-back-image-alt="deckBackImageAlt"
      :discard-count="displayedDiscardCount"
      :discard-top-card="discardTopCard"
      :discard-top-instance-id="discardTopInstanceId"
      :pending-board-discard-arrival="pendingBoardDiscardArrival"
      :recall-available="hasRecallAction"
      :recall-action-attention="recallActionAttention"
      :hand-cards="handCardDisplay"
      :conjured-card="conjuredCardDisplay"
      :can-act-main="canActMain"
      :dragging-spell="draggingSpell"
      :dragged-spell-index="draggedSpellIndex"
      :dragging-conjured-card="draggedConjuredCard"
      @click-specific-deck="onSpecificDeckBuyClick"
      @open-specific-deck="openSpecificDeckPile"
      @click-player-card="clickPlayerCardInPlay"
      @click-hand-card="clickHand"
      @click-conjured-card="clickConjuredCard"
      @start-hand-spell-drag="startSpellPointerDrag"
      @start-conjured-spell-drag="startConjuredCardDrag"
      @open-deck="openPile('deck')"
      @open-discard="openPile('discard')"
    />

    <PlayerControls
      :players="controlPlayers"
      :phase-label="phaseLabel"
      :aether="aether"
      :pulse-token-count="showPulseTokens ? player.pulseTokens ?? 0 : null"
      :current-player-selected="isCurrentSelected"
      :casting-phase="isCasting"
      :main-phase="isMain"
      :can-end-turn="canRequestEndTurn"
      :can-afford-charge="canAffordCharge"
      :show-free-spell-cast="state.debugFreeSpellCastEnabled && isMain && isCurrentSelected"
      :can-free-spell-cast="hasPreppedSpell && !state.game?.pendingDecision && !state.game?.pendingEffect"
      :show-ability="isMain && canActivateAbilityInMain"
      :can-activate-ability="ready && !(abilityNeedsPreppedSpell && !hasPreppedSpell)"
      :doom-token-track="doomTokenTrack"
      :knowledge-count="knowledgeCount"
      :end-turn-warning-visible="state.endTurnWarningVisible"
      :end-turn-action-summary="endTurnActionSummary"
      :end-turn-action-target-id="state.endTurnActionHint?.targetId ?? null"
      :prep-notice-tone="prepNotice?.tone ?? null"
      :prep-notice-title="prepNotice?.title ?? ''"
      :prep-notice-detail="prepNotice?.detail ?? ''"
      @select-player="selectPlayer"
      @gain-charge="gainCharge"
      @play-all-gems="playAllGems"
      @end-turn="handleEndTurn"
      @to-main-phase="toMainPhase"
      @debug-cast="debugCastAnyPreppedSpell"
      @activate-ability="activateAbility"
      @toggle-help="toggleHelp"
      @open-destroyed="openDestroyedCardsPile"
    />
  </div>
</template>
