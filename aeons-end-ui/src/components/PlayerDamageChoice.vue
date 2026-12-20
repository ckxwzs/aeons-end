<script setup lang="ts">
import { computed } from 'vue'
import type { PlayerTargetRef } from '@engine/types'
import { useI18n } from '../i18n'

const { t } = useI18n()

export interface PlayerDamageChoiceItem {
  target: PlayerTargetRef
  mageName: string
  hp: number | null
  tokenUrl?: string
  damage: number | null
}

const props = defineProps<{
  choices: PlayerDamageChoiceItem[]
  allocation?: { total: number; remaining: number }
}>()
const emit = defineEmits<{
  select: [target: PlayerTargetRef]
  allocate: [target: PlayerTargetRef]
  remove: [target: PlayerTargetRef]
  confirm: []
}>()

const summary = computed(() => {
  if (props.allocation) {
    const assigned = props.allocation.total - props.allocation.remaining
    return {
      amount: t('damage.amount', { amount: props.allocation.total }),
      detail: t('damage.allocatedDetail', { assigned, total: props.allocation.total }),
    }
  }

  const amounts = props.choices
    .map(choice => choice.damage)
    .filter((amount): amount is number => amount !== null)
  if (amounts.length === 0) {
    return { amount: '', detail: t('damage.hoverPreview') }
  }

  const unique = [...new Set(amounts)]
  if (unique.length === 1) {
    return { amount: t('damage.amount', { amount: unique[0] }), detail: t('damage.willBeDealtHover') }
  }

  return {
    amount: t('damage.amount', { amount: `${Math.min(...unique)}–${Math.max(...unique)}` }),
    detail: t('damage.willBeDealtRange'),
  }
})

function accessibleLabel(choice: PlayerDamageChoiceItem): string {
  const hp = choice.hp === null ? '' : t('damage.hpSuffix', { hp: choice.hp })
  if (props.allocation) {
    return t('damage.assignAria', { name: choice.mageName, hp, assigned: choice.damage ?? 0 })
  }
  const damage = choice.damage === null ? '' : t('damage.sufferSuffix', { damage: choice.damage })
  return t('decision.attack', { name: choice.mageName }) + hp + damage
}
</script>

<template>
  <div class="player-damage-choice" data-ui-component="Decision.PlayerDamageChoice">
    <p class="decision-hint damage-choice-summary">
      <template v-if="summary.amount">
        <strong class="damage-choice-amount">{{ summary.amount }}</strong><span class="damage-choice-detail">{{ summary.detail }}</span>
      </template>
      <template v-else>{{ summary.detail }}</template>
    </p>
    <div class="decision-options damage-player-targets">
      <div
        v-for="choice in choices"
        :key="choice.target.playerId"
        class="damage-target-cell"
      >
        <button
          class="char-btn player-target-option damage-target-choice"
          :class="{ 'damage-allocation-choice': allocation, 'has-assigned-damage': allocation && (choice.damage ?? 0) > 0 }"
          :aria-label="accessibleLabel(choice)"
          :title="allocation ? t('damage.allocateTitle') : undefined"
          @click="allocation
            ? (allocation.remaining > 0 && emit('allocate', choice.target))
            : emit('select', choice.target)"
          @contextmenu.prevent="allocation && (choice.damage ?? 0) > 0 && emit('remove', choice.target)"
        >
          <img
            v-if="choice.tokenUrl"
            class="char-turn-token"
            :src="choice.tokenUrl"
            alt=""
            aria-hidden="true"
            draggable="false"
          />
          <span class="cn">{{ choice.mageName }}</span>
          <span v-if="choice.hp !== null" class="chp">{{ t('controls.hp') }} <strong>{{ choice.hp }}</strong></span>
          <span
            v-if="choice.damage !== null && (!allocation || choice.damage > 0)"
            class="damage-choice-loss"
            :class="{ 'damage-choice-assigned': allocation }"
            aria-hidden="true"
          >−{{ choice.damage }}</span>
        </button>
        <button
          v-if="allocation && (choice.damage ?? 0) > 0"
          type="button"
          class="touch-remove-damage"
          data-touch-remove-damage
          :data-remove-damage-target="choice.target.playerId"
          :aria-label="t('touch.removeDamage', { name: choice.mageName })"
          @click.stop="emit('remove', choice.target)"
          @contextmenu.prevent.stop
        >−</button>
      </div>
    </div>
    <div v-if="allocation" class="decision-footer">
      <span class="stat">{{ t('damage.assigned', { assigned: allocation.total - allocation.remaining, total: allocation.total }) }}</span>
      <button class="btn primary" type="button" :disabled="allocation.remaining > 0" @click="emit('confirm')">{{ t('common.confirm') }}</button>
    </div>
  </div>
</template>

<style scoped>
.damage-target-cell {
  display: flex;
  align-items: center;
  gap: 6px;
}
.touch-remove-damage {
  display: none;
}
@media (hover: none), (pointer: coarse), (max-width: 840px) {
  .touch-remove-damage {
    display: inline-grid;
    place-items: center;
    flex: 0 0 auto;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border: 2px solid #fff;
    border-radius: 999px;
    background: #c9363e;
    color: #fff;
    font: inherit;
    font-size: 22px;
    font-weight: 900;
    line-height: 1;
    cursor: pointer;
    touch-action: manipulation;
  }
  .touch-remove-damage:active {
    filter: brightness(.85);
  }
}
</style>
