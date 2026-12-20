<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '../i18n'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  selectedCount: number
  min: number
  max: number
  allowSkip?: boolean
  confirmSelection?: boolean
}>(), {
  allowSkip: false,
  confirmSelection: true,
})

const emit = defineEmits<{
  confirm: []
  skip: []
}>()

const canConfirm = computed(() =>
  props.selectedCount >= props.min
  && props.selectedCount <= props.max
  && !(props.allowSkip && props.selectedCount === 0))
</script>

<template>
  <div class="decision-footer prepped-spell-choice-footer">
    <span v-if="confirmSelection" class="stat">{{ t('decision.selected', { count: selectedCount, max }) }}</span>
    <div class="prepped-spell-choice-actions">
      <button v-if="allowSkip" class="btn" type="button" @click="emit('skip')">{{ t('common.skip') }}</button>
      <button v-if="confirmSelection" class="btn primary" type="button" :disabled="!canConfirm" @click="emit('confirm')">{{ t('common.confirm') }}</button>
    </div>
  </div>
</template>

<style scoped>
.prepped-spell-choice-actions { display: flex; gap: 8px; }
</style>
