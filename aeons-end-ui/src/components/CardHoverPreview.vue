<script setup lang="ts">
import { computed, ref, onBeforeUnmount, onMounted, watch } from 'vue'
import { cardKeywords } from '../game/card-keywords'
import { useI18n } from '../i18n'
import { useUiPreferences } from '../game/useUiPreferences'
import { inspecting, inspectedCard } from '../game/touch-preview'
import { cardImageUrl } from '../card-images'
import { displayCardName } from '../i18n/display'
import { clearActiveCardPreviewWheelHandler, setActiveCardPreviewWheelHandler } from '../game/card-preview-wheel'

const props = withDefaults(defineProps<{
  cardId?: string
  imageUrl?: string
  imageAlt?: string
  imageRotation?: number
  previewWidth?: number
  previewHeight?: number
  previewDelay?: number
  imageObjectFit?: 'cover' | 'contain' | 'fill'
  previewClass?: string
  resizeOnWheel?: boolean
  disabled?: boolean
}>(), {
  resizeOnWheel: true,
})

const visible = ref(false)
const position = ref({ left: 0, top: 0 })
const cardPreviewHeightRatio = 88 / 63.5
function getPreviewSize() {
  const width = props.previewWidth ?? 210
  return {
    width,
    // Card previews always use the physical card ratio even if a legacy call
    // site still passes its former 2:3 height. Non-card art previews have no
    // cardId and keep their explicit dimensions.
    height: props.cardId
      ? width * cardPreviewHeightRatio
      : props.previewHeight ?? width * cardPreviewHeightRatio,
  }
}
const previewSize = ref(getPreviewSize())
const anchor = ref({ x: 0, y: 0 })
const { t } = useI18n()
const { guidance } = useUiPreferences()
const terms = computed(() => guidance.value !== 'compact' && props.cardId && !props.imageUrl ? cardKeywords(props.cardId) : [])
const keywordStyle = computed(() => {
  const gap = 12
  const leftEdge = position.value.left - previewSize.value.width / 2
  const rightEdge = position.value.left + previewSize.value.width / 2
  const onRight = window.innerWidth - rightEdge >= leftEdge
  const width = Math.min(300, (onRight ? window.innerWidth - rightEdge : leftEdge) - gap * 2)
  if (width < 210) return null
  return {
    width: `${width}px`,
    left: `${onRight ? rightEdge + gap : leftEdge - gap - width}px`,
    top: `clamp(12px, ${position.value.top - previewSize.value.height / 2}px, 100vh - 320px)`,
  }
})
let showTimer: ReturnType<typeof setTimeout> | undefined

function updatePosition(clientX: number, clientY: number) {
  const previewWidth = previewSize.value.width
  const previewHeight = previewSize.value.height
  const gap = 12
  const left = Math.min(
    Math.max(previewWidth / 2 + gap, clientX),
    Math.max(previewWidth / 2 + gap, window.innerWidth - previewWidth / 2 - gap),
  )
  const top = Math.min(
    Math.max(previewHeight / 2 + gap, clientY),
    Math.max(previewHeight / 2 + gap, window.innerHeight - previewHeight / 2 - gap),
  )
  position.value = { left, top }
}

function startPreview(event: MouseEvent) {
  if (props.disabled || isSpellDragging()) return
  // A set-next-to-supply Treasure is rendered inside the supply card's own
  // preview wrapper. Dismiss every other wrapper first so only the card under
  // the pointer can own the preview, even while moving between nested cards.
  window.dispatchEvent(new Event('card-preview-dismiss'))
  clearTimeout(showTimer)
  previewSize.value = getPreviewSize()
  anchor.value = { x: event.clientX, y: event.clientY }
  updatePosition(event.clientX, event.clientY)
  showTimer = setTimeout(() => {
    visible.value = true
    setActiveCardPreviewWheelHandler(props.resizeOnWheel === false ? null : resizePreview)
  }, props.previewDelay ?? 500)
}

function isPreviewDisabledTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-card-preview-disabled]'))
}

function isNestedPreviewEvent(event: MouseEvent): boolean {
  const current = event.currentTarget
  const target = event.target
  if (!(current instanceof Element) || !(target instanceof Element)) return false
  const nearestPreview = target.closest('.card-hover-wrap')
  return Boolean(nearestPreview && nearestPreview !== current)
}

function isSpellDragging(): boolean {
  return typeof document !== 'undefined' && document.body.classList.contains('spell-dragging')
}

function inspectCard(event: MouseEvent) {
  if (!inspecting.value || isNestedPreviewEvent(event) || isPreviewDisabledTarget(event.target)) return
  event.stopPropagation()
  if (event.type !== 'click') return
  event.preventDefault()
  stopPreview()
  if (!props.disabled && props.cardId && !props.imageUrl) inspectedCard.value = props.cardId
}

function handleMouseOver(event: MouseEvent) {
  if (inspecting.value || window.matchMedia('(hover: none)').matches) return
  // Nested CardHoverPreview wrappers are used by Treasure cards placed over a
  // supply pile. Let the innermost wrapper own the hover event so the supply
  // card and the Treasure cannot open competing previews.
  if (isNestedPreviewEvent(event)) return
  if (props.disabled || isSpellDragging() || isPreviewDisabledTarget(event.target)) {
    stopPreview()
    return
  }
  if (visible.value || showTimer) return
  startPreview(event)
}

function resizePreview(event: WheelEvent) {
  if (!visible.value || props.resizeOnWheel === false) return
  event.preventDefault()
  // A preview owns wheel input while visible. Stop board-level capture
  // handlers from also scrolling the hand or Nemesis card row underneath it.
  event.stopImmediatePropagation()
  const scale = event.deltaY < 0 ? 1.1 : 0.9
  const width = previewSize.value.width * scale
  const defaultSize = getPreviewSize()
  const ratio = defaultSize.height / defaultSize.width
  const height = width * ratio
  previewSize.value = { width, height }
  updatePosition(anchor.value.x, anchor.value.y)
}

function stopPreview() {
  clearTimeout(showTimer)
  showTimer = undefined
  visible.value = false
  clearActiveCardPreviewWheelHandler(resizePreview)
}

function dismissFromSpellDrag() {
  stopPreview()
}

onMounted(() => {
  window.addEventListener('card-preview-dismiss', dismissFromSpellDrag)
})

onBeforeUnmount(() => {
  stopPreview()
  window.removeEventListener('card-preview-dismiss', dismissFromSpellDrag)
})
watch(() => props.disabled, (disabled) => {
  if (disabled) stopPreview()
})
</script>

<template>
  <span
    class="card-hover-wrap"
    @pointerdown.capture="inspectCard"
    @click.capture="inspectCard"
    @mouseover="handleMouseOver"
    @mouseleave="stopPreview"
  >
    <slot />
    <Teleport to="body">
      <div
        v-if="visible"
        class="card-hover-preview"
        data-battle-preview
        :class="props.previewClass"
        :style="{
          left: `${position.left}px`,
          top: `${position.top}px`,
          width: `${previewSize.width}px`,
          height: `${previewSize.height}px`,
        }"
      >
        <img
          v-if="props.imageUrl || (props.cardId && cardImageUrl(props.cardId))"
          :src="props.imageUrl ?? cardImageUrl(props.cardId!)"
          :alt="props.imageAlt ?? (props.cardId ? displayCardName(props.cardId) : '')"
          :style="{
            transform: `rotate(${props.imageRotation ?? 0}deg)`,
            objectFit: props.imageObjectFit ?? 'cover',
          }"
          draggable="false"
        />
        <div v-else-if="props.cardId" class="card-hover-fallback">
          <strong>{{ displayCardName(props.cardId) }}</strong>
        </div>
      </div>
      <div v-if="visible && terms.length && keywordStyle" class="card-keyword-preview" :style="keywordStyle">
        <p v-for="term in terms" :key="term">
          <strong>{{ t(`rules.term.${term}`) }}</strong>
          {{ t(`rules.meaning.${term}`) }}
        </p>
      </div>
    </Teleport>
  </span>
</template>
