<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '../i18n'

const props = defineProps<{
  name: string
  canMoveEarlier: boolean
  canMoveLater: boolean
}>()

const emit = defineEmits<{
  earlier: []
  later: []
}>()

const { t } = useI18n()
const earlierLabel = computed(() => t('touch.earlier', { name: props.name }))
const laterLabel = computed(() => t('touch.later', { name: props.name }))
</script>

<template>
  <div class="touch-reorder-controls">
    <button
      type="button"
      class="touch-reorder-step"
      :disabled="!props.canMoveEarlier"
      :aria-label="earlierLabel"
      :title="earlierLabel"
      @click="emit('earlier')"
    >
      <span aria-hidden="true">←</span>
    </button>
    <span class="touch-reorder-name">{{ props.name }}</span>
    <button
      type="button"
      class="touch-reorder-step"
      :disabled="!props.canMoveLater"
      :aria-label="laterLabel"
      :title="laterLabel"
      @click="emit('later')"
    >
      <span aria-hidden="true">→</span>
    </button>
  </div>
</template>

<style scoped>
.touch-reorder-controls {
  display: none;
  align-items: center;
  justify-content: center;
  gap: 10px;
  max-width: 100%;
  margin: 8px auto 0;
}
.touch-reorder-step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0 12px;
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-control);
  background: var(--panel-raised);
  color: var(--text);
  font: inherit;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
}
.touch-reorder-step:disabled {
  opacity: .4;
  cursor: default;
}
.touch-reorder-name {
  min-width: 0;
  max-width: min(46vw, 220px);
  overflow: hidden;
  color: var(--muted);
  font-size: var(--font-size-small);
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (pointer: coarse), (max-width: 700px) {
  .touch-reorder-controls {
    display: flex;
  }
}
</style>
