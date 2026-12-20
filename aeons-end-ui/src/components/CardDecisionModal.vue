<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { MAGES } from '@engine/data'
import { getPlayerCardInstanceZone, isPlayerDeckCardRevealed } from '@engine/engine'
import type { CardChoice, CollectiveCardChoice, LifeTargetRef, PendingDecision, PendingDecisionAnswer, PlayerId, PlayerTargetRef, SpecificDeckPlacement, TurnOrderCardChoice } from '@engine/types'
import {
  cardImageUrl,
  pulseTokenImageUrl,
  specificDeckCardImageUrl,
} from '../card-images'
import { mageImageUrls } from '../mage-images'
import { useGame } from '../game/useGame'
import { createTurnOrderLabels, turnOrderActorLabel, turnOrderActorTokenUrl } from '../game/turn-order-labels'
import { useModalDrag } from '../game/useModalDrag'
import { formatMageNamesInText } from '../game/display-name'
import CardSelectionPanel, { type CardSelectionItem } from './CardSelectionPanel.vue'
import DecisionSharedActions from './DecisionSharedActions.vue'
import {
  activeDecisionDialog,
  decisionAvailableButtons,
  decisionButtonByAction,
  isDecisionInputTarget,
  isDecisionSpaceEvent,
  type DecisionSharedAction,
} from './decision-shared'
import CardDistributionPanel from './CardDistributionPanel.vue'
import LargeCardChoicePanel, { type LargeCardChoiceOption } from './LargeCardChoicePanel.vue'
import CenteredDecisionPrompt from './CenteredDecisionPrompt.vue'
import ModalBase from './ModalBase.vue'
import MageAbilityChoice from './MageAbilityChoice.vue'
import CardSurface from './CardSurface.vue'
import TwoButtonChoice from './TwoButtonChoice.vue'
import TokenAmountChoicePanel from './TokenAmountChoicePanel.vue'
import TurnOrderToken from './TurnOrderToken.vue'
import TurnOrderTokenRow, { type TurnOrderTokenItem } from './TurnOrderTokenRow.vue'
import PlayerDamageChoice, { type PlayerDamageChoiceItem } from './PlayerDamageChoice.vue'
import PlayerDiscardChoice, { type PlayerDiscardActionSummary, type PlayerDiscardChoiceItem } from './PlayerDiscardChoice.vue'
import PlayerLifeChoice, { type PlayerLifeChoiceItem } from './PlayerLifeChoice.vue'
import PreppedSpellChoicePanel from './PreppedSpellChoicePanel.vue'
import { displayCardName, displayLocalizedMageName, displayMageSpecificDeckName } from '../i18n/display'
import { useI18n } from '../i18n'
import { useEngineI18n } from '../i18n/engine'

const { t } = useI18n()
const { text: engineText, optionLabel: engineOptionLabel } = useEngineI18n()
const {
  state, resolveDecision, isImmediatePreppedSpellCast, confirmPendingPreppedSpells, skipPendingPreppedSpells,
  isBoardCardSelectionActive, confirmPendingBoardCards, skipPendingBoardCards,
  canCancelPowerDiscard, cancelPowerDiscard,
} = useGame()
const { modalEl, modalStyle, dragging, startDrag, resetModalPosition } = useModalDrag()
const selectedCardKeys = ref<string[]>([])
const selectedCardOrderKeys = ref<string[]>([])
const selectedTurnOrder = ref<number[]>([])
const selectedTokenAmount = ref(0)

const decision = computed(() => {
  const current = state.game?.pendingDecision ?? null
  if (!current || state.pendingPlayCardDecisionRelease?.decisionId === current.id) return null
  const pendingEffect = state.game?.pendingEffect
  if (pendingEffect?.awaiting?.kind === 'resolve_mage_form_supply_gain') {
    const displayPlayerId = pendingEffect.effectPlayerId ?? pendingEffect.sourcePlayerId
    if (state.cardMotionBatchActive ||
      (displayPlayerId && state.selectedPlayer !== displayPlayerId)) return null
  }
  return current
})
const immediatePreppedSpellCast = computed(isImmediatePreppedSpellCast)
const decisionFormPreview = computed(() => {
  const preview = decision.value?.cardPreview
  if (!preview) return null
  return {
    ...preview,
    imageUrl: specificDeckCardImageUrl(preview.mageType, preview.cardId, preview.formSide),
  }
})
const isInlineRepeatedHandSpellConfirmation = computed(() =>
  decision.value?.kind === 'select_collective_cards' && decision.value.repeat === true,
)
const isDirectBoardCardDecision = computed(() =>
  isBoardCardSelectionActive() && !isInlineRepeatedHandSpellConfirmation.value,
)
const revealedCardId = computed(() => {
  const current = decision.value
  if (current?.kind === 'confirm_revealed_card') return current.cardId
  if (current?.kind !== 'choose_one' || state.game?.pendingEffect?.awaiting?.kind !== 'reveal_top_cards') return null
  return state.game.pendingEffect.revealedTopCard?.cardId ?? null
})
const revealedCardOwnerId = computed(() => state.game?.pendingEffect?.revealedTopCard?.playerId ?? null)
type DirectBoardCardDecision = Extract<PendingDecision, { kind: 'select_cards' | 'select_collective_cards' }>
const boardCardDecision = computed<DirectBoardCardDecision | null>(() => {
  const current = decision.value
  if (!current || !isDirectBoardCardDecision.value) return null
  return current.kind === 'select_cards' || current.kind === 'select_collective_cards' ? current : null
})
const distributionPlayers = computed(() => decision.value?.kind === 'distribute_cards'
  ? decision.value.players.map(playerId => ({ playerId, mageName: playerName(playerId) }))
  : [])
const isDirectMarketDecision = computed(() =>
  decision.value?.kind === 'select_market_pile' || decision.value?.kind === 'select_setup_devour_pile' ||
  decision.value?.kind === 'select_setup_exiled_pile' ||
  decision.value?.kind === 'select_setup_supply_replacement',
)
const marketDecisionPreviewCardIds = computed(() => decision.value?.kind === 'select_setup_supply_replacement'
  ? decision.value.previewCardIds ?? [decision.value.replacementCardId]
  : [])
const highlightedMarketDecisionPreviewCardId = computed(() =>
  decision.value?.kind === 'select_setup_supply_replacement' ? decision.value.replacementCardId : undefined,
)
const marketDecisionMessage = computed(() => decision.value?.kind === 'select_setup_supply_replacement'
  ? t('decision.marketReplacement')
  : decision.value?.kind === 'select_setup_exiled_pile'
    ? t('decision.marketExiled')
  : t('decision.marketDefault'))
const isLargeSpecificDeckSelection = computed(() =>
  decision.value?.kind === 'select_cards'
    && decision.value.source === 'specific_deck'
    && ((state.game?.pendingEffect?.specificDeckReveal?.mode === 'put_one_into_play'
      && decision.value.layout !== 'instant-card-choice')
      || state.game?.pendingEffect?.awaiting?.kind === 'select_breach_upgrade_card'),
)
const isInstantCardChoice = computed(() =>
  decision.value?.kind === 'select_cards' && decision.value.layout === 'instant-card-choice',
)
const instantCardChoices = computed<LargeCardChoiceOption[]>(() => {
  const current = decision.value
  if (!isInstantCardChoice.value || current?.kind !== 'select_cards') return []
  return current.candidates.map(choice => ({
    id: choiceKey(choice),
    cardId: choice.cardId,
    cardName: displayCardName(choice.cardId),
    disabled: choice.disabled,
    disabledReason: choice.disabledReason ? engineText(choice.disabledReason, choice.disabledReasonKey) : undefined,
  }))
})
const isLargeCardSelection = computed(() =>
  decision.value?.kind === 'choose_one' && decision.value.layout === 'large-card-selection',
)
const isLargeCardChoice = computed(() =>
  decision.value?.kind === 'choose_one' && decision.value.layout === 'large-card-choice',
)
const isCenteredPromptWithCards = computed(() =>
  decision.value?.kind === 'choose_one' && decision.value.layout === 'centered-prompt-cards',
)
const isCenteredPromptTokenAmount = computed(() =>
  decision.value?.kind === 'choose_token_amount' && decision.value.layout === 'centered-prompt',
)
const isCenteredSubBoardChoice = computed(() =>
  decision.value?.kind === 'choose_one' && decision.value.layout === 'sub-board-region-choice' &&
  decision.value.options.some(option => !!option.regionId),
)
const isPlayerDamageAllocation = computed(() =>
  decision.value?.kind === 'allocate_divided_damage' && decision.value.targets.length > 0 &&
  decision.value.targets.every(target => target.kind === 'player'),
)
const playerDamageAllocation = computed(() => state.game?.pendingEffect?.dividedDamageAllocation ?? null)
const playerDamageAllocationChoices = computed<PlayerDamageChoiceItem[]>(() => {
  const current = decision.value
  if (current?.kind !== 'allocate_divided_damage' || !isPlayerDamageAllocation.value) return []
  const allocation = playerDamageAllocation.value
  return current.targets.flatMap(target => {
    if (target.kind !== 'player') return []
    const player = state.game?.players.find(candidate => candidate.id === target.playerId)
    return [{
      target: { kind: 'player' as const, playerId: target.playerId },
      mageName: playerName(target.playerId),
      hp: player?.hp ?? null,
      tokenUrl: turnOrderTokenUrl(target.playerId),
      damage: allocation?.amounts[target.id] ?? 0,
    }]
  })
})
const isDividedDamageDecision = computed(() =>
  decision.value?.kind === 'allocate_divided_damage' && !isPlayerDamageAllocation.value,
)
const dividedDamagePromptMessage = computed(() => {
  const current = decision.value
  if (current?.kind !== 'allocate_divided_damage') return ''
  const allocation = state.game?.pendingEffect?.dividedDamageAllocation
  if (!allocation) return decisionPrompt(current)
  const assigned = allocation.total - allocation.remaining
  return t('decision.dividedDamage', { assigned, total: allocation.total })
})
const centeredSourceTitle = computed(() => {
  const sourceCardId = state.game?.pendingEffect?.sourceCardId ?? decision.value?.context?.sourceCardId
  return sourceCardId ? displayCardName(sourceCardId) : decision.value ? decisionPrompt(decision.value) : ''
})
const centeredPromptCardId = computed(() => {
  if (!isCenteredPromptWithCards.value) return undefined
  const pending = state.game?.pendingEffect
  return pending?.sourceCardId ?? pending?.resolvingCorruption?.cardId
})
const centeredPromptTitle = computed(() => centeredPromptCardId.value
  ? displayCardName(centeredPromptCardId.value)
  : decision.value?.kind === 'choose_one' ? decisionPrompt(decision.value) : '')
const isTwoButtonChoice = computed(() =>
  decision.value?.kind === 'choose_one' && decision.value.layout === 'two-button-choice',
)
const largeCardChoices = computed<LargeCardChoiceOption[]>(() => {
  if (!isLargeCardChoice.value || decision.value?.kind !== 'choose_one') return []
  return decision.value.options.flatMap(option => option.cardId ? [{
    id: option.id,
    cardId: option.cardId,
    cardName: displayCardName(option.cardId),
    ...gainedTrinketChoiceMotion(option.id),
    disabled: option.disabled,
    disabledReason: option.disabled ? t('decision.optionUnavailable') : undefined,
  }] : [])
})

const genericChooseOneItems = computed<DecisionSharedAction[]>(() => {
  const current = decision.value
  if (current?.kind !== 'choose_one') return []
  return current.options.map(option => ({
    key: option.id,
    label: engineOptionLabel(option),
    primary: true,
    disabled: option.disabled,
  }))
})
const chooseOptionalItems = computed<DecisionSharedAction[]>(() => {
  const current = decision.value
  if (current?.kind !== 'choose_optional') return []
  return [
    {
      key: 'accept',
      label: engineOptionLabel(current.accept),
      dataAction: current.accept.id,
      primary: true,
      disabled: current.accept.disabled,
    },
    {
      key: 'skip',
      label: engineOptionLabel(current.skip),
      dataAction: current.skip.id,
    },
  ]
})
const oracleDamageItems = computed<DecisionSharedAction[]>(() => [
  { key: 'yes', label: t('common.yes'), dataAction: 'yes', primary: true },
  { key: 'no', label: t('common.no'), dataAction: 'no' },
])
const turnOrderPositionItems = computed<DecisionSharedAction[]>(() => [
  { key: 'top', label: t('decision.placeTop'), primary: true },
  { key: 'bottom', label: t('decision.placeBottom') },
])

function chooseGenericOption(item: DecisionSharedAction) {
  if (decision.value?.kind !== 'choose_one') return
  const option = decision.value.options.find(candidate => candidate.id === item.key && !candidate.disabled)
  if (option) answer({ kind: 'choose_one', optionId: option.id })
}

function chooseOptionalItem(item: DecisionSharedAction) {
  if (decision.value?.kind !== 'choose_optional') return
  if (item.key === 'accept' && !decision.value.accept.disabled) {
    answer({ kind: 'choose_optional', accepted: true })
  } else if (item.key === 'skip') {
    answer({ kind: 'choose_optional', accepted: false })
  }
}

function chooseOracleDamage(item: DecisionSharedAction) {
  if (decision.value?.kind !== 'confirm_oracle_nemesis_damage_target') return
  answer({ kind: 'confirm_oracle_nemesis_damage_target', accepted: item.key === 'yes' })
}

function chooseTurnOrderPosition(item: DecisionSharedAction) {
  if (decision.value?.kind !== 'choose_turn_order_position') return
  answer({ kind: 'choose_turn_order_position', position: item.key === 'bottom' ? 'bottom' : 'top' })
}

function gainedTrinketChoiceMotion(optionId: string): Partial<Pick<LargeCardChoiceOption,
  'motionZone' | 'motionOwnerId' | 'motionInstanceId'>> {
  const game = state.game
  const pendingEffect = game?.pendingEffect
  const awaiting = pendingEffect?.awaiting
  if (!game || awaiting?.kind !== 'choose_one') return {}

  const option = awaiting.options.find(candidate => candidate.id === optionId)
  const move = option?.effects.find(effect => effect.kind === 'move_gained_trinket_to_hand')
  if (!move || move.kind !== 'move_gained_trinket_to_hand') return {}

  const playerId = pendingEffect?.effectPlayerId ?? pendingEffect?.sourcePlayerId
  if (!playerId) return {}

  const sourceZone = getPlayerCardInstanceZone(game, playerId, move.source)
  const sourceIndex = sourceZone.cards.indexOf(move.cardId)
  const instanceId = sourceIndex >= 0 ? sourceZone.instanceIds[sourceIndex] : undefined
  if (!instanceId) return {}

  return {
    motionZone: move.source,
    motionOwnerId: playerId,
    motionInstanceId: instanceId,
  }
}
const isMageAbilityChoice = computed(() =>
  decision.value?.kind === 'choose_one' && decision.value.layout === 'mage-ability',
)
const abilitySourceMage = computed(() =>
  state.game?.players.find(player => player.id === state.game?.pendingEffect?.sourcePlayerId) ?? null,
)
const abilitySourceMageMat = computed(() =>
  abilitySourceMage.value ? mageImageUrls(abilitySourceMage.value.mageType)?.front : undefined,
)
const showsPlayerLife = computed(() => {
  const current = decision.value
  const awaiting = state.game?.pendingEffect?.awaiting
  return (current?.kind === 'select_player_target' && awaiting?.kind === 'deal_player_damage')
    || (current?.kind === 'select_life_target' && awaiting?.kind === 'gain_life')
})
const isPlayerDamageChoice = computed(() =>
  decision.value?.kind === 'select_player_target'
    && state.game?.pendingEffect?.awaiting?.kind === 'deal_player_damage',
)
const playerDamageChoices = computed<PlayerDamageChoiceItem[]>(() => {
  const current = decision.value
  if (current?.kind !== 'select_player_target' || !isPlayerDamageChoice.value) return []
  return current.targets.map(target => {
    const player = state.game?.players.find(candidate => candidate.id === target.playerId)
    return {
      target,
      mageName: playerName(target.playerId),
      hp: player?.hp ?? null,
      tokenUrl: turnOrderTokenUrl(target.playerId),
      damage: playerDamageAmount(target.playerId),
    }
  })
})
const isPlayerLifeChoice = computed(() => {
  const current = decision.value
  return current?.kind === 'select_life_target'
    && state.game?.pendingEffect?.awaiting?.kind === 'gain_life'
    && current.targets.length > 1
    && current.targets.every(target => target.kind === 'player')
})
const playerLifeChoices = computed<PlayerLifeChoiceItem[]>(() => {
  const current = decision.value
  const effect = state.game?.pendingEffect?.awaiting
  if (current?.kind !== 'select_life_target' || effect?.kind !== 'gain_life' || !isPlayerLifeChoice.value) return []
  return current.targets.flatMap(target => {
    if (target.kind !== 'player') return []
    const player = state.game?.players.find(candidate => candidate.id === target.playerId)
    return [{
      target,
      mageName: playerName(target.playerId),
      hp: player?.hp ?? null,
      tokenUrl: turnOrderTokenUrl(target.playerId),
      amount: effect.amount,
    }]
  })
})
const isPlayerDiscardChoice = computed(() =>
  decision.value?.kind === 'select_player_target'
    && decision.value.playerDiscardAction !== undefined,
)
const playerDiscardAction = computed<PlayerDiscardActionSummary | null>(() => {
  const current = decision.value
  return current?.kind === 'select_player_target' ? current.playerDiscardAction ?? null : null
})
const playerDiscardChoices = computed<PlayerDiscardChoiceItem[]>(() => {
  const current = decision.value
  if (current?.kind !== 'select_player_target' || !isPlayerDiscardChoice.value) return []
  return current.targets.map(target => {
    const player = state.game?.players.find(candidate => candidate.id === target.playerId)
    return {
      target,
      mageName: playerName(target.playerId),
      handCount: player?.hand.length ?? 0,
      tokenUrl: turnOrderTokenUrl(target.playerId),
    }
  })
})

watch(() => decision.value?.id, () => {
  selectedCardKeys.value = []
  selectedCardOrderKeys.value = decision.value?.kind === 'select_cards' && decision.value.reorderable
    ? decision.value.candidates.map(selectionChoiceKey)
    : []
  selectedTurnOrder.value = decision.value?.kind === 'reorder_turn_order'
    ? decision.value.cards.map(card => card.index)
    : []
  selectedTokenAmount.value = decision.value?.kind === 'choose_token_amount'
    ? decision.value.minAmount
    : 0
  // Each decision is a new modal context. Do not carry a position dragged
  // for a previous decision into the next one.
  resetModalPosition()
}, { immediate: true })

const turnOrderLabels = computed(() => createTurnOrderLabels(state.game?.players ?? []))

const specificDeckName = computed(() => {
  const current = decision.value
  const ownerId = current?.kind === 'select_cards' && current.source === 'specific_deck'
    ? current.ownerId ?? state.game?.pendingEffect?.specificDeckReveal?.playerId
    : state.game?.pendingEffect?.specificDeckReveal?.playerId
  const mageType = state.game?.players.find(player => player.id === ownerId)?.mageType ?? ''
  return displayMageSpecificDeckName(mageType, MAGES[mageType]?.specificDeckName ?? 'Specific Deck')
})

function turnOrderCardLabel(cardId: string): string {
  return turnOrderActorLabel(cardId, turnOrderLabels.value)
}

function turnOrderTokenUrl(cardId: string): string | undefined {
  return turnOrderActorTokenUrl(cardId, state.game?.players ?? [])
}

function turnOrderTokenItem(card: TurnOrderCardChoice): TurnOrderTokenItem {
  return {
    key: String(card.index),
    label: turnOrderCardLabel(card.cardId),
    tokenUrl: turnOrderTokenUrl(card.cardId),
  }
}

const reorderTurnOrderItems = computed<TurnOrderTokenItem[]>(() => {
  const current = decision.value
  if (!current || current.kind !== 'reorder_turn_order') return []
  return selectedTurnOrder.value
    .map(index => current.cards.find(card => card.index === index))
    .filter((card): card is TurnOrderCardChoice => !!card)
    .map(turnOrderTokenItem)
})

const selectTurnOrderItems = computed<TurnOrderTokenItem[]>(() => {
  const current = decision.value
  if (!current || current.kind !== 'select_turn_order_card') return []
  return current.cards.map(turnOrderTokenItem)
})

function reorderTurnOrder(keys: string[]) {
  if (decision.value?.kind !== 'reorder_turn_order') return
  selectedTurnOrder.value = keys.map(Number).filter(index => Number.isInteger(index))
}

function chooseTurnOrderCard(item: TurnOrderTokenItem) {
  const current = decision.value
  if (!current || current.kind !== 'select_turn_order_card') return
  const card = current.cards.find(candidate => String(candidate.index) === item.key)
  if (card) answer({ kind: 'select_turn_order_card', choice: card })
}

function confirmTurnOrder() {
  if (!decision.value || decision.value.kind !== 'reorder_turn_order') return
  if (selectedTurnOrder.value.length !== decision.value.cards.length) return
  answer({ kind: 'reorder_turn_order', order: [...selectedTurnOrder.value] })
}

function placeSpecificDeckCard(cardId: string, slot: number, placement: SpecificDeckPlacement) {
  if (decision.value?.kind !== 'place_specific_deck_card') return
  answer({ kind: 'place_specific_deck_card', cardId, slot, placement })
}

function resetTurnOrder() {
  if (decision.value?.kind !== 'reorder_turn_order') return
  selectedTurnOrder.value = decision.value.cards.map(card => card.index)
}

function choiceKey(choice: CardChoice): string {
  return `${choice.zone}:${choice.index}:${choice.cardId}`
}

function reorderChoiceIsFaceDown(choice: CardChoice): boolean {
  const current = decision.value
  if (!current || current.kind !== 'select_cards' || !current.reorderable || choice.zone !== 'deck') return false
  const game = state.game
  const ownerId = game?.pendingEffect?.effectPlayerId ?? game?.pendingEffect?.sourcePlayerId ?? state.selectedPlayer
  if (!game || !ownerId) return true
  return !isPlayerDeckCardRevealed(game, ownerId, choice.index)
}

function selectionChoiceKey(choice: CardChoice): string {
  return reorderChoiceIsFaceDown(choice)
    ? `face_down:${choice.zone}:${choice.index}`
    : choiceKey(choice)
}

function collectiveChoiceKey(choice: CollectiveCardChoice): string {
  return `${choice.playerId}:${choiceKey(choice.choice)}`
}

function collectiveZoneLabel(zone: CardChoice['zone']): string {
  if (zone === 'hand') return t('decision.zone.hand')
  if (zone === 'discard') return t('decision.zone.discard')
  if (zone === 'deck') return t('decision.zone.deck')
  if (zone === 'swap_zone') return t('decision.zone.swap')
  if (zone === 'played_this_turn') return t('decision.zone.played')
  if (zone === 'player_cards_in_play') return t('decision.zone.inPlay')
  return zone.replace(/_/g, ' ').toUpperCase()
}

function cardMotionZone(zone: CardChoice['zone']): string | undefined {
  if (zone === 'played_this_turn') return 'played'
  if (zone === 'swap_zone') return 'swap'
  return zone
}

function cardMotionInstanceId(playerId: string, choice: CardChoice): string | undefined {
  const game = state.game
  if (!game) return undefined
  const zone = getPlayerCardInstanceZone(game, playerId as PlayerId, choice.zone)
  return zone.cards[choice.index] === choice.cardId ? zone.instanceIds[choice.index] : undefined
}

const selectionItems = computed<CardSelectionItem[]>(() => {
  if (decision.value?.kind === 'select_cards') {
    const current = decision.value
    const items = current.candidates.map(choice => {
      const faceDown = reorderChoiceIsFaceDown(choice)
      const motionOwnerId = state.game?.pendingEffect?.effectPlayerId
        ?? state.game?.pendingEffect?.sourcePlayerId
        ?? state.selectedPlayer
      return {
        key: selectionChoiceKey(choice),
        cardId: faceDown ? 'card_back' : choice.cardId,
        cardName: faceDown
          ? t('pile.cardBack', { title: t('pile.deck') })
          : displayCardName(choice.cardId),
        faceDown,
        motionZone: faceDown ? undefined : cardMotionZone(choice.zone),
        motionOwnerId: faceDown ? undefined : motionOwnerId,
        motionInstanceId: faceDown ? undefined : cardMotionInstanceId(motionOwnerId, choice),
        groupKey: choice.zone,
        groupLabel: choice.zone === 'specific_deck' ? specificDeckName.value : collectiveZoneLabel(choice.zone),
        disabled: choice.disabled,
        disabledReason: choice.disabledReason
          ? engineText(choice.disabledReason, choice.disabledReasonKey)
          : choice.disabled ? t('decision.knowledgeRequired') : undefined,
        highlight: choice.highlight ?? (selectedCardKeys.value.includes(selectionChoiceKey(choice)) ? undefined : current.targetHighlight),
      }
    })
    if (current.reorderable) {
      const order = new Map(selectedCardOrderKeys.value.map((key, index) => [key, index]))
      items.sort((a, b) => (order.get(a.key) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(b.key) ?? Number.MAX_SAFE_INTEGER))
    }
    return items
  }
  if (decision.value?.kind === 'select_collective_cards') {
    return decision.value.candidates.map(choice => ({
      key: collectiveChoiceKey(choice),
      cardId: choice.choice.cardId,
      cardName: displayCardName(choice.choice.cardId),
      motionZone: cardMotionZone(choice.choice.zone),
      motionOwnerId: choice.playerId,
      motionInstanceId: cardMotionInstanceId(choice.playerId, choice.choice),
      groupKey: choice.playerId,
      groupLabel: t('decision.collectiveGroup', {
        name: playerName(choice.playerId),
        zone: collectiveZoneLabel(choice.choice.zone),
      }),
    }))
  }
  if (isLargeCardSelection.value && decision.value?.kind === 'choose_one') {
    return decision.value.options.flatMap(option => option.cardId ? [{
      key: largeCardOptionKey(option.id),
      cardId: option.cardId,
      cardName: displayCardName(option.cardId),
      groupKey: 'options',
      groupLabel: '',
      disabled: option.disabled,
      disabledReason: option.disabled ? t('decision.optionUnavailable') : undefined,
    }] : [])
  }
  return []
})

const decisionColumns = computed(() => {
  const groupCounts = new Map<string, number>()
  for (const item of selectionItems.value) groupCounts.set(item.groupKey, (groupCounts.get(item.groupKey) ?? 0) + 1)
  return Math.max(1, Math.min(5, Math.max(0, ...[...groupCounts.values()].map(count => Math.min(5, count)))))
})
const cardSelectionMinimum = computed(() => {
  if (isLargeCardSelection.value) return 1
  return decision.value && 'min' in decision.value ? decision.value.min : 0
})
const cardSelectionMaximum = computed(() => {
  if (isLargeCardSelection.value) return 1
  return decision.value && 'max' in decision.value ? decision.value.max : 0
})
function decisionPrompt(decision: Pick<PendingDecision, 'prompt' | 'promptKey' | 'promptParams'> | null | undefined): string {
  if (!decision) return ''
  const prompt = engineText(decision.prompt, decision.promptKey, decision.promptParams)
  return formatMageNamesInText(prompt, state.game?.players.map(player => player.mageType) ?? [])
}

function largeCardOptionKey(optionId: string): string {
  return `large-option:${optionId}`
}

function chooseLargeCard(optionId: string) {
  if (!isLargeCardChoice.value || decision.value?.kind !== 'choose_one') return
  const option = decision.value.options.find(candidate => candidate.id === optionId && !candidate.disabled)
  if (option) answer({ kind: 'choose_one', optionId: option.id })
}

function chooseInstantCardChoice(choiceId: string) {
  const current = decision.value
  if (!isInstantCardChoice.value || current?.kind !== 'select_cards') return
  const choice = current.candidates.find(candidate => choiceKey(candidate) === choiceId && !candidate.disabled)
  if (choice) answer({ kind: 'select_cards', choices: [choice] })
}

function reorderSelectionCards(keys: string[]) {
  const current = decision.value
  if (current?.kind !== 'select_cards' || !current.reorderable) return
  const validKeys = new Set(current.candidates.map(selectionChoiceKey))
  const next = keys.filter((key, index) => validKeys.has(key) && keys.indexOf(key) === index)
  for (const choice of current.candidates) {
    const key = selectionChoiceKey(choice)
    if (!next.includes(key)) next.push(key)
  }
  selectedCardOrderKeys.value = next
}

function orderedSelectionChoices(): CardChoice[] {
  const current = decision.value
  if (current?.kind !== 'select_cards' || !current.reorderable) return []
  const byKey = new Map(current.candidates.map(choice => [selectionChoiceKey(choice), choice]))
  return selectedCardOrderKeys.value.flatMap(key => {
    const choice = byKey.get(key)
    return choice ? [choice] : []
  })
}

const selectedDiscardChoiceOrderMatters = computed(() => {
  const kind = state.game?.pendingEffect?.awaiting?.kind
  return kind === 'discard_cards' ||
    kind === 'draw_and_discard_cards' ||
    kind === 'discard_noncorruption_cards' ||
    kind === 'discard_noncorruptions_and_gain_corruptions' ||
    kind === 'discard_prepped_spells' ||
    kind === 'discard_cards_collectively' ||
    kind === 'deal_gravehold_damage_with_gem_discard' ||
    kind === 'devouring_wave_discard_and_gain' ||
    kind === 'reveal_top_cards_for_discard'
})

function selectedChoicesInClickOrder<T>(
  candidates: readonly T[], selectedKeys: readonly string[], keyFor: (candidate: T) => string,
): T[] {
  if (!selectedDiscardChoiceOrderMatters.value) {
    const selected = new Set(selectedKeys)
    return candidates.filter(candidate => selected.has(keyFor(candidate)))
  }
  const byKey = new Map(candidates.map(candidate => [keyFor(candidate), candidate]))
  return selectedKeys.flatMap(key => {
    const candidate = byKey.get(key)
    return candidate ? [candidate] : []
  })
}

function confirmSelectedCards() {
  if (isLargeCardSelection.value && decision.value?.kind === 'choose_one') {
    if (selectedCardKeys.value.length !== 1) return
    const option = decision.value.options.find(candidate =>
      largeCardOptionKey(candidate.id) === selectedCardKeys.value[0] && !candidate.disabled && candidate.cardId)
    if (option) answer({ kind: 'choose_one', optionId: option.id })
    return
  }
  if (decision.value?.kind === 'select_cards') {
    const choices = selectedChoicesInClickOrder(
      decision.value.candidates, selectedCardKeys.value, selectionChoiceKey,
    )
    if (choices.length < decision.value.min || choices.length > decision.value.max) return
    resolveDecision({
      kind: 'select_cards', choices,
      ...(decision.value.reorderable ? { order: orderedSelectionChoices() } : {}),
    })
    return
  }
  if (decision.value?.kind === 'select_collective_cards') {
    const choices = selectedChoicesInClickOrder(
      decision.value.candidates, selectedCardKeys.value, collectiveChoiceKey,
    )
    if (choices.length < decision.value.min || choices.length > decision.value.max) return
    resolveDecision({ kind: 'select_collective_cards', choices })
  }
}

function skipSelectedCards() {
  if (decision.value?.kind === 'select_cards' && decision.value.min === 0) {
    resolveDecision({
      kind: 'select_cards', choices: [],
      ...(decision.value.reorderable ? { order: orderedSelectionChoices() } : {}),
    })
  } else if (decision.value?.kind === 'select_collective_cards' && decision.value.min === 0) {
    resolveDecision({ kind: 'select_collective_cards', choices: [] })
  }
}

function playerName(playerId: string): string {
  const player = state.game?.players.find(candidate => candidate.id === playerId)
  return displayLocalizedMageName(player?.mageType ?? playerId.replace(/^wave\d+_/i, ''))
}

function playerDamageAmount(playerId: string): number | null {
  const current = decision.value
  if (current?.kind !== 'select_player_target') return null
  const savedAmount = current.damageAmounts?.[playerId]
  if (typeof savedAmount === 'number' && Number.isFinite(savedAmount)) return savedAmount
  const awaiting = state.game?.pendingEffect?.awaiting
  // Older saves can contain a pending damage decision without the newer
  // per-player amounts. Literal effects can still be previewed exactly.
  return awaiting?.kind === 'deal_player_damage' && typeof awaiting.amount === 'number'
    ? awaiting.amount
    : null
}

function playerTargetLabel(playerId: string): string {
  if (decision.value?.kind === 'select_player_target'
    && state.game?.pendingEffect?.awaiting?.kind === 'deal_player_damage') {
    return t('decision.attack', { name: playerName(playerId) })
  }
  return playerName(playerId)
}

function lifeTargetName(target: { kind: string; playerId?: string }): string {
  if (target.kind === 'player') return playerName(target.playerId ?? '')
  return target.kind === 'gravehold' ? t('decision.gravehold') : t('decision.nemesis')
}

function playerLifeLabel(playerId: string): string {
  const player = state.game?.players.find(candidate => candidate.id === playerId)
  return player ? t('decision.hp', { hp: player.hp, maxHp: player.maxHp }) : ''
}

function answer(kind: PendingDecisionAnswer) {
  resolveDecision(kind)
}

function confirmCardDistribution(assignments: Array<{ instanceId: string; playerId: PlayerId }>) {
  answer({ kind: 'distribute_cards', assignments })
}

function choosePlayerDamageTarget(target: PlayerTargetRef) {
  answer({ kind: 'select_player_target', target })
}

function changeAllocatedPlayerDamage(target: PlayerTargetRef, action: 'add' | 'remove') {
  answer({ kind: 'allocate_divided_damage', action, targetId: `player:${target.playerId}` })
}

function confirmPlayerDamageAllocation() {
  answer({ kind: 'allocate_divided_damage', action: 'confirm' })
}

function choosePlayerLifeTarget(target: LifeTargetRef) {
  answer({ kind: 'select_life_target', target })
}

function choosePlayerDiscardTarget(target: PlayerTargetRef) {
  answer({ kind: 'select_player_target', target })
}

function skipPreppedSpell() {
  if (decision.value?.kind !== 'select_prepped_spell' || !decision.value.allowSkip) return
  answer({ kind: 'select_prepped_spell', choice: null })
}

function confirmNemesisDraw() {
  if (!decision.value || decision.value.kind !== 'confirm_nemesis_draw') return
  if (decision.value.source !== 'specific_deck' && state.nemesisDrawRevealAnimating) return
  answer({ kind: 'confirm_nemesis_draw', accepted: true })
}

function onDecisionKeydown(event: KeyboardEvent) {
  if (!isDecisionSpaceEvent(event)) return
  const currentDecision = decision.value
  if (!currentDecision || currentDecision.kind === 'confirm_nemesis_draw' || currentDecision.kind === 'confirm_nemesis_effect') return
  if (state.handoff || state.helpOpen || state.viewPile || state.exitPrompt || state.debugOpen) return
  if (isDecisionInputTarget(event)) return

  const dialog = activeDecisionDialog(modalEl.value)
  const availableButtons = decisionAvailableButtons(dialog)
  if (availableButtons.length === 1) {
    event.preventDefault()
    if (event.repeat) return
    availableButtons[0]!.click()
    return
  }

  const clickAction = (action: string): void => {
    const button = decisionButtonByAction(dialog, action)
    if (!button) return
    event.preventDefault()
    if (event.repeat || button.disabled) return
    button.click()
  }

  if (currentDecision.kind === 'confirm_oracle_nemesis_damage_target') {
    clickAction('yes')
    return
  }
  if (currentDecision.kind === 'choose_optional') {
    if (currentDecision.accept.id === 'accept') clickAction(currentDecision.accept.id)
    return
  }
  if (boardCardDecision.value) {
    clickAction('confirm')
    return
  }
  if (currentDecision.kind === 'select_prepped_spells') {
    if (!immediatePreppedSpellCast.value) {
      event.preventDefault()
      if (!event.repeat) confirmPendingPreppedSpells()
    }
    return
  }
  if (isInlineRepeatedHandSpellConfirmation.value) return
  if (currentDecision.kind === 'select_cards' || currentDecision.kind === 'select_collective_cards'
    || isLargeCardSelection.value) {
    event.preventDefault()
    if (!event.repeat) confirmSelectedCards()
    return
  }
  if (currentDecision.kind === 'reorder_turn_order') {
    if (selectedTurnOrder.value.length !== currentDecision.cards.length) return
    event.preventDefault()
    if (!event.repeat) confirmTurnOrder()
    return
  }
  if (currentDecision.kind === 'choose_token_amount') {
    event.preventDefault()
    if (event.repeat) return
    const amount = selectedTokenAmount.value
    if (Number.isInteger(amount) && amount >= currentDecision.minAmount && amount <= currentDecision.maxAmount) {
      answer({ kind: 'choose_token_amount', amount })
    }
    return
  }
  if (currentDecision.kind === 'distribute_cards') {
    const confirmButton = dialog?.querySelector<HTMLButtonElement>('.card-distribution-footer button.primary')
    event.preventDefault()
    if (event.repeat || !confirmButton || confirmButton.disabled) return
    confirmButton.click()
    return
  }
  if (currentDecision.kind === 'allocate_divided_damage') {
    if (!isPlayerDamageAllocation.value) return
    event.preventDefault()
    if (event.repeat || (playerDamageAllocation.value?.remaining ?? 1) > 0) return
    confirmPlayerDamageAllocation()
  }
}

onMounted(() => document.addEventListener('keydown', onDecisionKeydown, true))
onBeforeUnmount(() => document.removeEventListener('keydown', onDecisionKeydown, true))
</script>

<template>
  <ModalBase
    v-if="decision?.kind === 'confirm_nemesis_draw' && decision.source === 'specific_deck'"
    overlay-class="decision-overlay nemesis-reveal-overlay"
    :blocking="true"
    v-model:panel-ref="modalEl"
    panel-class="nemesis-reveal-modal draggable-modal"
    :panel-style="modalStyle"
    :dragging="dragging"
    @panel-pointerdown="startDrag"
  >
      <h2>{{ decision.source === 'specific_deck' ? t('decision.nemesisSpecificDraw') : t('decision.nemesisDraw') }}</h2>
      <p class="decision-hint">
        {{ decision.source === 'specific_deck'
          ? t('decision.nemesisSpecificHint')
          : t('decision.nemesisDrawHint') }}
      </p>
      <div class="nemesis-reveal-card">
        <img v-if="cardImageUrl(decision.cardId)" :src="cardImageUrl(decision.cardId)" :alt="displayCardName(decision.cardId)" draggable="false" />
        <span v-else>{{ displayCardName(decision.cardId) }}</span>
      </div>
      <div class="overlay-actions">
        <button class="btn primary confirm-button" @click="confirmNemesisDraw">
          {{ t('common.confirm') }}
        </button>
      </div>
  </ModalBase>

  <div
    v-else-if="decision?.kind === 'confirm_nemesis_draw'"
    class="decision-overlay nemesis-reveal-overlay nemesis-draw-reveal-screen"
    :class="{ 'is-queued': state.nemesisDrawRevealQueued }"
    role="dialog"
    aria-modal="true"
    :aria-label="t('decision.revealedAria', { name: displayCardName(decision.cardId) })"
    @click="confirmNemesisDraw"
  >
    <div class="nemesis-reveal-card">
      <img v-if="cardImageUrl(decision.cardId)" :src="cardImageUrl(decision.cardId)" :alt="displayCardName(decision.cardId)" draggable="false" />
      <span v-else>{{ displayCardName(decision.cardId) }}</span>
    </div>
  </div>

  <CenteredDecisionPrompt
    v-if="isDirectMarketDecision"
    :title="decisionPrompt(decision)"
    :message="marketDecisionMessage"
    :preview-card-ids="marketDecisionPreviewCardIds"
    :highlighted-preview-card-id="highlightedMarketDecisionPreviewCardId"
  />

  <CenteredDecisionPrompt
    v-else-if="isCenteredPromptWithCards && decision?.kind === 'choose_one'"
    :title="centeredPromptTitle"
    :message="decisionPrompt(decision)"
    :preview-card-ids="centeredPromptCardId ? [centeredPromptCardId] : []"
  >
    <template #actions>
      <button
        v-for="option in decision.options"
        :key="option.id"
        class="btn primary decision-option"
        :class="{ unavailable: option.disabled }"
        :disabled="option.disabled"
        @click="answer({ kind: 'choose_one', optionId: option.id })"
      >
        {{ engineOptionLabel(option) }}
      </button>
    </template>
  </CenteredDecisionPrompt>

  <CenteredDecisionPrompt
    v-else-if="isCenteredSubBoardChoice"
    :title="centeredSourceTitle"
    :message="decision?.kind === 'choose_one' ? decisionPrompt(decision) : ''"
    :allow-board-interaction="true"
  />

  <CenteredDecisionPrompt
    v-else-if="isCenteredPromptTokenAmount && decision?.kind === 'choose_token_amount'"
    :title="centeredSourceTitle"
    :message="decisionPrompt(decision)"
  >
    <TokenAmountChoicePanel
      :token-name="t('decision.pulse')"
      :token-image-url="pulseTokenImageUrl()"
      :min-amount="decision.minAmount"
      :max-amount="decision.maxAmount"
      :summary="decision.summary"
      v-model="selectedTokenAmount"
      @confirm="answer({ kind: 'choose_token_amount', amount: selectedTokenAmount })"
    />
  </CenteredDecisionPrompt>

  <CenteredDecisionPrompt
    v-else-if="isDividedDamageDecision"
    :title="centeredSourceTitle"
    :message="dividedDamagePromptMessage"
    :allow-board-interaction="true"
  />

  <ModalBase
    v-if="isPlayerDamageAllocation && decision?.kind === 'allocate_divided_damage'"
    overlay-class="decision-overlay"
    :blocking="true"
    v-model:panel-ref="modalEl"
    panel-class="decision-modal player-damage-allocation-modal draggable-modal"
    :panel-style="modalStyle"
    :dragging="dragging"
    @panel-pointerdown="startDrag"
  >
    <h2>{{ centeredSourceTitle }}</h2>
    <p class="decision-hint">{{ t('decision.playerDamageAllocation', { total: decision.total }) }}</p>
    <PlayerDamageChoice
      :choices="playerDamageAllocationChoices"
      :allocation="playerDamageAllocation ?? undefined"
      @allocate="changeAllocatedPlayerDamage($event, 'add')"
      @remove="changeAllocatedPlayerDamage($event, 'remove')"
      @confirm="confirmPlayerDamageAllocation"
    />
  </ModalBase>

  <ModalBase
    v-if="decision?.kind === 'select_prepped_spells'"
    overlay-class="decision-overlay non-blocking-decision-overlay"
    :blocking="true"
    v-model:panel-ref="modalEl"
    panel-class="decision-modal non-blocking-prepped-modal draggable-modal"
    :panel-style="modalStyle"
    :dragging="dragging"
    @panel-pointerdown="startDrag"
  >
      <h2>{{ decisionPrompt(decision) }}</h2>
      <button v-if="canCancelPowerDiscard" type="button" class="btn" data-decision-action="cancel" @click="cancelPowerDiscard">{{ t('common.cancel') }}</button>
      <p v-if="immediatePreppedSpellCast" class="decision-hint">{{ t('decision.preppedImmediate') }}</p>
      <p v-else class="decision-hint">{{ t('decision.preppedMultiple') }}</p>
      <PreppedSpellChoicePanel
        :selected-count="state.pendingPreppedSpells.length"
        :min="decision.min"
        :max="decision.max"
        :allow-skip="decision.min === 0"
        :confirm-selection="!immediatePreppedSpellCast"
        @skip="skipPendingPreppedSpells"
        @confirm="confirmPendingPreppedSpells"
      />
  </ModalBase>

  <ModalBase
    v-if="decision?.kind === 'select_prepped_spell' && decision.allowSkip"
    overlay-class="decision-overlay non-blocking-decision-overlay"
    :blocking="true"
    v-model:panel-ref="modalEl"
    panel-class="decision-modal non-blocking-prepped-modal draggable-modal"
    :panel-style="modalStyle"
    :dragging="dragging"
    @panel-pointerdown="startDrag"
  >
      <h2>{{ decisionPrompt(decision) }}</h2>
      <p class="decision-hint">{{ t('decision.preppedSingle') }}</p>
      <div class="decision-footer">
        <button class="btn" data-decision-action="skip" @click="skipPreppedSpell">{{ t('common.skip') }}</button>
      </div>
  </ModalBase>

  <ModalBase
    v-if="decision?.kind === 'select_conjure_breach'"
    overlay-class="decision-overlay non-blocking-decision-overlay"
    :blocking="true"
    v-model:panel-ref="modalEl"
    panel-class="decision-modal non-blocking-prepped-modal draggable-modal"
    :panel-style="modalStyle"
    :dragging="dragging"
    @panel-pointerdown="startDrag"
  >
      <h2>{{ t('decision.conjure') }}</h2>
      <p class="decision-hint">
        {{ decision.candidates.length > 0
          ? t('decision.conjureAvailable')
          : t('decision.conjureUnavailable') }}
      </p>
      <div class="decision-footer">
        <button class="btn" data-decision-action="skip" @click="answer({ kind: 'select_conjure_breach', choice: null })">{{ t('common.skip') }}</button>
      </div>
  </ModalBase>

  <ModalBase
    v-if="boardCardDecision"
    overlay-class="decision-overlay non-blocking-decision-overlay"
    :blocking="true"
    v-model:panel-ref="modalEl"
    panel-class="decision-modal non-blocking-selection-modal draggable-modal"
    :panel-style="modalStyle"
    :dragging="dragging"
    @panel-pointerdown="startDrag"
  >
      <h2>{{ decisionPrompt(boardCardDecision) }}</h2>
      <button v-if="canCancelPowerDiscard" type="button" class="btn" data-decision-action="cancel" @click="cancelPowerDiscard">{{ t('common.cancel') }}</button>
      <p class="decision-hint">{{ t('decision.boardHint') }}</p>
      <div class="decision-footer">
        <span class="stat">{{ t('decision.selected', { count: state.pendingBoardCards.length, max: boardCardDecision.max }) }}</span>
        <div class="decision-footer-actions">
          <button v-if="boardCardDecision.min === 0" class="btn" data-decision-action="skip" @click="skipPendingBoardCards">{{ t('common.skip') }}</button>
          <button
            class="btn primary"
            data-decision-action="confirm"
            :disabled="state.pendingBoardCards.length < boardCardDecision.min || state.pendingBoardCards.length > boardCardDecision.max"
            @click="confirmPendingBoardCards"
          >
            {{ t('common.confirm') }}
          </button>
        </div>
      </div>
  </ModalBase>

  <ModalBase
    v-if="decision?.kind === 'confirm_oracle_nemesis_damage_target'"
    overlay-class="decision-overlay"
    :blocking="true"
    v-model:panel-ref="modalEl"
    panel-class="decision-modal draggable-modal"
    :panel-style="modalStyle"
    :dragging="dragging"
    @panel-pointerdown="startDrag"
  >
    <h2>{{ decisionPrompt(decision) }}</h2>
    <DecisionSharedActions :items="oracleDamageItems" @choose="chooseOracleDamage" />
  </ModalBase>

  <ModalBase
    v-if="decision && !isCenteredPromptWithCards && !isCenteredSubBoardChoice && !isCenteredPromptTokenAmount && !isDirectBoardCardDecision && !isInlineRepeatedHandSpellConfirmation && decision.kind !== 'select_breach' && decision.kind !== 'select_exhaust_breach' && decision.kind !== 'select_conjure_breach' && decision.kind !== 'confirm_prepped_effect' && decision.kind !== 'confirm_player_card_effect' && decision.kind !== 'await_card_motions' && decision.kind !== 'select_prepped_spell' && decision.kind !== 'select_prepped_spells' && decision.kind !== 'select_market_pile' && decision.kind !== 'select_setup_devour_pile' && decision.kind !== 'select_setup_exiled_pile' && decision.kind !== 'select_setup_supply_replacement' && decision.kind !== 'confirm_nemesis_draw' && decision.kind !== 'confirm_nemesis_effect' && decision.kind !== 'confirm_oracle_nemesis_damage_target' && decision.kind !== 'select_damage_target' && decision.kind !== 'allocate_divided_damage'"
    overlay-class="decision-overlay"
    :blocking="true"
    v-model:panel-ref="modalEl"
    :panel-class="decision.kind === 'distribute_cards'
      ? 'decision-modal card-distribution-modal draggable-modal'
      : isMageAbilityChoice ? 'decision-modal mage-ability-modal draggable-modal' : 'decision-modal draggable-modal'"
    :panel-style="{ ...modalStyle, '--decision-columns': decisionColumns }"
    :dragging="dragging"
    @panel-pointerdown="startDrag"
  >
      <h2>{{ decisionPrompt(decision) }}</h2>
      <button v-if="canCancelPowerDiscard" type="button" class="btn" data-decision-action="cancel" @click="cancelPowerDiscard">{{ t('common.cancel') }}</button>
      <CardSurface
        v-if="decisionFormPreview"
        base-class="decision-form-card"
        size="large"
        :card-id="decisionFormPreview.cardId"
        :image-url="decisionFormPreview.imageUrl"
        :image-alt="t('decision.formPreview', { name: displayCardName(decisionFormPreview.cardId), side: decisionFormPreview.formSide === 'taker' ? t('common.form.taker') : t('common.form.giver') })"
      />

      <TokenAmountChoicePanel
        v-if="decision.kind === 'choose_token_amount'"
        :token-name="t('decision.pulse')"
        :token-image-url="pulseTokenImageUrl()"
        :min-amount="decision.minAmount"
        :max-amount="decision.maxAmount"
        :summary="decision.summary"
        v-model="selectedTokenAmount"
        @confirm="answer({ kind: 'choose_token_amount', amount: selectedTokenAmount })"
      />

      <template v-else-if="decision.kind === 'confirm_revealed_card' && revealedCardId">
        <p class="decision-hint" v-if="revealedCardOwnerId">
          {{ t('decision.revealedByPlayer', { name: playerName(revealedCardOwnerId) }) }}
        </p>
        <p class="decision-hint" v-else>
          {{ t('decision.revealedGeneric') }}
        </p>
        <div class="reveal-top-card">
          <img v-if="cardImageUrl(revealedCardId)" :src="cardImageUrl(revealedCardId)" :alt="displayCardName(revealedCardId)" draggable="false" />
          <span v-else>{{ displayCardName(revealedCardId) }}</span>
        </div>
        <div class="decision-options">
          <button class="btn primary decision-option" @click="answer({ kind: 'confirm_revealed_card', accepted: true })">
            {{ t('common.confirm') }}
          </button>
        </div>
      </template>

      <template v-else-if="decision.kind === 'choose_one' && revealedCardId">
        <p class="decision-hint" v-if="revealedCardOwnerId">
          {{ t('decision.revealedByPlayer', { name: playerName(revealedCardOwnerId) }) }}
        </p>
        <p class="decision-hint" v-else>
          {{ t('decision.revealedGeneric') }}
        </p>
        <div class="reveal-top-card">
          <img v-if="cardImageUrl(revealedCardId)" :src="cardImageUrl(revealedCardId)" :alt="displayCardName(revealedCardId)" draggable="false" />
          <span v-else>{{ displayCardName(revealedCardId) }}</span>
        </div>
        <div class="decision-options">
          <button
            v-for="option in decision.options"
            :key="option.id"
            class="btn primary decision-option"
            :class="{ unavailable: option.disabled }"
            :disabled="option.disabled"
            @click="answer({ kind: 'choose_one', optionId: option.id })"
          >
            {{ engineOptionLabel(option) }}
          </button>
        </div>
      </template>

      <template v-else-if="decision.kind === 'place_specific_deck_card'">
        <p class="decision-hint">{{ t('decision.placeSpecific', { deck: specificDeckName }) }}</p>
        <div class="specific-deck-placement-grid">
          <div
            v-for="(card, index) in decision.cards"
            :key="`${card.cardId}:${index}`"
            class="specific-deck-placement-card"
            :style="{ gridColumn: String(card.slot + 1) }"
          >
            <div class="specific-deck-reveal-card">
              <img
                v-if="cardImageUrl(card.cardId)"
                :src="cardImageUrl(card.cardId)"
                :alt="displayCardName(card.cardId)"
                draggable="false"
              />
              <span v-else>{{ displayCardName(card.cardId) }}</span>
            </div>
            <div class="specific-deck-placement-actions">
              <button
                class="btn decision-option"
                type="button"
                @click="placeSpecificDeckCard(card.cardId, card.slot, 'top')"
              >
                {{ t('decision.returnTop') }}
              </button>
              <button
                class="btn decision-option"
                type="button"
                @click="placeSpecificDeckCard(card.cardId, card.slot, 'bottom')"
              >
                {{ t('decision.returnBottom') }}
              </button>
            </div>
          </div>
        </div>
      </template>

      <MageAbilityChoice
        v-else-if="decision.kind === 'choose_one' && decision.layout === 'mage-ability'"
        :mage-mat-url="abilitySourceMageMat"
        :mage-name="playerName(abilitySourceMage?.id ?? '')"
        :options="decision.options"
        @select="answer({ kind: 'choose_one', optionId: $event })"
      />

      <TwoButtonChoice
        v-else-if="isTwoButtonChoice && decision.kind === 'choose_one'"
        :options="decision.options"
        @select="answer({ kind: 'choose_one', optionId: $event })"
      />

      <LargeCardChoicePanel
        v-else-if="isLargeCardChoice"
        :choices="largeCardChoices"
        @choose="chooseLargeCard"
      />

      <LargeCardChoicePanel
        v-else-if="isInstantCardChoice"
        :choices="instantCardChoices"
        @choose="chooseInstantCardChoice"
      />

      <CardDistributionPanel
        v-else-if="decision.kind === 'distribute_cards'"
        :key="decision.id"
        :cards="decision.cards"
        :players="distributionPlayers"
        @confirm="confirmCardDistribution"
      />

      <CardSelectionPanel
        v-else-if="decision.kind === 'select_cards' || decision.kind === 'select_collective_cards' || isLargeCardSelection"
        :key="decision.id"
        v-model:selected-keys="selectedCardKeys"
        :choices="selectionItems"
        :min="cardSelectionMinimum"
        :max="cardSelectionMaximum"
        :large-cards="isLargeSpecificDeckSelection || isLargeCardSelection"
        :group-labels="!isLargeCardSelection"
        :reorderable="decision.kind === 'select_cards' && decision.reorderable === true"
        @reorder="reorderSelectionCards"
        @confirm="confirmSelectedCards"
        @skip="skipSelectedCards"
      />

      <DecisionSharedActions
        v-else-if="decision.kind === 'choose_one'"
        :items="genericChooseOneItems"
        :layout="decision.layout === 'stacked-panels' ? 'column' : 'row'"
        @choose="chooseGenericOption"
      />

      <DecisionSharedActions
        v-else-if="decision.kind === 'choose_optional'"
        :items="chooseOptionalItems"
        @choose="chooseOptionalItem"
      />

      <template v-else-if="decision.kind === 'reorder_turn_order'">
        <p class="decision-hint">{{ t('decision.reorderTurnOrder') }}</p>
        <TurnOrderTokenRow
          :items="reorderTurnOrderItems"
          :draggable-items="true"
          :aria-label="t('decision.revealedTurnOrder')"
          @reorder="reorderTurnOrder"
        />
        <div class="decision-footer turn-order-decision-footer">
          <div class="decision-footer-actions">
            <button class="btn" @click="resetTurnOrder">{{ t('common.reset') }}</button>
            <button
              class="btn primary"
              :disabled="selectedTurnOrder.length !== decision.cards.length"
              @click="confirmTurnOrder"
            >
              {{ t('decision.returnCards') }}
            </button>
          </div>
        </div>
      </template>

      <template v-else-if="decision.kind === 'select_turn_order_card'">
        <p class="decision-hint">{{ t('decision.chooseTurnOrder') }}</p>
        <TurnOrderTokenRow
          :items="selectTurnOrderItems"
          :aria-label="t('decision.turnOrderDiscard')"
          @choose="chooseTurnOrderCard"
        />
      </template>

      <template v-else-if="decision.kind === 'choose_turn_order_position'">
        <p class="decision-hint">{{ t('decision.chooseTurnPosition') }}</p>
        <TurnOrderToken
          :token-url="turnOrderTokenUrl(decision.cardId)"
          :label="turnOrderCardLabel(decision.cardId)"
        />
        <DecisionSharedActions :items="turnOrderPositionItems" @choose="chooseTurnOrderPosition" />
      </template>

      <template v-else-if="decision.kind === 'confirm_turn_order_reveal'">
        <p class="decision-hint">{{ t('decision.flareRevealed') }}</p>
        <TurnOrderToken
          :token-url="turnOrderTokenUrl(decision.cardId)"
          :label="turnOrderCardLabel(decision.cardId)"
        />
        <p class="turn-order-reveal-note">{{ t('decision.turnOrderRemain') }}</p>
        <div class="decision-footer">
          <button class="btn primary" @click="answer({ kind: 'confirm_turn_order_reveal', accepted: true })">
            {{ t('common.continue') }}
          </button>
        </div>
      </template>

      <template v-else-if="decision.kind === 'select_player_target' && isPlayerDamageChoice">
        <PlayerDamageChoice :choices="playerDamageChoices" @select="choosePlayerDamageTarget" />
      </template>

      <template v-else-if="decision.kind === 'select_life_target' && isPlayerLifeChoice">
        <PlayerLifeChoice :choices="playerLifeChoices" @select="choosePlayerLifeTarget" />
      </template>

      <template v-else-if="decision.kind === 'select_player_target' && isPlayerDiscardChoice && playerDiscardAction">
        <PlayerDiscardChoice
          :choices="playerDiscardChoices"
          :action="playerDiscardAction"
          @select="choosePlayerDiscardTarget"
        />
      </template>

      <div v-else-if="decision.kind === 'select_player_target' && !isPlayerDiscardChoice" class="decision-options">
        <button
          v-for="target in decision.targets"
          :key="target.playerId"
          class="btn primary decision-option player-target-option"
          @click="answer({ kind: 'select_player_target', target })"
        >
          <span>{{ playerTargetLabel(target.playerId) }}</span>
          <span v-if="showsPlayerLife" class="player-target-vitals">{{ playerLifeLabel(target.playerId) }}</span>
        </button>
      </div>

      <div v-else-if="decision.kind === 'select_life_target' && !isPlayerLifeChoice" class="decision-options">
        <button
          v-for="target in decision.targets"
          :key="target.kind === 'player' ? target.playerId : target.kind"
          class="btn primary decision-option player-target-option"
          @click="answer({ kind: 'select_life_target', target })"
        >
          <span>{{ lifeTargetName(target) }}</span>
          <span v-if="showsPlayerLife && target.kind === 'player'" class="player-target-vitals">{{ playerLifeLabel(target.playerId ?? '') }}</span>
        </button>
      </div>

  </ModalBase>
</template>
