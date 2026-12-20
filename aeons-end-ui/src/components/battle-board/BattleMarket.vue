<script setup lang="ts">
import { computed } from 'vue'
import MarketPanel from '../MarketPanel.vue'
import type {
  BoardActionEntry,
  BoardMarketCell,
  BoardMarketSetCard,
  BoardMarketView,
  BoardZoomTarget,
  OnlineSupplyPile,
} from './types'

const props = withDefaults(defineProps<{
  supply: OnlineSupplyPile[]
  buyEntries: Record<number, BoardActionEntry>
  decideEntries: Record<number, BoardActionEntry>
  developEntries?: Record<number, BoardActionEntry>
  market?: BoardMarketView
  disabled: boolean
  online?: boolean
}>(), {
  developEntries: () => ({}),
  market: undefined,
  online: false,
})

const emit = defineEmits<{
  (event: 'act', entry: BoardActionEntry): void
  (event: 'zoom', target: BoardZoomTarget): void
  (event: 'set-card', card: BoardMarketSetCard): void
}>()

const cells = computed<BoardMarketCell[]>(() => {
  const rich = props.market
  const richPiles = rich?.piles ?? []
  const total = Math.max(9, richPiles.length, props.supply.length)
  return Array.from({ length: total }, (_, pileIndex) => {
    const richPile = richPiles.find(pile => pile.pileIndex === pileIndex) ?? richPiles[pileIndex]
    const supplyPile = props.supply[pileIndex]
    const cardId = richPile?.cardId ?? supplyPile?.cardId
    const remaining = richPile?.remaining ?? supplyPile?.remaining ?? 0
    const buyEntry = props.buyEntries[pileIndex]
    const decideEntry = props.decideEntries[pileIndex]
    const developEntry = props.developEntries[pileIndex]
    const decisionChoice = richPile?.decisionChoice ?? Boolean(decideEntry)
    const decisionKind = richPile?.decisionKind
      ?? decideEntry?.answerKind
      ?? (decisionChoice ? rich?.decisionKind : undefined)
    return {
      pileIndex,
      cardId,
      remaining,
      displayRemaining: richPile?.displayRemaining ?? richPile?.remaining ?? remaining,
      affordable: richPile?.affordable ?? Boolean(buyEntry),
      developCost: richPile?.developCost,
      canDevelop: richPile?.canDevelop ?? Boolean(developEntry),
      decisionChoice,
      decisionRequired: richPile?.decisionRequired ?? (decisionChoice && Boolean(rich?.requiredChoice)),
      decisionKind,
      endTurnAttention: richPile?.endTurnAttention ?? false,
      motionKey: richPile?.motionKey ?? `supply:${pileIndex}`,
      setCards: richPile?.setCards ?? [],
      buyEntry,
      decideEntry,
      developEntry,
    }
  })
})

function relayAct(entry: BoardActionEntry) {
  emit('act', entry)
}
</script>

<template>
  <MarketPanel
    :cells="cells"
    :disabled="disabled"
    :online="online"
    @act="relayAct"
    @zoom="emit('zoom', $event)"
    @set-card="emit('set-card', $event)"
  />
</template>
