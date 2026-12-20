<script setup lang="ts">
import type { BreachState } from '@engine/types'
import LocalBreachCard from './battle-board/LocalBreachCard.vue'
import type { BreachDisplayBindings } from '../game/battle-board/use-local-breach'

const props = defineProps<{
  ownerId: string
  breaches: BreachState[]
  cardInstanceIdsByBreach: Record<number, { spells: string[]; attachedRelic?: string }>
  canActMain: boolean
  hasPendingDecision: boolean
  draggingSpell: boolean
  draggedSpellId: string | null
  draggedConjuredCard: boolean
  ui: BreachDisplayBindings
}>()

const emit = defineEmits<{
  'click-breach': [breach: BreachState]
  'click-focus': [breach: BreachState]
  'open-breach': [breachIndex: number]
  'click-spell': [breach: BreachState, spellIndex: number]
  'confirm-divided-damage': []
}>()
</script>

<template>
  <div class="breaches">
    <LocalBreachCard
      v-for="breach in breaches"
      :key="breach.index"
      :breach="breach"
      :owner-id="ownerId"
      :card-instance-ids-by-breach="cardInstanceIdsByBreach"
      :can-act-main="canActMain"
      :has-pending-decision="hasPendingDecision"
      :dragging-spell="draggingSpell"
      :dragged-spell-id="draggedSpellId"
      :dragged-conjured-card="draggedConjuredCard"
      :ui="ui"
      @click-breach="emit('click-breach', $event)"
      @click-focus="emit('click-focus', $event)"
      @open-breach="emit('open-breach', $event)"
      @click-spell="(breach: BreachState, spellIndex: number) => emit('click-spell', breach, spellIndex)"
      @confirm-divided-damage="emit('confirm-divided-damage')"
    />
  </div>
</template>
