<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { ReplayMismatch, replayTo, type Replay } from '@engine/engine/replay'
import { useI18n } from '../i18n'
import ReplayControls from './ReplayControls.vue'
import ReplayBoard from './ReplayBoard.vue'

const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const history = shallowRef<Replay>()
const index = ref(0)
const speed = ref(1)
const playing = ref(false)
const error = ref('')
const frame = computed(() => history.value && replayTo(history.value, index.value))
const maxBytes = 8 * 1024 * 1024

function open(value: Replay) {
  error.value = ''
  try {
    if (!value || value.version !== 1 || !Array.isArray(value.steps) || value.steps.length > 20000 ||
      !value.scenario || typeof value.initial !== 'string') throw new Error()
    if (!value.steps.length) { error.value = t('replay.empty'); return }
    replayTo(value)
    history.value = value
    index.value = 0
    playing.value = false
    void nextTick(() => dialog.value?.showModal())
  } catch (e) {
    error.value = e instanceof ReplayMismatch ? t('replay.mismatch', { count: e.step }) : t('replay.invalid')
  }
}

async function readFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    if (file.size > maxBytes) throw new Error()
    open(JSON.parse(await file.text()))
  } catch {
    error.value = t('replay.invalid')
  }
}

function download() {
  if (!history.value) return
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(history.value)], { type: 'application/json' }))
  link.download = `aeons-end-${history.value.scenario.seed}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function toggle() {
  if (index.value === history.value?.steps.length) index.value = 0
  playing.value = !playing.value
}
watch([playing, speed, index], (_, __, cleanup) => {
  if (!playing.value || !history.value) return
  if (index.value >= history.value.steps.length) { playing.value = false; return }
  const timer = window.setTimeout(() => index.value++, 900 / speed.value)
  cleanup(() => window.clearTimeout(timer))
})
defineExpose({ open })
</script>

<template>
  <label class="replay-file btn small">
    {{ t('replay.import') }}
    <input class="replay-import" type="file" accept=".json,application/json" @change="readFile" />
  </label>
  <p v-if="error" role="alert">{{ error }}</p>
  <Teleport to="body">
    <dialog ref="dialog" class="replay-viewer" :aria-label="t('replay.readonly')" @keydown.stop
      @close="playing = false; history = undefined">
      <template v-if="history && frame">
        <ReplayControls :index="index" :total="history.steps.length" :speed="speed" :playing="playing"
          :label="t('replay.readonly')" @seek="playing = false; index = $event" @speed="speed = $event"
          @toggle="toggle" @exit="dialog?.close()" @export="download" />
        <ReplayBoard :game="frame" />
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
.replay-file { position: relative; display: inline-block; margin-top: 8px; }
.replay-file:focus-within { outline: 2px solid var(--accent); }
.replay-import { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
.replay-viewer { margin: auto; width: min(1240px, 96vw); max-height: 94vh; overflow: auto; color: var(--text); background: var(--panel-solid, #181a21); border: 1px solid var(--border); border-radius: 12px; padding: 14px; }
.replay-viewer::backdrop { background: rgb(0 0 0 / 75%); }
.replay-controls { position: sticky; top: 0; z-index: 2; background: var(--panel-solid, #181a21); }
</style>
