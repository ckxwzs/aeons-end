<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { usePointerReorder } from '../game/usePointerReorder'
import TouchReorderControls from './TouchReorderControls.vue'
import TurnOrderToken from './TurnOrderToken.vue'

export interface TurnOrderTokenItem {
  key: string
  label: string
  tokenUrl?: string
  hidden?: boolean
}

const props = withDefaults(defineProps<{
  items: TurnOrderTokenItem[]
  draggableItems?: boolean
  ariaLabel?: string
}>(), {
  draggableItems: false,
  ariaLabel: 'Turn order tokens',
})

const emit = defineEmits<{
  (event: 'reorder', keys: string[]): void
  (event: 'choose', item: TurnOrderTokenItem): void
}>()

const { draggingKey, onPointerDown } = usePointerReorder({
  getKeys: () => props.items.map(item => item.key),
  reorder: keys => emit('reorder', keys),
  enabled: () => props.draggableItems,
})

const activeKey = ref<string | null>(null)

const activeItem = computed(() => props.items.find(item => item.key === activeKey.value) ?? null)
const activeIndex = computed(() => props.items.findIndex(item => item.key === activeKey.value))
const canMoveEarlier = computed(() => activeIndex.value > 0)
const canMoveLater = computed(() => activeIndex.value >= 0 && activeIndex.value < props.items.length - 1)

function moveKey(key: string, offset: number, focusTarget: HTMLElement | null = null): void {
  const keys = props.items.map(item => item.key)
  const from = keys.indexOf(key)
  const to = from + offset
  if (from < 0 || to < 0 || to >= keys.length) return
  const [moved] = keys.splice(from, 1)
  if (!moved) return
  keys.splice(to, 0, moved)
  activeKey.value = key
  emit('reorder', keys)
  if (focusTarget) nextTick(() => focusTarget.focus())
}

function onItemClick(item: TurnOrderTokenItem): void {
  if (!props.draggableItems) {
    emit('choose', item)
    return
  }
  activeKey.value = item.key
}

function onItemKeydown(event: KeyboardEvent, key: string): void {
  if (!props.draggableItems) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const focusTarget = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  moveKey(key, event.key === 'ArrowLeft' ? -1 : 1, focusTarget)
}

function moveActive(offset: number): void {
  if (activeItem.value) moveKey(activeItem.value.key, offset)
}
</script>

<template>
  <TransitionGroup
    name="pointer-sort"
    tag="div"
    class="pointer-sort-row turn-order-token-row"
    :class="{ 'is-dragging': draggingKey !== null }"
    :aria-label="ariaLabel"
  >
    <button
      v-for="item in items"
      :key="item.key"
      type="button"
      class="turn-order-token-choice"
      :class="{
        'pointer-sort-item': draggableItems,
        'is-dragging': draggingKey === item.key,
        'is-reorder-selected': draggableItems && activeKey === item.key,
      }"
      :data-sort-key="draggableItems ? item.key : undefined"
      :aria-label="item.label"
      :aria-pressed="draggableItems ? activeKey === item.key : undefined"
      :aria-keyshortcuts="draggableItems ? 'ArrowLeft ArrowRight' : undefined"
      @click="onItemClick(item)"
      @keydown="onItemKeydown($event, item.key)"
      @pointerdown="onPointerDown($event, item.key)"
    >
      <TurnOrderToken :token-url="item.tokenUrl" :label="item.label" :hidden="item.hidden" />
    </button>
  </TransitionGroup>
  <TouchReorderControls
    v-if="draggableItems && activeItem"
    :name="activeItem.label"
    :can-move-earlier="canMoveEarlier"
    :can-move-later="canMoveLater"
    @earlier="moveActive(-1)"
    @later="moveActive(1)"
  />
</template>

<style scoped>
@media (pointer: coarse), (max-width: 700px) {
  .turn-order-token-choice.is-reorder-selected {
    outline: var(--pixel-border-width) solid var(--accent);
    outline-offset: 2px;
  }
}
</style>
