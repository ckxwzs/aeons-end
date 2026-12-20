<script setup lang="ts">
import { computed } from 'vue'
import { toRoman } from '@engine/engine'
import { useI18n } from '../../i18n'
import { useBoardText, type BoardActionEntry } from './types'
import BoardActionButton from './BoardActionButton.vue'

interface BreachActionCosts {
  focus: number
  open: number
}

const props = withDefaults(defineProps<{
  variant?: 'local' | 'online'
  opened: boolean
  focusEntry?: BoardActionEntry
  openEntry?: BoardActionEntry
  disabled?: boolean
  breachIndex?: number
  ownerId?: string
  effectFocus?: boolean
  canActMain?: boolean
  hasPendingDecision?: boolean
  costs?: BreachActionCosts
  isEndTurnActionTarget?: (targetId: string) => boolean
}>(), {
  variant: 'local',
  disabled: false,
  effectFocus: false,
  canActMain: false,
  hasPendingDecision: false,
})

const emit = defineEmits<{
  (event: 'focus'): void
  (event: 'open'): void
  (event: 'act', entry: BoardActionEntry): void
}>()

const { t } = useI18n()
const bt = useBoardText()

const showLocalActions = computed(() =>
  !props.opened && (props.effectFocus || (props.canActMain && !props.hasPendingDecision)))

const focusTargetId = computed(() => `breach-focus:${props.ownerId ?? ''}:${props.breachIndex ?? 0}`)
const openTargetId = computed(() => `breach-open:${props.ownerId ?? ''}:${props.breachIndex ?? 0}`)

function isTarget(targetId: string): boolean {
  return props.isEndTurnActionTarget?.(targetId) ?? false
}

const focusLabel = computed(() => {
  if (props.effectFocus) return t('breach.focus')
  return t('breach.focusCost', { cost: props.costs?.focus ?? 0 })
})

const focusAria = computed(() => {
  const index = toRoman(props.breachIndex ?? 0)
  if (props.effectFocus) return t('breach.focusEffectAria', { index })
  return t('breach.focusAria', { index, cost: props.costs?.focus ?? 0 })
})

const openLabel = computed(() => t('breach.openCost', { cost: props.costs?.open ?? 0 }))
</script>

<template>
  <template v-if="variant === 'local'">
    <div v-if="showLocalActions" class="btns" @click.stop>
      <BoardActionButton
        class="btn small breach-focus-button"
        :class="{
          'effect-focus-target': effectFocus,
          'end-turn-attention': isTarget(focusTargetId),
        }"
        :data-main-action-id="isTarget(focusTargetId) ? focusTargetId : undefined"
        :label="focusLabel"
        :aria-label="focusAria"
        @press="emit('focus')"
        @click.stop
      />
      <BoardActionButton
        v-if="canActMain && !hasPendingDecision"
        class="btn small"
        :class="{ 'end-turn-attention': isTarget(openTargetId) }"
        :data-main-action-id="isTarget(openTargetId) ? openTargetId : undefined"
        :label="openLabel"
        @press="emit('open')"
      />
    </div>
  </template>
  <div v-else-if="focusEntry || openEntry" class="ob-breach__actions">
    <BoardActionButton
      v-if="focusEntry"
      class="btn small ob-chip ob-chip--action"
      action-type="focus"
      :online="true"
      :battle="true"
      :label="bt('onlineBoard.focus')"
      :title="focusEntry.label"
      :aria-label="focusEntry.label"
      :disabled="disabled"
      @press="emit('act', focusEntry)"
    />
    <BoardActionButton
      v-if="openEntry"
      class="btn small ob-chip ob-chip--action"
      action-type="open"
      :online="true"
      :battle="true"
      :label="bt('onlineBoard.open')"
      :title="openEntry.label"
      :aria-label="openEntry.label"
      :disabled="disabled"
      @press="emit('act', openEntry)"
    />
  </div>
</template>
