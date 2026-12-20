<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useGame } from '../game/useGame'
import { useI18n } from '../i18n'
import { logEntryText } from '../i18n/log'

const { t } = useI18n()
const { state } = useGame()
const collapsed = ref(true)
const box = ref<HTMLElement | null>(null)

watch([collapsed, () => state.log.length], async ([isCollapsed]) => {
  if (isCollapsed) return
  await nextTick()
  if (box.value) box.value.scrollTop = box.value.scrollHeight
})
</script>

<template>
  <div class="panel log-panel" :class="{ collapsed }">
    <button class="log-toggle" :aria-expanded="!collapsed" :aria-label="t('log.toggle')" @click="collapsed = !collapsed">
      <span class="log-arrow">{{ collapsed ? '◀' : '▶' }}</span>
      <span class="panel-title">{{ t('log.title') }}</span>
    </button>
    <div v-if="!collapsed" ref="box" class="log">
      <div v-for="e in state.log" :key="e.id" :class="e.kind">{{ logEntryText(e) }}</div>
    </div>
  </div>
</template>
