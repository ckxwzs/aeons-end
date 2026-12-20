<script setup lang="ts">
import HandCardRow from './HandCardRow.vue'
import CardHoverPreview from './CardHoverPreview.vue'
import CardSurface from './CardSurface.vue'
import FaceUpPileCard from './FaceUpPileCard.vue'
import MageBoard from './MageBoard.vue'
import PileCountBadge from './PileCountBadge.vue'
import TokenBadge from './TokenBadge.vue'
import { cardImageUrl, cardThumbUrl } from '../card-images'
import { displayCardName } from '../i18n/display'
import { useI18n } from '../i18n'

const { t } = useI18n()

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
}

interface PlayerInPlayCardDisplay {
  cardId: string
  instanceId?: string
  cardIndex: number
  typeClass: string
  actionAvailable: boolean
  requiredConfirmation: boolean
  endTurnActionAttention: boolean
  powerTokens: number
}

const props = defineProps<{
  playerId: string
  mageType: string
  mageFormSide?: 'giver' | 'taker'
  hasSpecificDeck: boolean
  specificDeckName: string
  specificDeckCards: string[]
  specificDeckCount: number
  specificDeckTopImage?: string
  specificDeckBackImage?: string
  specificDeckTopIsVisible: boolean
  canBuyFirethorn: boolean
  specificDeckActionAttention: boolean
  playerCardsInPlay: PlayerInPlayCardDisplay[]
  deckCount: number
  deckBackImageUrl: string
  deckBackImageAlt: string
  discardCount: number
  discardTopCard: string | null
  discardTopInstanceId?: string
  pendingBoardDiscardArrival: { cardId: string; count: number; instanceId: string; sourceZone: string } | null
  recallAvailable: boolean
  recallActionAttention: boolean
  handCards: HandCardDisplay[]
  conjuredCard: { cardId: string; instanceId?: string; typeClass: string } | null
  canActMain: boolean
  draggingSpell: boolean
  draggedSpellIndex: number | null
  draggingConjuredCard: boolean
}>()

const emit = defineEmits<{
  'click-specific-deck': []
  'open-specific-deck': []
  'click-player-card': [index: number]
  'click-hand-card': [index: number]
  'click-conjured-card': []
  'start-hand-spell-drag': [index: number, event: PointerEvent]
  'start-conjured-spell-drag': [event: PointerEvent]
  'open-deck': []
  'open-discard': []
}>()

function specificDeckDisplayImage(cardId: string): string | undefined {
  const image = props.specificDeckTopImage
  if (image && image !== cardImageUrl(cardId)) return image
  return cardThumbUrl(cardId) ?? image
}

function activateSpecificDeckPrimary(canBuy: boolean) {
  if (canBuy) emit('click-specific-deck')
  else emit('open-specific-deck')
}

</script>

<template>
  <div
    class="hand-row"
    :class="{
      'has-specific-deck': hasSpecificDeck,
      'has-player-cards-in-play': playerCardsInPlay.length > 0,
    }"
  >
    <MageBoard :mage-type="mageType" />
    <div
      v-if="hasSpecificDeck"
      class="deck-pile clickable player-specific-deck-pile game-highlight"
      data-card-flight-source="mage-specific-deck"
      :class="{ 'has-cards': specificDeckCards.length > 0, 'is-empty': specificDeckCards.length === 0, 'end-turn-attention': specificDeckActionAttention }"
      :data-main-action-id="specificDeckActionAttention ? `specific-deck:${playerId}` : undefined"
      :aria-label="canBuyFirethorn ? t('piles.buyFirethorn') : t('piles.openDeck', { name: specificDeckName })"
      :aria-disabled="specificDeckCards.length === 0"
      @click="specificDeckCards.length > 0 && activateSpecificDeckPrimary(canBuyFirethorn)"
    >
      <CardHoverPreview
        v-if="mageType === 'qu' && specificDeckCards.length > 0"
        class="player-specific-deck-preview"
        :card-id="specificDeckCards[0]"
        :image-url="specificDeckTopImage"
        :image-alt="t('inspector.quForm', { name: displayCardName('qus_form_card'), side: mageFormSide === 'taker' ? t('common.form.taker') : t('common.form.giver') })"
      >
        <CardSurface
          base-class="player-pile-card"
          size="pile"
          class="player-specific-deck-face-up"
          :image-url="specificDeckDisplayImage(specificDeckCards[0]!)"
          :image-alt="t('inspector.quForm', { name: displayCardName('qus_form_card'), side: mageFormSide === 'taker' ? t('common.form.taker') : t('common.form.giver') })"
        />
      </CardHoverPreview>
      <FaceUpPileCard
        v-else-if="specificDeckTopIsVisible && specificDeckCards.length > 0"
        :card-id="specificDeckCards[0]!"
        :ariaLabel="canBuyFirethorn ? t('piles.buyFirethorn') : t('piles.openDeck', { name: specificDeckName })"
        :primaryEnabled="true"
        :available="canBuyFirethorn"
        display-class="player-specific-deck-face-up"
        @primary="activateSpecificDeckPrimary(canBuyFirethorn)"
        @inspect="emit('open-specific-deck')"
      />
      <CardSurface
        v-else-if="!specificDeckTopIsVisible && specificDeckCards.length > 0 && specificDeckBackImage"
        base-class="player-pile-card"
        size="pile"
        class="specific-deck-back"
        :image-url="specificDeckBackImage"
        :image-alt="specificDeckName"
      />
      <PileCountBadge :count="specificDeckCount" :label="t('piles.specific')" />
    </div>
    <div v-if="playerCardsInPlay.length > 0" class="player-cards-in-play-pile" :aria-label="t('piles.playerCardsInPlay')">
      <div class="player-card-stack">
        <CardHoverPreview
          v-for="(card, index) in playerCardsInPlay"
          :key="`player-in-play-${card.cardId}-${card.cardIndex}`"
          :card-id="card.cardId"
        >
          <CardSurface
            :card-id="card.cardId"
            size="mini"
            class="player-in-play-card"
            data-card-motion-zone="player_cards_in_play"
            :data-card-motion-card-id="card.cardId"
            :data-card-motion-owner-id="playerId"
            :data-card-motion-key="`in-play-${playerId}-${card.instanceId}`"
            :data-card-instance-id="card.instanceId"
            :class="[card.typeClass, {
              'in-play-action': card.actionAvailable || card.requiredConfirmation,
              'game-highlight': card.actionAvailable || card.requiredConfirmation,
              'game-highlight--available': card.actionAvailable && !card.requiredConfirmation,
              'game-highlight--required': card.requiredConfirmation,
              'end-turn-attention': card.endTurnActionAttention,
            }]"
            :data-main-action-id="card.endTurnActionAttention ? `player-card-in-play:${playerId}:${card.cardIndex}` : undefined"
            :style="{ '--stack-index': index }"
            @click="emit('click-player-card', index)"
          >
            <template #overlay>
              <TokenBadge
                v-if="card.powerTokens > 0"
                :label="t('piles.power')"
                :count="card.powerTokens"
                tone="power"
                placement="card"
              />
            </template>
          </CardSurface>
        </CardHoverPreview>
      </div>
    </div>
    <div
      class="deck-pile clickable player-deck-pile game-highlight"
      :class="{ 'has-cards': deckCount > 0, 'is-empty': deckCount === 0 }"
      data-card-flight-target="deck"
      :aria-disabled="deckCount === 0"
      @click="deckCount > 0 && emit('open-deck')"
    >
      <CardSurface
        v-if="deckCount > 0"
        base-class="player-pile-card"
        size="pile"
        :image-url="deckBackImageUrl"
        :image-alt="deckBackImageAlt"
      />
      <PileCountBadge :count="deckCount" :label="t('piles.deck')" />
    </div>
    <HandCardRow
      :player-id="playerId"
      :hand-cards="handCards"
      :conjured-card="conjuredCard"
      :can-act-main="canActMain"
      :dragging-spell="draggingSpell"
      :dragged-spell-index="draggedSpellIndex"
      :dragging-conjured-card="draggingConjuredCard"
      @click-hand-card="emit('click-hand-card', $event)"
      @click-conjured-card="emit('click-conjured-card')"
      @start-hand-spell-drag="(index, event) => emit('start-hand-spell-drag', index, event)"
      @start-conjured-spell-drag="emit('start-conjured-spell-drag', $event)"
    />
    <div
      class="discard-pile clickable player-discard-pile game-highlight"
      data-card-flight-zone="discard"
      :class="{ 'has-cards': discardCount > 0, 'is-empty': discardCount === 0, 'recall-action-available': recallAvailable, 'end-turn-attention': recallActionAttention }"
      :data-main-action-id="recallActionAttention ? `discard-pile:${playerId}` : undefined"
      :aria-disabled="discardCount === 0"
      @click="discardCount > 0 && emit('open-discard')"
      @contextmenu.prevent="discardCount > 0 && emit('open-discard')"
    >
      <CardHoverPreview v-if="discardTopCard" :card-id="discardTopCard">
        <CardSurface
          base-class="player-pile-card"
          size="pile"
          class="player-discard-top-card"
          :class="recallAvailable ? ['game-highlight', 'game-highlight--recall'] : undefined"
          data-card-flight-target="discard"
          :data-discard-top-card="discardTopCard"
          data-card-motion-zone="discard"
          data-card-motion-from-zones="swap,develop,breach,played,nemesis_card_stack"
          data-card-motion-after-zones="swap"
          :data-card-motion-card-id="discardTopCard"
          :data-card-motion-owner-id="playerId"
          :data-card-motion-key="`discard-${playerId}-top`"
          :data-card-instance-id="discardTopInstanceId"
          :card-id="discardTopCard"
          :image-alt="displayCardName(discardTopCard)"
        />
      </CardHoverPreview>
      <CardSurface
        v-if="pendingBoardDiscardArrival"
        :card-id="pendingBoardDiscardArrival.cardId"
        base-class="player-pile-card"
        size="pile"
        class="player-discard-flight-target"
        data-card-motion-zone="discard"
        :data-card-motion-from-zones="pendingBoardDiscardArrival.sourceZone"
        :data-card-motion-after-zones="pendingBoardDiscardArrival.sourceZone === 'swap' ? 'swap' : undefined"
        :data-card-motion-card-id="pendingBoardDiscardArrival.cardId"
        :data-card-motion-owner-id="playerId"
        :data-card-motion-key="`discard-${playerId}-arrival`"
        :data-card-instance-id="pendingBoardDiscardArrival.instanceId"
      />
      <PileCountBadge :count="discardCount" :label="t('piles.discard')" />
    </div>
  </div>
</template>
