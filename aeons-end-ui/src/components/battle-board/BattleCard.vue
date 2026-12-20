<script setup lang="ts">
import { computed } from 'vue'
import CardSurface from '../CardSurface.vue'
import { cardImageUrl, cardThumbUrl, playerCardBackUrl } from '../../card-images'
import { useBoardText, type BoardZoomTarget } from './types'

const props = withDefaults(defineProps<{
  cardId?: string
  imageUrl?: string
  hidden?: boolean
  imageAlt?: string
  title?: string
  size?: 'hand' | 'mini' | 'pile' | 'large' | 'fill'
  zoomable?: boolean
  backUrl?: string
}>(), {
  imageAlt: '',
  size: 'mini',
  zoomable: true,
})

const emit = defineEmits<{ (event: 'zoom', target: BoardZoomTarget): void }>()
const bt = useBoardText()

const displayImageUrl = computed(() => {
  if (props.hidden) return props.backUrl ?? playerCardBackUrl()
  if (props.imageUrl) return props.imageUrl
  if (!props.cardId) return undefined
  return cardThumbUrl(props.cardId) ?? cardImageUrl(props.cardId)
})

const surfaceCardId = computed(() => (props.hidden || props.imageUrl ? undefined : props.cardId))
const altText = computed(() => props.imageAlt || props.cardId || '')

function openZoom() {
  if (!props.zoomable) return
  if (props.hidden) {
    emit('zoom', { imageUrl: displayImageUrl.value, alt: altText.value })
    return
  }
  if (props.cardId && !props.imageUrl) {
    emit('zoom', { cardId: props.cardId, alt: altText.value, title: props.title ?? altText.value })
    return
  }
  emit('zoom', { imageUrl: displayImageUrl.value, alt: altText.value, title: props.title ?? altText.value })
}
</script>

<template>
  <div class="ob-card" :class="`ob-card--${size}`" data-battle-card :data-battle-card-id="cardId">
    <CardSurface
      base-class="ob-card__surface"
      :size="size"
      :card-id="surfaceCardId"
      :image-url="displayImageUrl"
      :image-alt="altText"
    />
    <button
      v-if="zoomable"
      type="button"
      class="ob-card__zoom"
      data-online-zoom
      :aria-label="bt('onlineBoard.zoomPreview')"
      :title="bt('onlineBoard.zoomPreview')"
      @click.stop="openZoom"
    >
      <span aria-hidden="true">⤢</span>
    </button>
    <slot />
  </div>
</template>
