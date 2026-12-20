<script setup lang="ts">
import { cardImageUrl, cardThumbUrl } from '../card-images'
import { displayCardName } from '../i18n/display'
import CardHoverPreview from './CardHoverPreview.vue'

const props = defineProps<{
  cardId: string
  ariaLabel: string
  primaryEnabled?: boolean
  available?: boolean
  displayClass?: string
}>()

const emit = defineEmits<{
  primary: []
  inspect: []
}>()

function inspect(event: MouseEvent) {
  event.preventDefault()
  emit('inspect')
}

function cardThumb(cardId: string): string | undefined {
  return cardThumbUrl(cardId) ?? cardImageUrl(cardId)
}
</script>

<template>
  <CardHoverPreview :card-id="cardId" :preview-width="210" :preview-height="291.02">
    <button
      type="button"
      class="face-up-pile-card"
      data-card-motion-pile-top="true"
      :class="[displayClass, { 'is-primary-action': primaryEnabled, 'game-highlight': available, 'game-highlight--available': available }]"
      :aria-label="ariaLabel"
      @click.stop="emit('primary')"
      @contextmenu="inspect"
    >
      <img v-if="cardThumb(cardId)" :src="cardThumb(cardId)" :alt="displayCardName(cardId)" draggable="false" />
      <span v-else>{{ displayCardName(cardId) }}</span>
    </button>
  </CardHoverPreview>
</template>
