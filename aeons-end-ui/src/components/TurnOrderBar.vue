<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useGame } from '../game/useGame'
import {
  createTurnOrderLabels,
  turnOrderActorLabel,
  turnOrderActorTokenUrl,
  turnOrderWildLabel,
} from '../game/turn-order-labels'
import { useI18n } from '../i18n'

const { t } = useI18n()
const { state } = useGame()
const game = computed(() => state.game!)
const taken = computed(() => game.value.turnOrderDiscard)
const round = computed(() => game.value.round)
const slotCount = computed(() => Math.max(game.value.scenario.turnOrderDeckSize ?? 6, taken.value.length))
const slots = computed(() => Array.from({ length: slotCount.value }, (_, index) => taken.value[index] ?? null))
const currentIdx = computed(() => taken.value.length - 1)
const playerLabels = computed(() => createTurnOrderLabels(game.value.players))
const actorLabel = (actor: string) => turnOrderActorLabel(actor, playerLabels.value)
const wildLabel = computed(() => turnOrderWildLabel())
const turnOrderRoot = ref<HTMLElement | null>(null)
const arrivalPosition = ref<{ left: number; top: number; width: number; height: number } | null>(null)

watch(() => [state.turnTransitionId, state.turnTransitionActive] as const, async ([transitionId, active]) => {
  if (!active) {
    arrivalPosition.value = null
    return
  }

  arrivalPosition.value = null
  await nextTick()
  // A new turn can begin before Vue flushes the previous transition. Ignore
  // stale geometry so the arrival clone always belongs to the newest token.
  if (!state.turnTransitionActive || state.turnTransitionId !== transitionId) return
  const rect = turnOrderRoot.value?.querySelector<HTMLElement>('.slot.current')?.getBoundingClientRect()
  arrivalPosition.value = rect && rect.width > 0 && rect.height > 0
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : null
}, { flush: 'post' })

function tokenUrl(actor: string | null): string | undefined {
  return turnOrderActorTokenUrl(actor, game.value.players)
}
</script>

<template>
  <div ref="turnOrderRoot" class="turn-order-cards">
    <div class="slots">
      <div
        v-for="(slot, index) in slots" :key="index"
        class="slot"
        :class="{
          current: index === currentIdx,
          hidden: !slot,
          wild: slot === 'wild',
          arriving: state.turnTransitionActive && index === currentIdx,
        }"
        :data-actor="slot ?? 'unknown'"
        :aria-label="slot ? t('turnOrder.turnAria', { name: actorLabel(slot) }) : t('turnOrder.hidden')"
        :aria-current="slot && index === currentIdx ? 'true' : undefined"
      >
        <img
          v-if="tokenUrl(slot)"
          class="turn-order-token"
          :src="tokenUrl(slot)"
          alt=""
          draggable="false"
        />
        <span v-else aria-hidden="true">?</span>
        <span
          v-if="slot === 'wild' && tokenUrl(slot)"
          class="turn-order-wild-caption"
          aria-hidden="true"
        >{{ wildLabel }}</span>
      </div>
    </div>
    <div class="turn-round">{{ t('turnOrder.round', { round }) }}</div>
    <Teleport to="body">
      <img
        v-if="state.turnTransitionActive && arrivalPosition && tokenUrl(taken[currentIdx] ?? null)"
        :key="state.turnTransitionId"
        class="turn-order-token-arrival"
        :src="tokenUrl(taken[currentIdx] ?? null)"
        :style="{
          left: `${arrivalPosition.left}px`,
          top: `${arrivalPosition.top}px`,
          width: `${arrivalPosition.width}px`,
          height: `${arrivalPosition.height}px`,
        }"
        alt=""
        aria-hidden="true"
        draggable="false"
      />
    </Teleport>
  </div>
</template>

<style scoped>
.turn-order-wild-caption {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
  padding: 0 1px;
  border-radius: 0 0 5px 5px;
  background: rgba(12, 10, 20, .72);
  color: #fff;
  font-size: max(7px, calc(var(--info-turn-token-size, 36px) * .2));
  font-weight: 700;
  line-height: 1.35;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}
</style>
