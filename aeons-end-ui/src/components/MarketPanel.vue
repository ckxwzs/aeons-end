<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '../i18n'
import { displayCardName } from '../i18n/display'
import { cardImageUrl, cardThumbUrl } from '../card-images'
import { inspecting } from '../game/touch-preview'
import CardHoverPreview from './CardHoverPreview.vue'
import {
  useBoardText,
  type BoardActionEntry,
  type BoardMarketCell,
  type BoardMarketSetCard,
  type BoardZoomTarget,
} from './battle-board/types'

const props = withDefaults(defineProps<{
  cells: BoardMarketCell[]
  disabled: boolean
  online?: boolean
}>(), {
  online: false,
})

const emit = defineEmits<{
  (event: 'act', entry: BoardActionEntry): void
  (event: 'zoom', target: BoardZoomTarget): void
  (event: 'set-card', card: BoardMarketSetCard): void
}>()

const { t, locale } = useI18n()
const bt = useBoardText()

const cells = computed(() => props.cells)

function cardThumb(cardId: string): string | undefined {
  return cardThumbUrl(cardId) ?? cardImageUrl(cardId)
}

function cardName(cardId: string | undefined): string {
  if (!cardId) return t('online.unknownCard')
  try {
    return displayCardName(cardId, locale.value) || t('online.unknownCard')
  } catch {
    return t('online.unknownCard')
  }
}

function hitEntry(cell: BoardMarketCell): BoardActionEntry | undefined {
  return cell.decideEntry ?? cell.buyEntry
}

function hitAction(cell: BoardMarketCell): string | undefined {
  return hitEntry(cell)?.type
}

function hasFace(cell: BoardMarketCell): boolean {
  return Boolean(cell.cardId) && (cell.displayRemaining > 0 || cell.decisionChoice)
}

function hasVisibleCell(cell: BoardMarketCell): boolean {
  return hasFace(cell) || cell.setCards.length > 0 || Boolean(cell.decisionChoice)
}

function isCellDisabled(cell: BoardMarketCell): boolean {
  if (inspecting.value) return false
  return props.disabled || !hitEntry(cell)
}

function onPileClick(cell: BoardMarketCell) {
  if (inspecting.value) return
  const entry = hitEntry(cell)
  if (entry) emit('act', entry)
}

function onPileContextMenu(event: MouseEvent, cell: BoardMarketCell) {
  event.preventDefault()
  if (inspecting.value || props.disabled) return
  if (cell.decisionChoice || cell.decideEntry) return
  if (cell.developEntry) emit('act', cell.developEntry)
}

function onZoom(cell: BoardMarketCell) {
  if (!cell.cardId) return
  const name = cardName(cell.cardId)
  emit('zoom', { cardId: cell.cardId, alt: name, title: name })
}

function onSetCardClick(event: MouseEvent, card: BoardMarketSetCard) {
  if (!card.actionAvailable) return
  event.stopPropagation()
  emit('set-card', card)
}
</script>

<template>
  <div
    class="panel battle-market-panel"
    :class="online ? 'ob-panel ob-market' : 'market-col'"
    :aria-label="t(online ? 'online.market' : 'market.title')"
    :data-online-market="online ? '' : undefined"
    data-battle-market
  >
    <div class="panel-title" :class="{ 'ob-panel__title': online }">
      {{ t(online ? 'online.market' : 'market.title') }}
    </div>
    <div class="market-grid" :class="{ 'ob-market-grid': online }">
      <div
        v-for="cell in cells"
        :key="`${cell.pileIndex}-${cell.cardId ?? 'empty'}-${online ? 'online' : 'local'}`"
        class="pile"
        :class="[
          online ? 'ob-pile' : '',
          {
            'ob-pile--empty': online && !hasVisibleCell(cell),
            'is-empty': online && !(cell.remaining > 0),
            'is-buyable': Boolean(cell.buyEntry),
            'is-deciding': Boolean(cell.decideEntry),
            'pile-empty': !online && !hasVisibleCell(cell),
            'has-set-card': cell.setCards.length > 0,
            'can-buy': Boolean(cell.buyEntry) && !cell.decisionChoice,
            'decision-market-choice': cell.decisionChoice,
            'decision-market-choice-required': cell.decisionChoice && cell.decisionRequired,
            'develop-action-available': cell.canDevelop,
            'game-highlight': Boolean(cell.buyEntry) || cell.canDevelop || cell.decisionChoice,
            'game-highlight--available': Boolean(cell.buyEntry) || cell.canDevelop,
            'game-highlight--choice': cell.decisionChoice && !cell.decisionRequired,
            'game-highlight--required': cell.decisionChoice && cell.decisionRequired,
            'player-card-hover-feedback': Boolean(cell.buyEntry) || cell.canDevelop || cell.decisionChoice,
            'end-turn-attention': cell.endTurnAttention,
          },
        ]"
        :data-online-pile-index="online ? cell.pileIndex : undefined"
        :data-supply-card-id="cell.cardId"
        :data-supply-pile-index="cell.pileIndex"
        data-card-motion-zone="supply"
        :data-card-motion-card-id="cell.cardId"
        data-card-motion-owner-id=""
        :data-card-motion-key="`supply:${cell.pileIndex}`"
        :data-battle-pile-index="cell.pileIndex"
        :data-battle-card-id="cell.cardId"
        :data-battle-action="cell.decisionChoice ? cell.decisionKind : (cell.buyEntry ? 'buy' : undefined)"
        :data-online-action="online ? hitAction(cell) : undefined"
        :data-main-action-id="cell.endTurnAttention ? `market-pile:${cell.pileIndex}` : undefined"
        :aria-disabled="online ? undefined : (inspecting ? undefined : !hitEntry(cell))"
        :aria-hidden="hasVisibleCell(cell) ? undefined : 'true'"
        @click="onPileClick(cell)"
        @contextmenu="onPileContextMenu($event, cell)"
      >
        <template v-if="hasVisibleCell(cell)">
          <CardHoverPreview
            v-if="hasFace(cell) && cell.cardId"
            :card-id="cell.cardId"
            :preview-width="280"
            :preview-height="388.03"
            :preview-delay="200"
          >
            <img
              v-if="cardThumb(cell.cardId)"
              :src="cardThumb(cell.cardId)"
              :alt="cardName(cell.cardId)"
              draggable="false"
            />
            <span v-else class="cname">{{ cardName(cell.cardId) }}</span>
            <span class="remaining ob-pile__count">{{ cell.displayRemaining }}</span>
          </CardHoverPreview>
          <span
            v-if="cell.developCost !== undefined && hasFace(cell)"
            class="develop-cost-badge"
            :class="{ available: cell.canDevelop }"
            :aria-label="t('market.developCost', { cost: cell.developCost })"
          >D {{ cell.developCost }}</span>
          <CardHoverPreview
            v-for="(setCard, setIndex) in cell.setCards"
            :key="`set-${setCard.ownerId}-${setCard.cardId}-${setCard.cardIndex}`"
            :card-id="setCard.cardId"
            :preview-width="280"
            :preview-height="388.03"
            :preview-delay="180"
          >
            <span
              v-if="cardThumb(setCard.cardId)"
              class="market-set-card-overlay"
              data-card-motion-zone="player_cards_in_play"
              :data-card-motion-card-id="setCard.cardId"
              :data-card-motion-owner-id="setCard.ownerId"
              :data-card-motion-key="`in-play-${setCard.ownerId}-${setCard.instanceId ?? setCard.cardIndex}`"
              :data-card-instance-id="setCard.instanceId"
              :class="{
                'market-set-card-overlay-action': setCard.actionAvailable,
                'game-highlight': setCard.actionAvailable,
                'game-highlight--available': setCard.actionAvailable,
                'player-card-hover-feedback': setCard.actionAvailable,
              }"
              :style="{ '--set-card-index': setIndex }"
              @click="onSetCardClick($event, setCard)"
            >
              <img :src="cardThumb(setCard.cardId)" :alt="cardName(setCard.cardId)" draggable="false" />
            </span>
          </CardHoverPreview>
        </template>
        <div v-else-if="online" class="ob-pile__empty">
          <span>{{ cell.cardId ? t('online.emptyPile') : '' }}</span>
        </div>
        <button
          v-if="hasVisibleCell(cell)"
          type="button"
          class="market-pile-hit"
          :class="online ? 'ob-pile__hit' : ''"
          :data-online-action="online ? hitAction(cell) : undefined"
          :data-online-pile-index="online ? cell.pileIndex : undefined"
          :disabled="isCellDisabled(cell)"
          :aria-label="hitEntry(cell)?.label ?? cardName(cell.cardId)"
          :title="hitEntry(cell)?.label ?? cardName(cell.cardId)"
          @click.stop="onPileClick(cell)"
        >
          <span class="ob-visually-hidden">{{ hitEntry(cell)?.label ?? cardName(cell.cardId) }}</span>
        </button>
        <button
          v-if="hasFace(cell) && cell.cardId"
          type="button"
          class="battle-preview-zoom"
          :class="online ? 'ob-card__zoom' : ''"
          :data-online-zoom="online ? '' : undefined"
          data-battle-zoom
          :aria-label="bt('onlineBoard.zoomPreview')"
          :title="bt('onlineBoard.zoomPreview')"
          @click.stop="onZoom(cell)"
        >
          <span aria-hidden="true">⤢</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.market-pile-hit {
  position: absolute;
  inset: 0;
  z-index: 3;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  pointer-events: none;
}
.market-pile-hit.ob-pile__hit {
  pointer-events: auto;
}
.market-pile-hit:disabled {
  cursor: default;
  pointer-events: none;
}
.battle-preview-zoom {
  position: absolute;
  top: 3px;
  right: 3px;
  z-index: 6;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  min-width: 20px;
  min-height: 20px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, .55);
  border-radius: 50%;
  background: rgba(16, 14, 10, .78);
  color: #fff;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
}
</style>
