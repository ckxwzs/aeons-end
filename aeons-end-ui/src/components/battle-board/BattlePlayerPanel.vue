<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref } from 'vue'
import { getCard } from '@engine/data'
import { displayCardName, displayLocalizedMageName } from '../../i18n/display'
import { useI18n } from '../../i18n'
import { mageImageUrls } from '../../mage-images'
import { cardImageUrl, playerCardBackUrl, trinketDeckBackUrl } from '../../card-images'
import BattleBreach from './BattleBreach.vue'
import BattleCard from './BattleCard.vue'
import CardHoverPreview from '../CardHoverPreview.vue'
import CardSurface from '../CardSurface.vue'
import PileCountBadge from '../PileCountBadge.vue'
import HandCardRow from '../HandCardRow.vue'
import PlayerHandArea from '../PlayerHandArea.vue'
import PlayerZoneArea from '../PlayerZoneArea.vue'
import PlayerControls from '../PlayerControls.vue'
import { BATTLE_BOARD_ADAPTER_KEY } from '../../game/battle-board/adapter'
import {
  useBoardText,
  type BoardActionEntry,
  type BoardControlsPresentation,
  type BoardPlayer,
  type BoardPlayerPresentation,
  type BoardZoomTarget,
  type BreachActionGroup,
  type HandActionGroup,
} from './types'

interface HandCardDisplay {
  cardId: string
  instanceId?: string
  handIndex?: number
  presentationKey?: string
  typeClass: string
  isSpell: boolean
  pending: boolean
  selected: boolean
  repeatConfirmation: boolean
  endTurnActionAttention: boolean
  heldForPlay?: boolean
}

const props = withDefaults(defineProps<{
  player: BoardPlayer
  seatIndex: number
  isSelf: boolean
  isCurrentTurn: boolean
  connected: boolean
  disabled: boolean
  preppedEntries: Record<string, BoardActionEntry[]>
  breachActionMap: Record<number, BreachActionGroup>
  handEntries: Record<number, HandActionGroup>
  inPlayEntries: Record<number, BoardActionEntry>
  presentation?: BoardPlayerPresentation
  controls?: BoardControlsPresentation
  mode?: 'local' | 'online'
}>(), {
  presentation: undefined,
  controls: undefined,
  mode: undefined,
})

const emit = defineEmits<{
  (event: 'act', entry: BoardActionEntry): void
  (event: 'zoom', target: BoardZoomTarget): void
}>()

const { t, locale } = useI18n()
const bt = useBoardText()
const adapter = inject(BATTLE_BOARD_ADAPTER_KEY, null)
const isLocal = computed(() => (props.mode ?? adapter?.mode ?? 'online') === 'local')

const mageName = computed(() => {
  try {
    return displayLocalizedMageName(props.player.mageType, locale.value) || t('online.unknownPlayer')
  } catch {
    return t('online.unknownPlayer')
  }
})
const mageMatUrl = computed(() => mageImageUrls(props.player.mageType)?.front)
const breaches = computed(() => (Array.isArray(props.player.breaches) ? props.player.breaches : []))
const hand = computed(() => (Array.isArray(props.player.hand) ? props.player.hand : []))
const played = computed(() => (Array.isArray(props.player.playedThisTurn) ? props.player.playedThisTurn : []))
const inPlay = computed(() => (Array.isArray(props.player.inPlay) ? props.player.inPlay : []))
const handCount = computed(() => (
  props.isSelf || Array.isArray(props.player.hand) ? hand.value.length : props.player.handCount))
const sharedHand = computed<string[] | null>(() =>
  (!props.isSelf && Array.isArray(props.player.hand) ? hand.value : null))
const sharedDiscard = computed<string[] | null>(() =>
  (Array.isArray(props.player.discard) ? props.player.discard : null))
const discardCount = computed(() => (sharedDiscard.value ? sharedDiscard.value.length : props.player.discardCount))

const hpMax = computed(() => {
  const maxHp = props.player.maxHp
  return typeof maxHp === 'number' && maxHp > 0 ? maxHp : Math.max(1, props.player.hp)
})
const chargeThreshold = computed(() => {
  const threshold = props.player.chargeThreshold
  if (typeof threshold === 'number' && threshold > 0) return Math.max(threshold, props.player.charges)
  return Math.max(4, props.player.charges)
})
const chargeSlots = computed(() => Array.from({ length: Math.min(12, chargeThreshold.value) }, (_, index) => index + 1))
const hpPercent = computed(() => Math.max(0, Math.min(100, (props.player.hp / hpMax.value) * 100)))
const preppedTotal = computed(() => breaches.value.reduce(
  (total, breach) => total + (Array.isArray(breach.preppedSpells) ? breach.preppedSpells.length : 0),
  0,
))

const activePreppedEntries = computed<Record<string, BoardActionEntry[]>>(() =>
  props.isSelf ? props.preppedEntries : {})
const activeBreachActionMap = computed<Record<number, BreachActionGroup>>(() =>
  props.isSelf ? props.breachActionMap : {})
const activeInPlayEntries = computed<Record<number, BoardActionEntry>>(() =>
  props.isSelf ? props.inPlayEntries : {})

function cardName(cardId: string | undefined): string {
  if (!cardId || cardId === 'unknown') return t('online.hiddenCard')
  try {
    return displayCardName(cardId, locale.value) || t('online.unknownCard')
  } catch {
    return t('online.unknownCard')
  }
}

function isHiddenCard(cardId: string | undefined): boolean {
  return !cardId || cardId === 'unknown'
}

function typeClassOf(cardId: string): string {
  try {
    const type = getCard(cardId).type
    if (type === 'gem' || type === 'relic' || type === 'treasure') return type
  } catch {
    // Unknown cards use the spell slot style.
  }
  return 'spell'
}

function isSpellCard(cardId: string): boolean {
  try {
    return getCard(cardId).type === 'spell'
  } catch {
    return false
  }
}

function handAction(handIndex: number): HandActionGroup {
  return props.handEntries[handIndex] ?? { play: [], prep: [] }
}

function prepLabel(entry: BoardActionEntry): string {
  const breachIndex = entry.action.args[2]
  const breach = typeof breachIndex === 'number' ? breachIndex : 1
  return bt('onlineBoard.prep', { breach })
}

const localHandCards = computed<HandCardDisplay[]>(() => {
  const source = props.presentation?.handCards
  if (Array.isArray(source)) {
    return source.map((card, index) => ({
      cardId: card.cardId,
      instanceId: card.instanceId,
      handIndex: card.handIndex ?? index,
      presentationKey: card.presentationKey,
      typeClass: card.typeClass ?? typeClassOf(card.cardId),
      isSpell: card.isSpell ?? isSpellCard(card.cardId),
      pending: card.pending === true,
      selected: card.selected === true,
      repeatConfirmation: card.repeatConfirmation === true,
      endTurnActionAttention: card.endTurnActionAttention === true,
      heldForPlay: card.heldForPlay === true,
    }))
  }
  return hand.value.map((cardId, index) => onlineCardDisplay(cardId, index))
})

const onlineHandCards = computed<HandCardDisplay[]>(() => hand.value.map((cardId, index) => onlineCardDisplay(cardId, index)))

function onlineCardDisplay(cardId: string, index: number): HandCardDisplay {
  return {
    cardId,
    handIndex: index,
    typeClass: typeClassOf(cardId),
    isSpell: isSpellCard(cardId),
    pending: false,
    selected: false,
    repeatConfirmation: false,
    endTurnActionAttention: false,
  }
}

const localHandArea = computed(() => props.presentation?.handArea)
const localConjuredCard = computed(() => props.presentation?.conjuredCard
  ? { ...props.presentation.conjuredCard, typeClass: props.presentation.conjuredCard.typeClass ?? 'spell' }
  : null)
const draggedSpellPreviewUrl = computed(() => draggedSpellId.value ? cardImageUrl(draggedSpellId.value) : undefined)
const localZones = computed(() => props.presentation?.zones)
const trinketDeckCount = computed(() => adapter?.trinketDeckCount?.() ?? 0)
const trinketDeckEnabled = computed(() => adapter?.trinketDeckEnabled?.() ?? false)
const showTrinketDeckPile = computed(() => trinketDeckCount.value > 0 || trinketDeckEnabled.value)
const localCanActMain = computed(() => props.controls?.mainPhase === true &&
  props.controls?.currentPlayerSelected === true && !props.disabled)

const draggingSpell = ref(false)
const draggedSpellId = ref<string | null>(null)
const draggedSpellIndex = ref<number | null>(null)
const draggingConjuredCard = ref(false)
const dragPosition = ref({ x: 0, y: 0 })
let dragPointerId = -1
let dragStartX = 0
let dragStartY = 0
let dragCardWidth = 122
let dragCardHeight = 178
let suppressSpellClick = false

function preferredBreachIndex(entries: BoardActionEntry[]): number | undefined {
  if (entries.length === 0) return undefined
  const byIndex = new Map<number, BoardActionEntry>()
  for (const entry of entries) {
    const index = Number(entry.action.args[2])
    if (Number.isInteger(index)) byIndex.set(index, entry)
  }
  const breachAt = (index: number) => breaches.value.find(breach => breach.index === index)
  const eligible = [...byIndex.keys()].map(index => breachAt(index)).filter((breach): breach is NonNullable<typeof breach> => !!breach)
  const rightmost = (items: typeof eligible) => [...items].sort((a, b) => (b.index ?? 0) - (a.index ?? 0))[0]
  const preferred = rightmost(eligible.filter(breach => breach.status === 'open'))
    ?? rightmost(eligible)
  if (preferred?.index !== undefined && byIndex.has(preferred.index)) return preferred.index
  return Number(entries[0]!.action.args[2])
}

function onLocalHandClick(handIndex: number) {
  if (props.disabled || suppressSpellClick) return
  const card = localHandCards.value.find(candidate => candidate.handIndex === handIndex)
  if (!card || card.heldForPlay) return
  if (card.repeatConfirmation) {
    adapter?.confirmRepeatedSpell?.()
    return
  }
  if (card.pending) {
    adapter?.toggleBoardCard?.(props.player.id, 'hand', handIndex, card.cardId)
    return
  }
  const actions = handAction(handIndex)
  if (actions.play.length > 0) {
    emit('act', actions.play[0]!)
    return
  }
  if (actions.prep.length > 0) {
    const breach = preferredBreachIndex(actions.prep)
    const entry = actions.prep.find(candidate => Number(candidate.action.args[2]) === breach)
      ?? actions.prep[0]
    if (entry) emit('act', entry)
  }
}

function onLocalConjuredClick() {
  const actions = adapter?.view.actions ?? []
  const choices = actions
    .filter(action => action.type === 'decide' && typeof action.args[1] === 'object' && action.args[1] !== null &&
      (action.args[1] as Record<string, unknown>).kind === 'select_conjure_breach')
    .filter(action => {
      const answer = action.args[1] as Record<string, unknown>
      const choice = answer.choice as Record<string, unknown> | null | undefined
      return choice && choice.playerId === props.player.id
    })
  if (choices.length === 0) return
  const preferred = choices.find(action => {
    const choice = (action.args[1] as Record<string, unknown>).choice as Record<string, unknown>
    const breach = breaches.value.find(item => item.index === Number(choice.breachIndex))
    return breach?.status === 'open'
  }) ?? choices[0]!
  emit('act', {
    key: `conjure-${preferred.args[0]}-${preferred.type}`,
    action: preferred,
    type: 'decide',
    label: bt('onlineBoard.cast'),
  })
}

function startLocalSpellDrag(handIndex: number, event: PointerEvent, conjured = false) {
  if (props.disabled || event.button !== 0) return
  const card = localHandCards.value.find(candidate => candidate.handIndex === handIndex)
  if (!conjured && (!card || card.pending)) return
  if (!conjured && !card?.isSpell) return
  const source = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null
  dragCardWidth = source?.width ?? 122
  dragCardHeight = source?.height ?? 178
  draggedSpellId.value = conjured
    ? props.presentation?.conjuredCard?.cardId ?? null
    : card?.cardId ?? null
  draggedSpellIndex.value = conjured ? null : handIndex
  draggingConjuredCard.value = conjured
  dragPosition.value = { x: event.clientX, y: event.clientY }
  dragPointerId = event.pointerId
  dragStartX = event.clientX
  dragStartY = event.clientY
  window.addEventListener('pointermove', handleLocalDragMove, { passive: false })
  window.addEventListener('pointerup', finishLocalDrag, { once: true })
  window.addEventListener('pointercancel', cancelLocalDrag, { once: true })
}

function handleLocalDragMove(event: PointerEvent) {
  if (event.pointerId !== dragPointerId) return
  dragPosition.value = { x: event.clientX, y: event.clientY }
  const distance = Math.hypot(event.clientX - dragStartX, event.clientY - dragStartY)
  if (distance > 5) {
    if (!draggingSpell.value) {
      draggingSpell.value = true
      window.dispatchEvent(new Event('card-preview-dismiss'))
    }
    suppressSpellClick = true
  }
  if (draggingSpell.value) event.preventDefault()
}

function removeLocalDragListeners() {
  window.removeEventListener('pointermove', handleLocalDragMove)
  window.removeEventListener('pointerup', finishLocalDrag)
  window.removeEventListener('pointercancel', cancelLocalDrag)
}

function finishLocalDrag(event: PointerEvent) {
  if (event.pointerId !== dragPointerId) return
  const wasDragging = draggingSpell.value
  const spellIndex = draggedSpellIndex.value
  const conjured = draggingConjuredCard.value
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
  const candidates = [...document.querySelectorAll<HTMLElement>('[data-breach-index], [data-battle-breach]')]
    .map(element => {
      const rect = element.getBoundingClientRect()
      const index = Number(element.dataset.breachIndex ?? element.dataset.battleBreach)
      return {
        element,
        index,
        area: overlapArea(draggedRect, rect),
        touches: draggedRect.left <= rect.right && draggedRect.right >= rect.left &&
          draggedRect.top <= rect.bottom && draggedRect.bottom >= rect.top,
      }
    })
    .filter(candidate => candidate.touches && Number.isInteger(candidate.index))
    .sort((a, b) => b.area - a.area || a.index - b.index)
  removeLocalDragListeners()
  draggingSpell.value = false
  draggedSpellId.value = null
  draggedSpellIndex.value = null
  draggingConjuredCard.value = false
  if (wasDragging) {
    window.setTimeout(() => { suppressSpellClick = false }, 0)
    const target = candidates[0]
    if (!target) return
    if (conjured) {
      const actions = adapter?.view.actions ?? []
      const action = actions.find(candidate => {
        if (candidate.type !== 'decide' || typeof candidate.args[1] !== 'object' || candidate.args[1] === null) return false
        const answer = candidate.args[1] as Record<string, unknown>
        const choice = answer.choice as Record<string, unknown> | null | undefined
        return answer.kind === 'select_conjure_breach' && choice?.playerId === props.player.id &&
          Number(choice?.breachIndex) === target.index
      })
      if (action) emit('act', {
        key: `conjure-${action.args[0]}-${action.type}`,
        action,
        type: 'decide',
        label: bt('onlineBoard.cast'),
      })
      return
    }
    if (spellIndex === null) return
    const entry = handAction(spellIndex).prep.find(candidate =>
      Number(candidate.action.args[2]) === target.index)
      ?? handAction(spellIndex).prep[0]
    if (entry) emit('act', entry)
  }
}

function cancelLocalDrag() {
  removeLocalDragListeners()
  draggingSpell.value = false
  draggedSpellId.value = null
  draggedSpellIndex.value = null
  draggingConjuredCard.value = false
}

onBeforeUnmount(removeLocalDragListeners)

function onLocalPlayerCardClick(visibleIndex: number) {
  const cards = props.presentation?.inPlayCards ?? []
  const placement = cards[visibleIndex]
  if (!placement) return
  if (cards.length > 1) {
    if (cards.some(card => card.actionAvailable || card.requiredConfirmation)) {
      adapter?.openPile?.('player_cards_in_play')
    }
    return
  }
  const actions = adapter?.view.actions ?? []
  const confirmAction = placement.requiredConfirmation
    ? actions.find(candidate => {
      if (candidate.type !== 'decide') return false
      const answer = candidate.args[1] as Record<string, unknown> | undefined
      return answer?.kind === 'confirm_player_card_effect'
    })
    : undefined
  if (confirmAction) {
    emit('act', {
      key: `in-play-confirm-${props.player.id}-${placement.cardIndex}`,
      action: confirmAction,
      type: 'decide',
      label: bt('onlineBoard.activate'),
    })
    return
  }
  const action = actions.find(candidate => candidate.type === 'inPlay' &&
    Number(candidate.args[1]) === placement.cardIndex)
  if (action) emit('act', {
    key: `in-play-${props.player.id}-${placement.cardIndex}`,
    action,
    type: 'inPlay',
    label: bt('onlineBoard.activate'),
  })
  else if (actions.length === 0 && adapter) {
    void adapter.submit({ type: 'inPlay', args: [props.player.id, placement.cardIndex] })
  }
}

function onLocalSpecificDeck() {
  const firethorn = adapter?.view.actions.find(action => action.type === 'firethorn')
  if (firethorn) {
    emit('act', {
      key: `firethorn-${props.player.id}`,
      action: firethorn,
      type: 'firethorn',
      label: bt('onlineBoard.activate'),
    })
    return
  }
  adapter?.openPile?.('specific_deck')
}

function onLocalPlayedClick(index: number) {
  const card = localZones.value?.playedCards.find(candidate => candidate.index === index)
  if (!card) return
  if (card.pending) {
    adapter?.toggleBoardCard?.(card.ownerId ?? props.player.id, 'played_this_turn', index, card.cardId)
    return
  }
  const actions = adapter?.view.actions ?? []
  const action = actions.find(candidate => {
    if (candidate.type !== 'preppedCard') return false
    const choice = candidate.args[1] as Record<string, unknown> | undefined
    return choice?.zone === 'played_this_turn' && choice?.index === index && choice?.cardId === card.cardId
  })
  if (action) emit('act', {
    key: `prepped-card-${index}-${card.cardId}`,
    action,
    type: 'preppedCard',
    label: card.cardId,
  })
}

function onLocalSwapClick(ownerId: string, index: number, cardId: string) {
  adapter?.toggleBoardCard?.(ownerId, 'swap_zone', index, cardId)
}

function onLocalDevelopClick(index: number) {
  const action = adapter?.view.actions.find(candidate =>
    candidate.type === 'developZone' && Number(candidate.args[1]) === index)
  if (action) emit('act', {
    key: `develop-zone-${index}`,
    action,
    type: 'developZone',
    label: bt('onlineBoard.activate'),
  })
}

function submitActionByType(type: string, args: unknown[]) {
  const action = adapter?.view.actions.find(candidate =>
    candidate.type === type && candidate.args.every((value, index) => value === args[index]))
    ?? adapter?.view.actions.find(candidate => candidate.type === type)
  if (action) {
    emit('act', {
      key: `${type}-${action.args.join('-')}`,
      action,
      type,
      label: type,
    })
    return
  }
  if (adapter && type === 'charge') void adapter.submit({ type: 'charge', args: [props.player.id, 1] })
}

function onLocalSelectPlayer(playerId: string) {
  const index = (adapter?.view.players ?? []).findIndex(player => player.id === playerId)
  if (index >= 0) adapter?.selectSeat?.(index)
}

function onZoomMat() {
  const imageUrl = mageMatUrl.value
  if (!imageUrl) return
  emit('zoom', { imageUrl, alt: mageName.value, title: mageName.value })
}

function onZoomCard(cardId: string | undefined, hidden: boolean) {
  if (hidden) {
    emit('zoom', { imageUrl: playerCardBackUrl(), alt: t('online.hiddenCard'), title: t('online.hiddenCard') })
    return
  }
  if (!cardId) return
  const name = cardName(cardId)
  emit('zoom', { cardId, alt: name, title: name })
}

</script>

<template>
  <article
    v-if="isLocal"
    class="player-area battle-player-panel"
    :class="{ 'is-self': isSelf, 'is-current': isCurrentTurn }"
    :data-player-area-id="player.id"
    :data-battle-player="seatIndex"
    :data-online-self="isSelf ? 'true' : 'false'"
  >
    <div
      v-if="draggingSpell && draggedSpellId"
      class="spell-drag-preview game-highlight game-highlight--context"
      :style="{ left: `${dragPosition.x}px`, top: `${dragPosition.y}px` }"
    >
      <img
        v-if="draggedSpellPreviewUrl"
        :src="draggedSpellPreviewUrl"
        :alt="displayCardName(draggedSpellId, locale)"
        draggable="false"
      />
      <span v-else>{{ displayCardName(draggedSpellId, locale) }}</span>
    </div>
    <div class="char-row"></div>
    <div class="breaches" :aria-label="t('online.preppedSpells')">
      <div
        v-for="(breach, index) in breaches"
        :key="`${seatIndex}-${index}`"
        class="breach"
        :data-breach-index="typeof breach.index === 'number' ? breach.index : index + 1"
        :data-battle-breach-index="typeof breach.index === 'number' ? breach.index : index + 1"
      >
        <BattleBreach
          :breach="breach"
          :breach-index="index"
          :breach-number="typeof breach.index === 'number' ? breach.index : index + 1"
          :seat-index="seatIndex"
          :prepped-entries="activePreppedEntries"
          :action-group="activeBreachActionMap[typeof breach.index === 'number' ? breach.index : index + 1] ?? {}"
          :disabled="disabled"
          @act="emit('act', $event)"
          @zoom="emit('zoom', $event)"
        />
      </div>
    </div>
    <button
      v-if="showTrinketDeckPile"
      class="trinket-deck-pile"
      type="button"
      :aria-label="t('piles.openTrinket')"
      @click.stop="adapter?.openTrinketDeck?.()"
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
      v-if="localZones"
      :player-id="player.id"
      :has-swap-zone="localZones.hasSwapZone"
      :has-develop-zone="localZones.hasDevelopZone"
      :is-discard="localZones.isDiscard"
      :is-auto-discarding="localZones.isAutoDiscarding"
      :swap-zone-owners="localZones.swapZoneOwners"
      :played-cards="localZones.playedCards"
      :discard-cards="localZones.discardCards"
      :develop-cards="localZones.developCards"
      @click-swap-card="onLocalSwapClick"
      @click-played-card="onLocalPlayedClick"
      @click-discard-card="(index) => adapter?.clickDiscardCard?.(index)"
      @click-develop-card="onLocalDevelopClick"
    />
    <PlayerHandArea
      v-if="localHandArea && isSelf"
      :player-id="player.id"
      :mage-type="player.mageType"
      :mage-form-side="localHandArea.mageFormSide"
      :has-specific-deck="localHandArea.hasSpecificDeck"
      :specific-deck-name="localHandArea.specificDeckName"
      :specific-deck-cards="localHandArea.specificDeckCards"
      :specific-deck-count="localHandArea.specificDeckCount"
      :specific-deck-top-image="localHandArea.specificDeckTopImage"
      :specific-deck-back-image="localHandArea.specificDeckBackImage"
      :specific-deck-top-is-visible="localHandArea.specificDeckTopIsVisible"
      :can-buy-firethorn="localHandArea.canBuyFirethorn"
      :specific-deck-action-attention="localHandArea.specificDeckActionAttention"
      :player-cards-in-play="localHandArea.playerCardsInPlay"
      :deck-count="localHandArea.deckCount"
      :deck-back-image-url="localHandArea.deckBackImageUrl"
      :deck-back-image-alt="localHandArea.deckBackImageAlt"
      :discard-count="localHandArea.discardCount"
      :discard-top-card="localHandArea.discardTopCard"
      :discard-top-instance-id="localHandArea.discardTopInstanceId"
      :pending-board-discard-arrival="localHandArea.pendingBoardDiscardArrival"
      :recall-available="localHandArea.recallAvailable"
      :recall-action-attention="localHandArea.recallActionAttention"
      :hand-cards="localHandCards"
      :conjured-card="localConjuredCard"
      :can-act-main="localCanActMain"
      :dragging-spell="draggingSpell"
      :dragged-spell-index="draggedSpellIndex"
      :dragging-conjured-card="draggingConjuredCard"
      @click-specific-deck="onLocalSpecificDeck"
      @open-specific-deck="adapter?.openPile?.('specific_deck')"
      @click-player-card="onLocalPlayerCardClick"
      @click-hand-card="onLocalHandClick"
      @click-conjured-card="onLocalConjuredClick"
      @start-hand-spell-drag="(index, event) => startLocalSpellDrag(index, event)"
      @start-conjured-spell-drag="(event) => startLocalSpellDrag(-1, event, true)"
      @open-deck="adapter?.openPile?.('deck')"
      @open-discard="adapter?.openPile?.('discard')"
    />
    <section v-else class="ob-hand-section">
      <div class="ob-section-label">{{ t('online.hand') }}</div>
      <div v-if="isSelf" data-battle-hand>
        <HandCardRow
          :player-id="player.id"
          :hand-cards="localHandCards"
          :conjured-card="localConjuredCard"
          :can-act-main="localCanActMain"
          :dragging-spell="draggingSpell"
          :dragged-spell-index="draggedSpellIndex"
          :dragging-conjured-card="draggingConjuredCard"
          :actions="handEntries"
          :disabled="disabled"
          @click-hand-card="onLocalHandClick"
          @click-conjured-card="onLocalConjuredClick"
          @card-action="emit('act', $event)"
          @zoom="emit('zoom', $event)"
        />
      </div>
      <div v-else class="ob-hand ob-hand--hidden" data-online-opponent-hand :data-hand-count="handCount">
        <div v-for="slot in Math.min(handCount, 8)" :key="slot" class="ob-hand-back">
          <img :src="playerCardBackUrl()" :alt="t('online.hiddenCard')" draggable="false" />
        </div>
        <span class="ob-empty ob-empty--tiny">{{ t('online.handCount', { count: handCount }) }}</span>
      </div>
    </section>
    <PlayerControls
      v-if="controls"
      :players="controls.players"
      :phase-label="controls.phaseLabel"
      :aether="controls.aether"
      :pulse-token-count="controls.pulseTokenCount"
      :current-player-selected="controls.currentPlayerSelected"
      :casting-phase="controls.castingPhase"
      :main-phase="controls.mainPhase"
      :can-end-turn="controls.canEndTurn"
      :can-afford-charge="controls.canAffordCharge"
      :show-free-spell-cast="controls.showFreeSpellCast"
      :can-free-spell-cast="controls.canFreeSpellCast"
      :show-ability="controls.showAbility"
      :can-activate-ability="controls.canActivateAbility"
      :doom-token-track="controls.doomTokenTrack"
      :knowledge-count="controls.knowledgeCount"
      :end-turn-warning-visible="controls.endTurnWarningVisible"
      :end-turn-action-summary="controls.endTurnActionSummary"
      :end-turn-action-target-id="controls.endTurnActionTargetId"
      :prep-notice-tone="controls.prepNoticeTone"
      :prep-notice-title="controls.prepNoticeTitle"
      :prep-notice-detail="controls.prepNoticeDetail"
      @select-player="onLocalSelectPlayer"
      @gain-charge="(amount) => submitActionByType('charge', [player.id, amount])"
      @play-all-gems="adapter?.playAllGems?.()"
      @end-turn="adapter?.requestEndTurn?.()"
      @to-main-phase="submitActionByType('main', [player.id])"
      @debug-cast="adapter?.debugCastAnyPreppedSpell?.()"
      @activate-ability="submitActionByType('ability', [player.id])"
      @toggle-help="adapter?.toggleHelp?.()"
      @open-destroyed="adapter?.openDestroyedCardsPile?.()"
    />
  </article>

  <article
    v-else
    class="ob-player-panel panel"
    :class="{ 'is-self': isSelf, 'is-current': isCurrentTurn }"
    :data-online-player="seatIndex"
    :data-battle-player="seatIndex"
    :data-online-self="isSelf ? 'true' : 'false'"
  >
    <header class="ob-player-head">
      <div class="ob-mage-mat">
        <img
          v-if="mageMatUrl"
          class="ob-mage-mat__image"
          :src="mageMatUrl"
          :alt="mageName"
          draggable="false"
        />
        <span v-else class="ob-mage-mat__fallback">{{ mageName }}</span>
        <button
          v-if="mageMatUrl"
          type="button"
          class="ob-card__zoom"
          data-online-zoom
          :aria-label="bt('onlineBoard.zoomPreview')"
          :title="bt('onlineBoard.zoomPreview')"
          @click.stop="onZoomMat"
        >
          <span aria-hidden="true">⤢</span>
        </button>
      </div>
      <div class="ob-player-info">
        <div class="ob-player-title">
          <h4>{{ mageName }}</h4>
          <span v-if="isSelf" class="ob-seat__tag">{{ t('online.you') }}</span>
          <span v-if="!isSelf" class="ob-seat__tag ob-seat__tag--turn">{{ bt('onlineBoard.viewingTeammate') }}</span>
          <span v-if="isCurrentTurn" class="ob-seat__tag ob-seat__tag--turn">{{ bt('onlineBoard.currentTurnTag') }}</span>
          <span v-if="player.exhausted" class="ob-seat__tag ob-seat__tag--warn">{{ bt('onlineBoard.exhausted') }}</span>
          <span class="ob-seat__state" :class="{ 'is-online': connected }">
            {{ connected ? t('online.connected') : t('online.disconnected') }}
          </span>
        </div>
        <div class="ob-stats">
          <span class="ob-stat" data-online-player-life>{{ bt('onlineBoard.lifeTrack', { hp: player.hp, max: hpMax }) }}</span>
          <span class="ob-stat" data-online-player-charge>{{ bt('onlineBoard.chargeTrack', { count: player.charges, total: chargeThreshold }) }}</span>
          <span class="ob-stat">{{ t('online.aether') }}: <b>{{ player.aether }}</b></span>
          <span class="ob-stat">{{ t('online.handCount', { count: handCount }) }}</span>
          <span class="ob-stat">{{ t('online.deckCount', { count: player.deckCount }) }}</span>
          <span class="ob-stat">{{ t('online.discardCount', { count: player.discardCount }) }}</span>
          <span class="ob-stat">{{ t('online.preppedCount', { count: preppedTotal }) }}</span>
        </div>
        <div class="ob-tracks">
          <div class="hp-block ob-hp-track">
            <span class="hp-name">{{ t('online.life') }}</span>
            <div class="hpbar"><i :style="{ width: `${hpPercent}%` }" /></div>
            <span class="hp-num"><b>{{ player.hp }}</b>/{{ hpMax }}</span>
          </div>
          <div class="ob-charge-track" :aria-label="bt('onlineBoard.chargeTrack', { count: player.charges, total: chargeThreshold })">
            <span class="hp-name">{{ t('online.charge') }}</span>
            <span
              v-for="slot in chargeSlots"
              :key="slot"
              class="ob-charge-pip"
              :class="{ 'is-filled': slot <= player.charges }"
            />
            <span class="hp-num"><b>{{ player.charges }}</b>/{{ chargeThreshold }}</span>
          </div>
        </div>
      </div>
    </header>

    <section class="ob-breaches-section" :aria-label="t('online.preppedSpells')">
      <div class="ob-section-label">{{ t('online.preppedSpells') }}</div>
      <div class="ob-breaches">
        <BattleBreach
          v-for="(breach, index) in breaches"
          :key="`${seatIndex}-${index}`"
          :breach="breach"
          :breach-index="index"
          :breach-number="typeof breach.index === 'number' ? breach.index : index + 1"
          :seat-index="seatIndex"
          :prepped-entries="activePreppedEntries"
          :action-group="activeBreachActionMap[typeof breach.index === 'number' ? breach.index : index + 1] ?? {}"
          :disabled="disabled"
          @act="emit('act', $event)"
          @zoom="emit('zoom', $event)"
        />
      </div>
      <p v-if="!breaches.length" class="ob-empty">{{ bt('onlineBoard.noBreaches') }}</p>
    </section>

    <section class="ob-played-section">
      <div class="ob-section-label">{{ bt('onlineBoard.playedThisTurn') }}</div>
      <div class="ob-played-row" data-online-played>
        <BattleCard
          v-for="(cardId, cardIndex) in played"
          :key="`played-${cardIndex}-${cardId}`"
          :card-id="isHiddenCard(cardId) ? undefined : cardId"
          :hidden="isHiddenCard(cardId)"
          size="mini"
          :image-alt="cardName(cardId)"
          @zoom="onZoomCard(cardId, isHiddenCard(cardId))"
        />
        <p v-if="!played.length" class="ob-empty ob-empty--tiny">{{ bt('onlineBoard.noPlayedCards') }}</p>
      </div>
    </section>

    <section v-if="inPlay.length" class="ob-inplay-section">
      <div class="ob-section-label">{{ bt('onlineBoard.inPlay') }}</div>
      <div class="ob-played-row">
        <div
          v-for="(cardId, inIndex) in inPlay"
          :key="`inplay-${inIndex}-${cardId}`"
          class="ob-inplay-card"
        >
          <BattleCard
            :card-id="isHiddenCard(cardId) ? undefined : cardId"
            :hidden="isHiddenCard(cardId)"
            size="mini"
            :image-alt="cardName(cardId)"
            @zoom="onZoomCard(cardId, isHiddenCard(cardId))"
          />
          <button
            v-if="activeInPlayEntries[inIndex]"
            type="button"
            class="ob-chip ob-chip--action"
            data-online-action="inPlay"
            :disabled="disabled"
            :title="activeInPlayEntries[inIndex]!.label"
            :aria-label="activeInPlayEntries[inIndex]!.label"
            @click="emit('act', activeInPlayEntries[inIndex]!)"
          >
            {{ bt('onlineBoard.activate') }}
          </button>
        </div>
      </div>
    </section>

    <section class="ob-hand-section">
      <div class="ob-section-label">{{ t('online.hand') }}</div>
      <HandCardRow
        v-if="isSelf"
        :player-id="player.id"
        :hand-cards="onlineHandCards"
        :conjured-card="localConjuredCard"
        :can-act-main="false"
        :dragging-spell="false"
        :dragged-spell-index="null"
        :dragging-conjured-card="false"
        :actions="handEntries"
        :online="true"
        :zoomable="true"
        :disabled="disabled"
        @card-action="emit('act', $event)"
        @zoom="emit('zoom', $event)"
      />
      <div
        v-else-if="sharedHand"
        class="ob-hand ob-hand--shared"
        data-online-opponent-hand
        data-hand-shared="true"
        :data-hand-count="handCount"
      >
        <div
          v-for="(cardId, cardIndex) in sharedHand"
          :key="`shared-hand-${cardIndex}-${cardId}`"
          class="ob-hand-card ob-shared-card"
          data-online-opponent-card
          :data-card-id="cardId"
        >
          <BattleCard
            :card-id="cardId"
            size="hand"
            :image-alt="cardName(cardId)"
            @zoom="onZoomCard(cardId, false)"
          />
        </div>
        <p v-if="!sharedHand.length" class="ob-empty ob-empty--tiny" data-online-opponent-hand-empty>
          {{ t('online.emptyHand') }}
        </p>
      </div>
      <div
        v-else
        class="ob-hand ob-hand--hidden"
        data-online-opponent-hand
        data-hand-shared="false"
        :data-hand-count="handCount"
      >
        <div v-for="slot in Math.min(handCount, 8)" :key="slot" class="ob-hand-back">
          <img :src="playerCardBackUrl()" :alt="t('online.hiddenCard')" draggable="false" />
        </div>
        <span class="ob-empty ob-empty--tiny">{{ t('online.handCount', { count: handCount }) }}</span>
      </div>
      <p v-if="isSelf && !onlineHandCards.length" class="ob-empty">{{ t('online.emptyHand') }}</p>
    </section>

    <section class="ob-discard-section" data-online-discard-section>
      <div class="ob-section-label">
        {{ t('online.discard') }}
        <span class="ob-section-count">· {{ t('online.discardCount', { count: discardCount }) }}</span>
      </div>
      <div
        v-if="sharedDiscard"
        class="ob-hand ob-discard-row"
        data-online-discard
        :data-discard-count="discardCount"
      >
        <div
          v-for="(cardId, cardIndex) in sharedDiscard"
          :key="`discard-${cardIndex}-${cardId}`"
          class="ob-hand-card ob-discard-card"
          data-online-discard-card
          :data-card-id="cardId"
          :data-discard-index="cardIndex"
        >
          <span v-if="cardIndex === 0" class="ob-discard-top" data-online-discard-top>
            {{ t('online.discardTop') }}
          </span>
          <BattleCard
            :card-id="cardId"
            size="hand"
            :image-alt="cardName(cardId)"
            @zoom="onZoomCard(cardId, false)"
          />
        </div>
        <p v-if="!sharedDiscard.length" class="ob-empty ob-empty--tiny" data-online-discard-empty>
          {{ t('online.emptyDiscard') }}
        </p>
      </div>
      <p v-else class="ob-empty ob-empty--tiny" data-online-discard-count-only>
        {{ t('online.discardCount', { count: player.discardCount }) }}
      </p>
    </section>
  </article>
</template>
