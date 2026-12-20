<script setup lang="ts">
import { computed, ref } from 'vue'
import BattleBoard from './battle-board/BattleBoard.vue'
import OnlineBoardMotion from './OnlineBoardMotion.vue'
import type { BoardSnapshot, OnlineAction } from './battle-board/types'
import { createOnlineBattleAdapter } from '../game/battle-board/online-adapter'

const props = defineProps<{
  snapshot: BoardSnapshot
  disabled: boolean
}>()

const emit = defineEmits<{ (event: 'act', command: OnlineAction): void }>()

const stage = ref<HTMLElement | null>(null)

const adapter = computed(() => createOnlineBattleAdapter(
  props.snapshot,
  props.disabled,
  (command) => emit('act', command),
))
</script>

<template>
  <div ref="stage" class="online-board-stage">
    <BattleBoard :adapter="adapter" />
    <OnlineBoardMotion :snapshot="snapshot" :stage="stage" />
  </div>
</template>

<style scoped>
.online-board-stage {
  display: contents;
}
</style>
