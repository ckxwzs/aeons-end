<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '../i18n'

const props = defineProps<{
  index: number
  total: number
  playing: boolean
  speed: number
  label: string
}>()

const emit = defineEmits<{
  seek: [index: number]
  toggle: []
  speed: [speed: number]
  exit: []
  export: []
}>()

const { t } = useI18n()

const baseSpeeds = [0.5, 1, 2, 4]

const safeTotal = computed(() => Math.max(0, Math.floor(props.total)))
const safeIndex = computed(() => Math.min(Math.max(0, Math.floor(props.index)), safeTotal.value))
const atStart = computed(() => safeIndex.value <= 0)
const atEnd = computed(() => safeIndex.value >= safeTotal.value)
const speedOptions = computed(() => {
  const options = [...baseSpeeds, props.speed].filter((value, i, list) => list.indexOf(value) === i)
  return options.sort((a, b) => a - b)
})

function seekTo(index: number) {
  emit('seek', Math.min(Math.max(0, Math.round(index)), safeTotal.value))
}

function onProgressInput(event: Event) {
  seekTo(Number((event.target as HTMLInputElement).value))
}

function onSpeedChange(event: Event) {
  emit('speed', Number((event.target as HTMLSelectElement).value))
}
</script>

<template>
  <div class="replay-controls" role="toolbar" :aria-label="t('replay.controls')">
    <span v-if="label" class="replay-controls__label" :title="label">{{ label }}</span>

    <div class="replay-controls__group replay-controls__transport">
      <button
        type="button"
        class="btn small replay-controls__btn"
        :disabled="atStart"
        :aria-label="t('replay.start')"
        :title="t('replay.start')"
        @click="seekTo(0)"
      >⏮</button>
      <button
        type="button"
        class="btn small replay-controls__btn"
        :disabled="atStart"
        :aria-label="t('replay.prev')"
        :title="t('replay.prev')"
        @click="seekTo(safeIndex - 1)"
      >◀</button>
      <button
        type="button"
        class="btn small replay-controls__btn"
        :disabled="atEnd"
        :aria-label="t('replay.next')"
        :title="t('replay.next')"
        @click="seekTo(safeIndex + 1)"
      >▶</button>
      <button
        type="button"
        class="btn small replay-controls__btn replay-controls__play"
        :aria-label="playing ? t('replay.pause') : t('replay.play')"
        :title="playing ? t('replay.pause') : t('replay.play')"
        :aria-pressed="playing"
        @click="emit('toggle')"
      >{{ playing ? '⏸' : '⏵' }}</button>
    </div>

    <label class="replay-controls__progress">
      <input
        type="range"
        min="0"
        :max="safeTotal"
        step="1"
        :value="safeIndex"
        :disabled="safeTotal === 0"
        :aria-label="t('replay.progress')"
        :aria-valuetext="t('replay.step', { index: safeIndex, total: safeTotal })"
        @input="onProgressInput"
      >
      <span class="replay-controls__step">{{ t('replay.step', { index: safeIndex, total: safeTotal }) }}</span>
    </label>

    <label class="replay-controls__speed">
      <span class="replay-controls__speed-label">{{ t('replay.speed') }}</span>
      <select :value="speed" :aria-label="t('replay.speed')" @change="onSpeedChange">
        <option v-for="option in speedOptions" :key="option" :value="option">
          {{ t('replay.speedOption', { speed: option }) }}
        </option>
      </select>
    </label>

    <div class="replay-controls__group replay-controls__actions">
      <button type="button" class="btn small" @click="emit('export')">{{ t('replay.export') }}</button>
      <button type="button" class="btn small" @click="emit('exit')">{{ t('replay.exit') }}</button>
    </div>
  </div>
</template>

<style scoped>
.replay-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-5);
  background: var(--panel-glass-strong);
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-panel);
  color: var(--text);
  font-size: var(--font-size-control);
  min-width: 0;
}

.replay-controls__label {
  flex: 1 1 140px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.replay-controls__group {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: 0 0 auto;
}

.replay-controls__btn {
  min-width: var(--control-height);
  padding-inline: var(--space-3);
  line-height: 1;
}

.replay-controls__play {
  min-width: 42px;
}

.replay-controls__progress {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex: 1 1 220px;
  min-width: 0;
}

.replay-controls__progress input[type="range"] {
  flex: 1 1 auto;
  min-width: 0;
  accent-color: var(--accent);
  cursor: pointer;
}

.replay-controls__step {
  flex: 0 0 auto;
  color: var(--muted);
  font-size: var(--font-size-small);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.replay-controls__speed {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: 0 0 auto;
}

.replay-controls__speed-label {
  color: var(--muted);
  font-size: var(--font-size-small);
  white-space: nowrap;
}

.replay-controls__speed select {
  background: var(--panel-2);
  color: var(--text);
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-control);
  padding: var(--space-1) var(--space-3);
  font-size: var(--font-size-control);
  min-height: var(--control-height);
}

.replay-controls__actions {
  margin-left: auto;
}

.replay-controls button:focus-visible,
.replay-controls select:focus-visible,
.replay-controls input[type="range"]:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (max-width: 720px) {
  .replay-controls {
    padding: var(--space-3);
    gap: var(--space-2);
  }

  .replay-controls__label {
    flex-basis: 100%;
  }

  .replay-controls__progress {
    order: 5;
    flex-basis: 100%;
  }

  .replay-controls__speed-label {
    display: none;
  }

  .replay-controls__actions {
    margin-left: 0;
  }
}
</style>
