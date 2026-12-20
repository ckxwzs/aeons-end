<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { getCard, MAGES } from '@engine/data'
import { cardImageUrl, cardThumbUrl, nemesisCardBackUrl, nemesisSpecificDeckBackUrl, playerCardBackUrl, playerDeckCardBackUrl, specificDeckBackUrl, specificDeckCardImageUrl, trinketDeckBackUrl } from '../card-images'
import {
  getTrinketDeckCards, isCorruptionDeckCardRevealed, isNemesisDeckCardRevealed,
  isNemesisSpecificDeckCardRevealed,
  isPlayerDeckCardRevealed,
  isSpecificDeckCardRevealed, isTrinketDeckCardRevealed,
} from '@engine/engine'
import { useGame } from '../game/useGame'
import CardHoverPreview from './CardHoverPreview.vue'
import CardSurface from './CardSurface.vue'
import ModalBase from './ModalBase.vue'
import ModalCloseButton from './ModalCloseButton.vue'
import { chunkCards, groupPileCards, type PileKind } from '../game/pile-layout'
import { useModalDrag } from '../game/useModalDrag'
import { getNemesisPresentation } from '../game/nemesis-presentation'
import { registerDismissibleOverlay } from '../game/dismissible-overlays'
import { displayCardName, displayMageSpecificDeckName } from '../i18n/display'
import { useI18n } from '../i18n'

const { t } = useI18n()
const {
  state, displayPlayer, closePile, playerCardInPlayActions, activatePlayerCardInPlayAction,
  getRecallActionsForPlayer, activateRecall, resolveDecision,
} = useGame()
const { modalEl, modalStyle, dragging, startDrag } = useModalDrag()

const unregisterDismissibleOverlay = registerDismissibleOverlay(() => {
  if (!state.viewPile) return false
  closePile()
  return true
})
onBeforeUnmount(unregisterDismissibleOverlay)

const title = computed(() => {
  if (state.viewPile === 'trinket_deck') return t('piles.trinketDeck')
  if (state.viewPile === 'specific_deck') {
    const mageType = displayPlayer.value?.mageType ?? ''
    return displayMageSpecificDeckName(mageType, MAGES[mageType]?.specificDeckName ?? 'Specific Deck')
  }
  if (state.viewPile === 'nemesis_specific') {
    return getNemesisPresentation(state.game?.nemesis.type ?? '').specificDeck.label
  }
  if (state.viewPile === 'nemesis_specific_discard') {
    return getNemesisPresentation(state.game?.nemesis.type ?? '').specificDiscard.label
  }
  if (state.viewPile === 'nemesis_deck') return t('pile.nemesisDeck')
  if (state.viewPile === 'nemesis_discard') return t('pile.nemesisDiscard')
  if (state.viewPile === 'player_cards_in_play') return t('pile.playerCardsInPlay')
  if (state.viewPile === 'destroyed') return t('pile.destroyed')
  return state.viewPile === 'deck' ? t('pile.deck') : t('pile.discard')
})
const isSpecificDeck = computed(() => state.viewPile === 'specific_deck')
const isTrinketDeck = computed(() => state.viewPile === 'trinket_deck')
const isQuFormDeck = computed(() => isSpecificDeck.value && displayPlayer.value?.mageType === 'qu')
const quFormPreviewSide = ref<'giver' | 'taker' | null>(null)
const isCorruptionDeck = computed(() => state.viewPile === 'nemesis_specific'
  && (state.game?.nemesis.type === 'crooked_mask' || state.game?.nemesis.type === 'crooked_mask_core'))
watch(() => [state.viewPile, displayPlayer.value?.id, displayPlayer.value?.mageFormSide] as const, () => {
  quFormPreviewSide.value = null
})
const isNemesisFaceDown = computed(() => state.viewPile === 'nemesis_deck'
  || (state.viewPile === 'nemesis_specific'
    && getNemesisPresentation(state.game?.nemesis.type ?? '').specificDeck.display !== 'face_up'))
const specificDeckBackImage = computed(() =>
  specificDeckBackUrl(MAGES[displayPlayer.value?.mageType ?? '']?.specificDeckBack ?? 'player'),
)
const faceDownBackImage = computed(() => {
  if (state.viewPile === 'trinket_deck') return trinketDeckBackUrl()
  if (state.viewPile === 'nemesis_deck') return nemesisCardBackUrl()
  if (state.viewPile === 'nemesis_specific') return nemesisSpecificDeckBackUrl(state.game?.nemesis.type ?? '')
  if (state.viewPile === 'deck' || state.viewPile === 'discard') return playerCardBackUrl()
  return specificDeckBackImage.value
})
const playerCardEntries = computed(() =>
  (displayPlayer.value?.playerCardsInPlay ?? [])
    .map((cardId, cardIndex) => ({ cardId, cardIndex }))
    .filter(({ cardIndex }) => displayPlayer.value?.playerCardSupplyTargets?.[cardIndex] == null),
)
const cards = computed(() => {
  if (state.viewPile === 'trinket_deck') return state.game ? getTrinketDeckCards(state.game) : []
  if (state.viewPile === 'specific_deck') return displayPlayer.value?.specificDeck ?? []
  if (state.viewPile === 'nemesis_specific') {
    return state.game?.nemesis.type === 'crooked_mask' || state.game?.nemesis.type === 'crooked_mask_core'
      ? state.game.nemesis.corruptionDeck ?? []
      : state.game?.nemesis.strikeDeck ?? []
  }
  if (state.viewPile === 'nemesis_specific_discard') return state.game?.nemesis.strikeDiscard ?? []
  if (state.viewPile === 'nemesis_deck') return state.game?.nemesis.deck ?? []
  if (state.viewPile === 'nemesis_discard') return state.game?.nemesis.discard ?? []
  if (state.viewPile === 'player_cards_in_play') return playerCardEntries.value.map(entry => entry.cardId)
  if (state.viewPile === 'destroyed') return displayPlayer.value?.destroyedCards ?? []
  return state.viewPile === 'deck' ? displayPlayer.value?.deck ?? [] : displayPlayer.value?.discard ?? []
})
const orderLabel = computed(() => cards.value.length === 1 || state.viewPile === 'destroyed' ? ''
  : state.viewPile === 'player_cards_in_play' ? t('pile.bottomTop') : t('pile.topBottom'))
const isQuFormPreviewFlipped = computed(() =>
  (quFormPreviewSide.value ?? displayPlayer.value?.mageFormSide ?? 'giver') === 'taker',
)
const recallActions = computed(() => state.viewPile === 'discard' && displayPlayer.value
  ? getRecallActionsForPlayer(displayPlayer.value.id)
  : [])

const deckCount = computed(() => displayPlayer.value?.deck.length ?? 0)
const playerPileKind = computed<PileKind | null>(() =>
  state.viewPile === 'deck' || state.viewPile === 'discard' ? state.viewPile : null,
)

const groups = computed(() => {
  if (!state.viewPile) return []
  // Player piles retain their draw forecast. Face-up Nemesis specific piles
  // are informational, so they remain in simple top-to-bottom order.
  return playerPileKind.value
    ? groupPileCards(cards.value, playerPileKind.value, deckCount.value)
    : chunkCards(cards.value)
})

const columns = computed(() => Math.max(1, Math.min(5, Math.max(0, ...groups.value.map(group => group.length)))))

function rowLabel(groupIndex: number): string {
  if (!playerPileKind.value) return ''
  const isNextDraw = playerPileKind.value === 'deck'
    ? groupIndex === 0
    : groupIndex === groups.value.length - 1
  return isNextDraw ? t('pile.nextDraw') : t('pile.futureDraw')
}

const usesRowLabels = computed(() => playerPileKind.value !== null)

const isPlayerCardsInPlay = computed(() => state.viewPile === 'player_cards_in_play')

function playerCardActionAvailable(index: number, cardId: string): boolean {
  return playerCardEffectConfirmationAvailable(index, cardId)
    || playerCardInPlayActions.value.some(action => action.cardIndex === index && action.cardId === cardId)
}

function playerCardEffectConfirmationAvailable(index: number, cardId: string): boolean {
  const decision = state.game?.pendingDecision
  return isPlayerCardsInPlay.value
    && decision?.kind === 'confirm_player_card_effect'
    && decision.playerId === displayPlayer.value?.id
    && decision.cardIndex === index
    && decision.cardId === cardId
}

function cardIndexInPile(groupIndex: number, cardIndex: number): number {
  const visibleIndex = groups.value.slice(0, groupIndex).reduce((total, group) => total + group.length, 0) + cardIndex
  return isPlayerCardsInPlay.value
    ? playerCardEntries.value[visibleIndex]?.cardIndex ?? visibleIndex
    : visibleIndex
}

function selectPileCard(groupIndex: number, cardIndex: number) {
  const index = cardIndexInPile(groupIndex, cardIndex)
  if (state.viewPile === 'discard') {
    const action = recallActions.value.find(candidate => candidate.discardIndex === index)
    if (!action || !displayPlayer.value) return
    activateRecall(index, displayPlayer.value.id)
    return
  }
  if (!isPlayerCardsInPlay.value) return
  const cardId = cards.value[index]
  if (cardId && playerCardEffectConfirmationAvailable(index, cardId)) {
    closePile()
    resolveDecision({ kind: 'confirm_player_card_effect', accepted: true })
    return
  }
  if (!cardId || !playerCardActionAvailable(index, cardId)) return
  closePile()
  activatePlayerCardInPlayAction(index)
}

function recallActionAvailable(index: number, cardId: string): boolean {
  return recallActions.value.some(action => action.discardIndex === index && action.cardId === cardId)
}

function isFaceVisible(cardId: string, index: number): boolean {
  if (isTrinketDeck.value) return state.game ? isTrinketDeckCardRevealed(state.game, index) : false
  if (isCorruptionDeck.value) return state.game ? isCorruptionDeckCardRevealed(state.game, index) : false
  if (state.viewPile === 'nemesis_specific') {
    const cardVisibility = getNemesisPresentation(state.game?.nemesis.type ?? '').specificDeck.cardVisibility
    if (cardVisibility === 'all_face_up') return true
    if (cardVisibility === 'per_instance') {
      return state.game ? isNemesisSpecificDeckCardRevealed(state.game, index) : false
    }
  }
  if (state.viewPile === 'nemesis_deck') return state.game ? isNemesisDeckCardRevealed(state.game, index) : false
  if (state.viewPile === 'deck') {
    return state.game && displayPlayer.value
      ? isPlayerDeckCardRevealed(state.game, displayPlayer.value.id, index)
      : false
  }
  if (isSpecificDeck.value) {
    return state.game && displayPlayer.value
      ? isSpecificDeckCardRevealed(state.game, displayPlayer.value.id, index)
      : false
  }
  return !isNemesisFaceDown.value
}

function cardBackImage(cardId: string): string | undefined {
  if (state.viewPile === 'deck' || state.viewPile === 'discard') return playerDeckCardBackUrl(cardId)
  return faceDownBackImage.value
}

function cardBackImageAlt(cardId: string): string {
  return cardBackImage(cardId) === trinketDeckBackUrl()
    ? t('piles.trinketDeckBack')
    : t('pile.cardBack', { title: title.value })
}

function specificCardImage(cardId: string): string | undefined {
  const formSide = isQuFormDeck.value
    ? quFormPreviewSide.value ?? displayPlayer.value?.mageFormSide
    : displayPlayer.value?.mageFormSide
  return specificDeckCardImageUrl(
    displayPlayer.value?.mageType ?? '', cardId, formSide,
  )
}

function specificCardDisplayImage(cardId: string): string | undefined {
  const image = specificCardImage(cardId)
  if (image && image !== cardImageUrl(cardId)) return image
  return cardThumbUrl(cardId) ?? image
}

function specificCardImageAlt(cardId: string): string {
  if (isQuFormDeck.value && cardId === 'qus_form_card') {
    const formSide = quFormPreviewSide.value ?? displayPlayer.value?.mageFormSide ?? 'giver'
    return t('inspector.quForm', {
      name: displayCardName(cardId),
      side: formSide === 'taker' ? t('common.form.taker') : t('common.form.giver'),
    })
  }
  return displayCardName(cardId)
}

function flipQuFormPreview() {
  const currentSide = quFormPreviewSide.value ?? displayPlayer.value?.mageFormSide ?? 'giver'
  quFormPreviewSide.value = currentSide === 'giver' ? 'taker' : 'giver'
}

</script>

<template>
  <ModalBase
    v-if="state.viewPile"
    overlay-class="pile-viewer-overlay"
    v-model:panel-ref="modalEl"
    :panel-class="['pile-modal', 'draggable-modal', {
      'pile-modal-with-labels': usesRowLabels,
      'qu-form-pile-modal': isQuFormDeck,
      'pile-modal-trinket': isTrinketDeck,
    }]"
    :panel-style="{ ...modalStyle, '--pile-columns': columns }"
    :dragging="dragging"
    @overlay-click="closePile"
    @panel-pointerdown="startDrag"
  >
      <ModalCloseButton :label="t('pile.close')" @close="closePile" />
      <h3>
        {{ title }}
        <span v-if="orderLabel" class="muted">{{ orderLabel }}</span>
      </h3>
      <p v-if="recallActions.length > 0" class="recall-pile-hint">{{ t('pile.recallHint') }}</p>
      <div v-if="cards.length === 0" class="empty">{{ t('pile.empty') }}</div>
      <div v-else class="pile-rows">
        <div
          v-for="(group, gi) in groups"
          :key="gi"
          class="pile-row"
          :class="{
            'pile-row-labeled': usesRowLabels,
            'qu-form-pile-row': isQuFormDeck,
          }"
        >
          <span v-if="usesRowLabels" class="pile-row-label">{{ rowLabel(gi) }}</span>
          <template v-for="(cid, i) in group" :key="cid + i">
          <CardHoverPreview v-if="isFaceVisible(cid, cardIndexInPile(gi, i))" :card-id="cid" :image-url="isSpecificDeck ? specificCardDisplayImage(cid) : undefined" :image-alt="specificCardImageAlt(cid)">
            <button
              v-if="isQuFormDeck && cid === 'qus_form_card'"
              type="button"
              class="mage-modal-flip-scene qu-form-pile-flip-scene"
              :aria-label="t('inspector.flipCard', { name: specificCardImageAlt(cid) })"
              @click.stop="flipQuFormPreview"
            >
              <span class="mage-modal-flip-card" :class="{ flipped: isQuFormPreviewFlipped }">
                <img
                  class="mage-modal-image mage-modal-face"
                  :src="specificDeckCardImageUrl('qu', cid, 'giver')"
                  :alt="t('inspector.quForm', { name: displayCardName(cid), side: t('common.form.giver') })"
                  draggable="false"
                />
                <img
                  class="mage-modal-image mage-modal-face mage-modal-face--back"
                  :src="specificDeckCardImageUrl('qu', cid, 'taker')"
                  :alt="t('inspector.quForm', { name: displayCardName(cid), side: t('common.form.taker') })"
                  draggable="false"
                />
              </span>
            </button>
            <CardSurface
              v-else
              base-class="pile-card"
              :size="getCard(cid).type === 'mage_form' ? 'large' : 'pile'"
              :card-id="cid"
              :image-url="isSpecificDeck ? specificCardDisplayImage(cid) : undefined"
              :image-alt="specificCardImageAlt(cid)"
              :class="{
                'pile-card-image': cardImageUrl(cid),
                'qu-form-pile-card': getCard(cid).type === 'mage_form',
                'player-card-in-play-choice': isPlayerCardsInPlay,
                'player-card-in-play-action': isPlayerCardsInPlay && playerCardActionAvailable(cardIndexInPile(gi, i), cid),
                'player-card-in-play-disabled': isPlayerCardsInPlay && !playerCardActionAvailable(cardIndexInPile(gi, i), cid),
                'recall-card-action': recallActionAvailable(cardIndexInPile(gi, i), cid),
                'game-highlight': (isPlayerCardsInPlay && playerCardActionAvailable(cardIndexInPile(gi, i), cid)) || playerCardEffectConfirmationAvailable(cardIndexInPile(gi, i), cid) || recallActionAvailable(cardIndexInPile(gi, i), cid),
                'game-highlight--available': isPlayerCardsInPlay && playerCardActionAvailable(cardIndexInPile(gi, i), cid) && !playerCardEffectConfirmationAvailable(cardIndexInPile(gi, i), cid),
                'game-highlight--required': playerCardEffectConfirmationAvailable(cardIndexInPile(gi, i), cid),
                'game-highlight--recall': recallActionAvailable(cardIndexInPile(gi, i), cid),
                'player-card-hover-feedback': (isPlayerCardsInPlay && playerCardActionAvailable(cardIndexInPile(gi, i), cid)) || playerCardEffectConfirmationAvailable(cardIndexInPile(gi, i), cid) || recallActionAvailable(cardIndexInPile(gi, i), cid),
              }"
              @click="selectPileCard(gi, i)"
            />
          </CardHoverPreview>
          <CardHoverPreview
            v-else
            :image-url="cardBackImage(cid)"
            :image-alt="cardBackImageAlt(cid)"
          >
            <CardSurface
              base-class="pile-card"
              size="pile"
              class="pile-card-image pile-unknown-card"
              :image-url="cardBackImage(cid)"
              :image-alt="cardBackImageAlt(cid)"
            >
              <span v-if="!cardBackImage(cid)">{{ t('pile.unknown') }}</span>
            </CardSurface>
          </CardHoverPreview>
          </template>
        </div>
      </div>
  </ModalBase>
</template>
