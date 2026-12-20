<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { cardImageUrl } from '../card-images'
import { cardKeywords } from '../game/card-keywords'
import { endInspection, inspectedCard, inspecting } from '../game/touch-preview'
import { useGame } from '../game/useGame'
import { useUiPreferences } from '../game/useUiPreferences'
import { useI18n } from '../i18n'
import { displayCardName } from '../i18n/display'

const { state } = useGame()
const { guidance } = useUiPreferences()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const terms = computed(() => inspectedCard.value ? cardKeywords(inspectedCard.value) : [])
watch(inspectedCard, async id => {
  if (!id) return
  await nextTick()
  dialog.value?.showModal()
})
watch([() => state.game, () => state.handoff, () => state.game?.currentTurn], endInspection)
onBeforeUnmount(endInspection)
</script>

<template>
  <button type="button" class="btn touch-inspect-toggle" :aria-pressed="inspecting"
    @click="inspecting = !inspecting">{{ t(inspecting ? 'touch.cancel' : 'touch.inspect') }}</button>
  <Teleport to="body">
    <dialog v-if="inspectedCard" ref="dialog" class="touch-card-preview" :aria-label="displayCardName(inspectedCard)"
      @keydown.stop @close="endInspection" @click.self="dialog?.close()">
      <button type="button" autofocus class="btn" @click="dialog?.close()">{{ t('touch.close') }}</button>
      <img :src="cardImageUrl(inspectedCard)" :alt="displayCardName(inspectedCard)" />
      <template v-if="guidance !== 'compact'">
        <p v-for="term in terms" :key="term"><strong>{{ t(`rules.term.${term}`) }}</strong> {{ t(`rules.meaning.${term}`) }}</p>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
.touch-inspect-toggle { display: none; }
@media (any-pointer: coarse), (max-width: 760px) {
  .touch-inspect-toggle { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; }
  .touch-inspect-toggle[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
}
.touch-card-preview { margin: auto; padding: 12px; max-height: 92vh; max-height: 92dvh; width: min(94vw, 480px); border: 1px solid var(--accent); background: var(--panel-solid, #17191f); color: var(--text); border-radius: 12px; }
.touch-card-preview::backdrop { background: #090b12db; }
.touch-card-preview img { display: block; width: 100%; max-height: 68vh; object-fit: contain; }
.touch-card-preview button { display: block; min-height: 44px; min-width: 44px; margin: 0 0 8px auto; }
.touch-card-preview strong { color: var(--accent); }
</style>
