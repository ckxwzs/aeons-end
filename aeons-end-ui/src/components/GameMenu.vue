<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ModalBase from './ModalBase.vue'
import { useGame } from '../game/useGame'
import { useModalDrag } from '../game/useModalDrag'
import { useI18n, type MessageKey } from '../i18n'

const { state, requestExit, cancelExit, saveAndExit, saveNow } = useGame()
const { t } = useI18n()
const { modalEl, modalStyle, dragging, startDrag } = useModalDrag()

const showButton = computed(() => !!state.game && state.phase !== 'gameover' && !state.debugOpen)
const saveWarning = computed(() => {
  const issue = state.saveIssues.find(item =>
    item.code.startsWith('save_write_') || item.code === 'save_external_conflict')
  return issue ? t(`save.issue.${issue.code}` as MessageKey) : ''
})
const exitCopy = computed(() => saveWarning.value
  || t(state.tutorial ? 'exit.tutorialCopy' : 'exit.copy'))
const feedback = ref<{ key: MessageKey; kind: 'saved' | 'tutorial' | 'failed' } | null>(null)

watch(() => state.exitPrompt, open => {
  if (open) feedback.value = null
})
watch(() => state.game, () => {
  feedback.value = null
})

function saveImmediately() {
  const result = saveNow()
  if (result === 'saved') feedback.value = { key: 'exit.savedFeedback', kind: 'saved' }
  else if (result === 'tutorial') feedback.value = { key: 'exit.tutorialNotSaved', kind: 'tutorial' }
  else if (result === 'failed') feedback.value = { key: 'exit.saveFailed', kind: 'failed' }
}
</script>

<template>
  <button
    v-if="showButton"
    class="btn utility-icon-button game-menu-button"
    type="button"
    data-exit-open
    aria-haspopup="dialog"
    :aria-label="t('exit.menuAria')"
    :title="t('exit.menuAria')"
    :aria-expanded="state.exitPrompt"
    @click="requestExit()"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  </button>
  <Teleport to="body">
    <ModalBase
      v-if="state.exitPrompt"
      overlay-class="exit-overlay"
      panel-class="draggable-modal exit-dialog"
      panel-aria-labelledby="exit-title"
      v-model:panel-ref="modalEl"
      :panel-style="modalStyle"
      :dragging="dragging"
      @overlay-click="cancelExit"
      @panel-pointerdown="startDrag"
    >
      <h2 id="exit-title">{{ t('exit.title') }}</h2>
      <p class="exit-copy">{{ exitCopy }}</p>
      <p
        v-if="feedback"
        class="exit-save-feedback"
        :class="`exit-save-feedback--${feedback.kind}`"
        role="status"
        data-save-feedback
      >{{ t(feedback.key) }}</p>
      <div class="overlay-actions exit-actions">
        <button class="btn primary" type="button" data-exit-save-and-return @click="saveAndExit()">
          {{ t('exit.saveAndReturn') }}
        </button>
        <button class="btn" type="button" data-exit-save-now @click="saveImmediately()">
          {{ t('exit.saveNow') }}
        </button>
        <button class="btn" type="button" @click="cancelExit()">{{ t('common.cancel') }}</button>
      </div>
    </ModalBase>
  </Teleport>
</template>

<style scoped>
:deep(.exit-dialog) {
  width: min(460px, calc(100vw - 24px));
  box-sizing: border-box;
}
.exit-copy { line-height: 1.5; }
.exit-save-feedback {
  margin: 10px 0 0;
  font-size: var(--font-size-small);
  color: var(--muted);
}
.exit-save-feedback--saved { color: var(--ok); }
.exit-save-feedback--failed { color: var(--danger); }
.exit-actions { flex-wrap: wrap; }
</style>
