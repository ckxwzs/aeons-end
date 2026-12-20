<script setup lang="ts">
import { useI18n } from '../../i18n'
import BoardActionButton from './BoardActionButton.vue'
import { useBoardText, type BoardActionEntry } from './types'

defineProps<{
  currentTurnName: string
  phaseLabel: string
  entries: BoardActionEntry[]
  disabled: boolean
}>()

const emit = defineEmits<{ (event: 'act', entry: BoardActionEntry): void }>()
const { t } = useI18n()
const bt = useBoardText()
</script>

<template>
  <section class="ob-action-bar" :aria-label="bt('onlineBoard.phaseActions')" data-online-action-bar data-battle-action-bar>
    <div class="ob-action-bar__phase">
      <span class="ob-action-bar__turn">{{ t('online.currentTurn') }}: {{ currentTurnName }}</span>
      <span class="ob-action-bar__phase-name">{{ phaseLabel }}</span>
    </div>
    <p v-if="!entries.length" class="ob-empty ob-empty--tiny">{{ t('online.noActions') }}</p>
    <div v-else class="ob-action-bar__buttons" role="group" :aria-label="t('online.actions')">
      <BoardActionButton
        v-for="entry in entries"
        :key="entry.key"
        class="btn ob-action-btn"
        :primary="entry.type === 'endTurn' || entry.type === 'main'"
        :action-type="entry.type"
        :online="true"
        :battle="true"
        :disabled="disabled"
        :label="entry.label"
        :title="entry.label"
        @press="emit('act', entry)"
      />
    </div>
  </section>
</template>
