<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n, type Locale } from '../i18n'
import { useAudio } from '../game/useAudio'
import { useUiPreferences, type GuidanceMode, type MotionPreference } from '../game/useUiPreferences'

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const { t } = useI18n()
const { locale, setLocale, motion, setMotion, reducedMotion, setReducedMotion, guidance, setGuidance } = useUiPreferences()
const { muted, volume, unavailable, setMuted, setVolume, preview } = useAudio()
const previewDisabled = computed(() => unavailable.value || muted.value || volume.value <= 0)

function onMuteChange(event: Event) {
  setMuted((event.target as HTMLInputElement).checked)
}

function onVolumeInput(event: Event) {
  setVolume(Number((event.target as HTMLInputElement).value))
}

function onPreviewClick() {
  if (!previewDisabled.value) preview()
}

function onDocumentPointerDown(event: PointerEvent) {
  if (open.value && !root.value?.contains(event.target as Node)) open.value = false
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    open.value = false
    event.stopPropagation()
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<template>
  <div ref="root" class="ui-preferences">
    <button
      class="btn utility-icon-button ui-preferences__trigger"
      type="button"
      :aria-label="t('settings.label')"
      :aria-expanded="open"
      @click="open = !open"
    >⚙</button>
    <section v-if="open" class="ui-preferences__panel" :aria-label="t('settings.label')">
      <label>
        <span>{{ t('settings.language') }}</span>
        <select :value="locale" :aria-label="t('settings.language')" @change="setLocale(($event.target as HTMLSelectElement).value as Locale)">
          <option value="zh">{{ t('settings.language.zh') }}</option>
          <option value="en">{{ t('settings.language.en') }}</option>
        </select>
      </label>
      <label>
        <span>{{ t('settings.motion') }}</span>
        <select :value="motion" :aria-label="t('settings.motion')" @change="setMotion(($event.target as HTMLSelectElement).value as MotionPreference)">
          <option value="normal">{{ t('settings.motion.normal') }}</option>
          <option value="fast">{{ t('settings.motion.fast') }}</option>
          <option value="instant">{{ t('settings.motion.instant') }}</option>
        </select>
      </label>
      <label>
        <span>{{ t('settings.guidance') }}</span>
        <select :value="guidance" :aria-label="t('settings.guidance')" @change="setGuidance(($event.target as HTMLSelectElement).value as GuidanceMode)">
          <option value="beginner">{{ t('settings.guidance.beginner') }}</option>
          <option value="standard">{{ t('settings.guidance.standard') }}</option>
          <option value="compact">{{ t('settings.guidance.compact') }}</option>
        </select>
      </label>
      <small class="ui-preferences__description">{{ t(`guidance.${guidance}`) }}</small>
      <label class="ui-preferences__check">
        <input type="checkbox" :checked="reducedMotion" @change="setReducedMotion(($event.target as HTMLInputElement).checked)" />
        <span>{{ t('settings.reducedMotion') }}</span>
      </label>
      <fieldset class="ui-preferences__audio">
        <label class="ui-preferences__check">
          <input type="checkbox" :checked="muted" :disabled="unavailable" @change="onMuteChange" />
          <span>{{ t('settings.mute') }}</span>
        </label>
        <label>
          <span>{{ t('settings.volume') }} <output class="ui-preferences__volume-value">{{ volume }}%</output></span>
          <input
            class="ui-preferences__range"
            type="range"
            min="0"
            max="100"
            step="1"
            :value="volume"
            :disabled="unavailable"
            :aria-label="t('settings.volume')"
            @input="onVolumeInput"
          />
        </label>
        <button
          class="btn ui-preferences__preview"
          type="button"
          :disabled="previewDisabled"
          @click="onPreviewClick"
        >{{ t('settings.preview') }}</button>
        <small v-if="unavailable" class="ui-preferences__description">{{ t('settings.audioUnavailable') }}</small>
      </fieldset>
    </section>
  </div>
</template>
