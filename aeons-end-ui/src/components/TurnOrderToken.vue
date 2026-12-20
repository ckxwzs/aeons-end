<script setup lang="ts">
import { computed } from 'vue'
import { turnOrderWildLabel } from '../game/turn-order-labels'

const props = withDefaults(defineProps<{
  tokenUrl?: string
  label: string
  hidden?: boolean
  wild?: boolean
  unknown?: boolean
}>(), {
  hidden: false,
  wild: false,
  unknown: false,
})

const wildLabel = computed(() => turnOrderWildLabel())
// Turn-order card labels arrive localized, so a Wild card without explicit kind
// metadata still keeps its identity instead of falling back to a hidden '?'.
const isWild = computed(() => props.wild || props.label === wildLabel.value)
const showImage = computed(() => !!props.tokenUrl && !props.hidden && !props.unknown)
</script>

<template>
  <div
    class="turn-order-token-surface"
    :class="{
      hidden: hidden || (!tokenUrl && !isWild),
      wild: isWild,
      unknown: !hidden && (unknown || (!tokenUrl && !isWild)),
    }"
    role="img"
    :aria-label="label"
    :title="label"
  >
    <img
      v-if="showImage"
      class="turn-order-token-image"
      :src="tokenUrl"
      alt=""
      draggable="false"
    />
    <span v-else-if="!hidden && isWild" class="turn-order-token-wild-text" aria-hidden="true">{{ wildLabel }}</span>
    <span v-else aria-hidden="true">?</span>
    <span
      v-if="showImage && isWild"
      class="turn-order-token-wild-caption"
      aria-hidden="true"
    >{{ wildLabel }}</span>
  </div>
</template>

<style scoped>
.turn-order-token-surface {
  position: relative;
}
.turn-order-token-wild-text {
  padding: 0 4px;
  font-size: .72em;
  line-height: 1.15;
  text-align: center;
}
.turn-order-token-wild-caption {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
  padding: 0 2px;
  border-radius: 0 0 8px 8px;
  background: rgba(12, 10, 20, .72);
  color: #fff;
  font-size: max(9px, .22em);
  font-weight: 700;
  line-height: 1.35;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}
</style>
