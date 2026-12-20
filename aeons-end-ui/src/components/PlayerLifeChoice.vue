<script setup lang="ts">
import type { LifeTargetRef } from '@engine/types'
import { useI18n } from '../i18n'

export interface PlayerLifeChoiceItem {
  target: Extract<LifeTargetRef, { kind: 'player' }>
  mageName: string
  hp: number | null
  tokenUrl?: string
  amount: number
}

defineProps<{
  choices: PlayerLifeChoiceItem[]
}>()

const { t } = useI18n()

const emit = defineEmits<{ select: [target: Extract<LifeTargetRef, { kind: 'player' }>] }>()

function accessibleLabel(choice: PlayerLifeChoiceItem): string {
  const hp = choice.hp === null ? '' : t('life.hp', { hp: choice.hp })
  return t('life.heal', { name: choice.mageName, hp, amount: choice.amount })
}
</script>

<template>
  <div class="player-life-choice" data-ui-component="Decision.PlayerLifeChoice">
    <p class="decision-hint life-choice-summary">
      <strong class="life-choice-amount">{{ t('life.amount', { amount: choices[0]?.amount ?? 0 }) }}</strong>
      <span>{{ t('life.preview') }}</span>
    </p>
    <div class="decision-options life-player-targets">
      <button
        v-for="choice in choices"
        :key="choice.target.playerId"
        class="char-btn player-target-option damage-target-choice life-target-choice"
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
        <span v-if="choice.hp !== null" class="chp">{{ t('controls.hp') }} <strong>{{ choice.hp }}</strong></span>
        <span class="life-choice-gain" aria-hidden="true">+{{ choice.amount }}</span>
      </button>
    </div>
  </div>
</template>
