<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  title: string
  text: string
  anchor?: string
  step: number
  total: number
  previousLabel: string
  nextLabel: string
  skipLabel: string
  canAdvance?: boolean
}>(), { anchor: '', canAdvance: true })

const emit = defineEmits<{
  previous: []
  next: []
  skip: []
}>()

const panel = ref<HTMLElement | null>(null)
const position = ref({ left: 16, top: 16 })
let highlighted: Element | null = null
let frame = 0

function clearHighlight() {
  highlighted?.classList.remove('tutorial-coach-target')
  highlighted = null
}

function updatePosition() {
  if (!props.anchor) {
    position.value = { left: 16, top: 16 }
    return
  }
  const target = document.querySelector(props.anchor)
  if (target !== highlighted) {
    clearHighlight()
    highlighted = target
    highlighted?.classList.add('tutorial-coach-target')
  }
  if (!target || !panel.value) return
  const rect = target.getBoundingClientRect()
  const panelRect = panel.value.getBoundingClientRect()
  const margin = 12
  const left = Math.max(margin, Math.min(
    rect.left + rect.width / 2 - panelRect.width / 2,
    window.innerWidth - panelRect.width - margin,
  ))
  const below = rect.bottom + margin
  const top = below + panelRect.height <= window.innerHeight - margin
    ? below
    : Math.max(margin, rect.top - panelRect.height - margin)
  position.value = { left, top }
}

function schedulePosition() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(function follow() {
    updatePosition()
    frame = requestAnimationFrame(follow)
  })
}

watch(() => [props.anchor, props.title, props.text], async () => {
  await nextTick()
  updatePosition()
}, { immediate: true })

watch(() => props.anchor, () => {
  cancelAnimationFrame(frame)
  void nextTick(schedulePosition)
}, { immediate: true })

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  clearHighlight()
})
</script>

<template>
  <Teleport to="body">
    <section
      ref="panel"
      class="tutorial-coach"
      :style="{ left: `${position.left}px`, top: `${position.top}px` }"
      role="region"
      aria-live="polite"
      :aria-label="title"
    >
      <div class="tutorial-coach__meta">{{ step }} / {{ total }}</div>
      <h2>{{ title }}</h2>
      <p>{{ text }}</p>
      <div class="tutorial-coach__actions">
        <button class="btn small" type="button" :disabled="step <= 1" @click="emit('previous')">{{ previousLabel }}</button>
        <button class="btn small" type="button" @click="emit('skip')">{{ skipLabel }}</button>
        <button class="btn small primary" type="button" :disabled="!canAdvance" @click="emit('next')">{{ nextLabel }}</button>
      </div>
    </section>
  </Teleport>
</template>
