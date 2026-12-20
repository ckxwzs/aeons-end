<script setup lang="ts">
import type { PlayerTargetRef } from '@engine/types'
import { useI18n } from '../i18n'

const { t } = useI18n()

export interface PlayerDiscardChoiceItem {
  target: PlayerTargetRef
  mageName: string
  handCount: number
  tokenUrl?: string
}

export interface PlayerDiscardActionSummary {
  minAmount: number
  maxAmount: number
  drawAmount: number
}

const props = defineProps<{
  choices: PlayerDiscardChoiceItem[]
  action: PlayerDiscardActionSummary
}>()

const emit = defineEmits<{ select: [target: PlayerTargetRef] }>()

function discardText(): string {
  const { minAmount, maxAmount } = props.action
  const amountText = minAmount === maxAmount
    ? maxAmount === 1 ? t('discard.oneCard') : t('discard.manyCards', { count: maxAmount })
    : minAmount === 0
      ? t('discard.upToCards', { count: maxAmount })
      : t('discard.rangeCards', { min: minAmount, max: maxAmount })
  return t('discard.discard', { amount: amountText })
}

function actionText(): string {
  const discard = discardText()
  const drawAmount = Math.max(0, props.action.drawAmount)
  if (drawAmount === 0) return t('discard.actionOnly', { discard })
  const draw = drawAmount === 1 ? t('discard.drawOne') : t('discard.drawMany', { count: drawAmount })
  return t('discard.andDraw', { discard, draw })
}

function accessibleLabel(choice: PlayerDiscardChoiceItem): string {
  return t('discard.chooseAria', { name: choice.mageName, count: choice.handCount })
}
</script>

<template>
  <div class="player-discard-choice" data-ui-component="Decision.PlayerDiscardChoice">
    <p class="decision-hint player-discard-summary">{{ actionText() }}</p>
    <div class="decision-options discard-player-targets">
      <button
        v-for="choice in choices"
        :key="choice.target.playerId"
        class="char-btn discard-target-choice"
        :aria-label="accessibleLabel(choice)"
        @click="emit('select', choice.target)"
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
        <span class="chand">{{ t('controls.hand') }} <strong>{{ choice.handCount }}</strong></span>
      </button>
    </div>
  </div>
</template>
