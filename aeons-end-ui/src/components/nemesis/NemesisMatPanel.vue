<script setup lang="ts">
const props = withDefaults(defineProps<{
  imageUrl?: string
  name: string
  alt: string
  buttonLabel: string
  frameClass?: string
  buttonClass?: string
  fallbackClass?: string
  fill?: boolean
  vulnerable?: boolean
  vulnerableLabel?: string
  assignedDamage?: number
  assignedLabel?: string
  damageTarget?: boolean
  removable?: boolean
  removableTarget?: string
  removeLabel?: string
}>(), {
  assignedDamage: 0,
  fill: false,
  vulnerable: false,
  damageTarget: false,
  removable: false,
})

const emit = defineEmits<{
  activate: []
  cancel: [event: MouseEvent]
  remove: [event: MouseEvent]
  imageLoad: [event: Event]
}>()

function onContextMenu(event: MouseEvent) {
  emit('cancel', event)
}
</script>

<template>
  <div
    class="nemesis-mat-panel"
    :class="[frameClass, { 'nemesis-mat-panel--fill': fill }]"
    data-nemesis-mat-panel
  >
    <button
      v-if="imageUrl"
      type="button"
      class="nemesis-mat-wrap game-highlight"
      :class="[buttonClass, { 'damage-target': damageTarget, 'game-highlight--choice': damageTarget }]"
      :aria-label="buttonLabel"
      @click="emit('activate')"
      @contextmenu="onContextMenu"
    >
      <img
        class="nemesis-mat-image"
        :src="imageUrl"
        :alt="alt"
        draggable="false"
        @load="emit('imageLoad', $event)"
      />
      <span v-if="vulnerable && vulnerableLabel" class="nemesis-card-counter nemesis-vulnerable-badge">
        {{ vulnerableLabel }}
      </span>
      <span
        v-if="assignedDamage > 0"
        class="damage-allocation-badge"
        :aria-label="assignedLabel"
      >−{{ assignedDamage }}</span>
    </button>
    <div v-else class="nemesis-mat-wrap">
      <div class="nemesis-mat-fallback" :class="fallbackClass">{{ name }}</div>
    </div>
    <button
      v-if="removable && assignedDamage > 0"
      type="button"
      class="touch-remove-damage"
      data-touch-remove-damage
      :data-remove-damage-target="removableTarget"
      :aria-label="removeLabel"
      @click="emit('remove', $event)"
      @contextmenu.prevent.stop
    >−</button>
    <slot name="overlay" />
  </div>
</template>

<style scoped>
.nemesis-mat-panel {
  position: relative;
}
.nemesis-mat-panel--fill {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  min-height: 0;
}
.touch-remove-damage { display: none; }
@media (hover: none), (pointer: coarse), (max-width: 840px) {
  .touch-remove-damage {
    display: grid;
    position: absolute;
    top: 44px;
    right: 6px;
    z-index: 6;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border: 2px solid #fff;
    border-radius: 999px;
    background: #c9363e;
    color: #fff;
    font: inherit;
    font-size: 22px;
    font-weight: 900;
    line-height: 1;
    cursor: pointer;
    touch-action: manipulation;
  }
  .touch-remove-damage:active {
    filter: brightness(.85);
  }
}
</style>
