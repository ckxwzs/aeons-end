import { ref } from 'vue'

export const localSpellDragging = ref(false)
export const localDraggedSpellId = ref<string | null>(null)
export const localDraggedConjuredCard = ref(false)

let initialized = false
let pointerId = -1
let startX = 0
let startY = 0
let suppressClick = false

function setDragging(active: boolean) {
  localSpellDragging.value = active
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('spell-dragging', active)
  }
}

function resetDrag() {
  setDragging(false)
  localDraggedSpellId.value = null
  localDraggedConjuredCard.value = false
  pointerId = -1
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || pointerId !== -1) return
  const target = event.target instanceof Element ? event.target : null
  const card = target?.closest<HTMLElement>('.spell-draggable')
  if (!card) return
  const conjured = card.classList.contains('pending-conjure-card')
  const cardId = card.getAttribute('data-hand-card-id')
    ?? card.getAttribute('data-card-motion-card-id')
  if (!cardId) return
  pointerId = event.pointerId
  startX = event.clientX
  startY = event.clientY
  localDraggedSpellId.value = cardId
  localDraggedConjuredCard.value = conjured
}

function onPointerMove(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  if (!localSpellDragging.value &&
    Math.hypot(event.clientX - startX, event.clientY - startY) > 5) {
    setDragging(true)
  }
}

function finishPointer(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  const wasDragging = localSpellDragging.value
  resetDrag()
  if (wasDragging) {
    suppressClick = true
    window.setTimeout(() => { suppressClick = false }, 0)
  }
}

export function ensureLocalSpellDragTracker() {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerup', finishPointer)
  window.addEventListener('pointercancel', finishPointer)
}

export function consumeLocalSpellDragClick(): boolean {
  if (!suppressClick) return false
  suppressClick = false
  return true
}
