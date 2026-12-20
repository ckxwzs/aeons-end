<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  kind: 'nemesis' | 'gravehold'
  label: string
  hp: number
  maxHp: number
  ratio?: number
  showMax?: boolean
  damageTarget?: string
}>(), {
  showMax: true,
})

const width = computed(() => {
  const ratio = props.ratio ?? (props.maxHp > 0 ? props.hp / props.maxHp : 0)
  return `${Math.max(0, Math.min(1, ratio)) * 100}%`
})
</script>

<template>
  <div class="hp-block" data-nemesis-hp-track :data-damage-target="damageTarget">
    <span class="hp-name">{{ label }}</span>
    <div class="hpbar" :class="kind"><i :style="{ width }" /></div>
    <span class="hp-num"><b>{{ hp }}</b><template v-if="showMax">/{{ maxHp }}</template></span>
  </div>
</template>
