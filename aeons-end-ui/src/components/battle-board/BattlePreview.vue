<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { cardImageUrl } from '../../card-images'
import { useBoardText, type BoardZoomTarget } from './types'

const props = defineProps<{ target: BoardZoomTarget | null }>()
const emit = defineEmits<{ (event: 'close'): void }>()
const bt = useBoardText()

const imageUrl = computed(() => {
  const target = props.target
  if (!target) return undefined
  if (target.cardId) return cardImageUrl(target.cardId) ?? target.imageUrl
  return target.imageUrl
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.target) {
    event.preventDefault()
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div
    v-if="target"
    class="ob-preview"
    data-online-preview
    data-battle-preview
    role="dialog"
    aria-modal="true"
    :aria-label="target.title ?? target.alt"
    @click.self="emit('close')"
  >
    <div class="ob-preview__panel">
      <button
        type="button"
        class="ob-preview__close"
        data-online-preview-close
        :aria-label="bt('onlineBoard.closePreview')"
        :title="bt('onlineBoard.closePreview')"
        @click="emit('close')"
      >
        ✕
      </button>
      <img
        v-if="imageUrl"
        class="ob-preview__image"
        :src="imageUrl"
        :alt="target.alt"
        :style="target.rotation ? { transform: `rotate(${target.rotation}deg)` } : undefined"
        draggable="false"
      />
      <div v-else class="ob-preview__fallback">{{ target.title ?? target.alt }}</div>
      <p class="ob-preview__title">{{ target.title ?? target.alt }}</p>
    </div>
  </div>
</template>
