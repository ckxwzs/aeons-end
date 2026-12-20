<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { savedReplay, useGame } from '../game/useGame'
import ReplayViewer from './ReplayViewer.vue'
import { useModalDrag } from '../game/useModalDrag'
import { useI18n, type MessageKey } from '../i18n'
import panoramaUrl from '../assets/main-menu-panorama.jpg'
import ModalBase from './ModalBase.vue'
import UiPreferencesControl from './UiPreferencesControl.vue'
import UpcomingContent from './UpcomingContent.vue'
import CodexContent from './CodexContent.vue'
import StaticReleasePanel from './StaticReleasePanel.vue'
import { GAME_VERSION, IS_STATIC_BUILD } from '../game/static-release'
import { buildSaveExport, downloadSaveExport, importSaveExport } from '../game/save-transfer'

const isStaticBuild = IS_STATIC_BUILD
const OnlineRoom = isStaticBuild ? null : defineAsyncComponent(() => import('./OnlineRoom.vue'))

const emit = defineEmits<{
  (event: 'start-game'): void
  (event: 'tutorial'): void
}>()
const { locale, t } = useI18n()
const {
  state, resumeGame, duplicateSave, renameSave,
  requestDeleteSave, requestDeleteSaves, cancelDeleteSave, deleteSaves,
} = useGame()
const { modalEl, modalStyle, dragging, startDrag } = useModalDrag()
const savesPanelOpen = ref(false)
const onlineOpen = ref(false)
const onlineNoticeDialog = ref<HTMLDialogElement | null>(null)
const saveImportInput = ref<HTMLInputElement | null>(null)
const saveTransferMessage = ref('')
const loadError = ref(false)
const editingSaveId = ref<string | null>(null)
const saveNameDraft = ref('')
const selectedSaveIds = ref<string[]>([])
const viewer = ref<InstanceType<typeof ReplayViewer>>()
const saves = computed(() => state.saves)
const saveIssueKey = computed<MessageKey | null>(() => state.saveIssue
  ? `save.issue.${state.saveIssue.code}` as MessageKey
  : null)
const allSavesSelected = computed(() => saves.value.length > 0
  && saves.value.every(save => selectedSaveIds.value.includes(save.id)))
const pendingDeleteSaveCount = computed(() => state.deleteSaveIds.length)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleMenuEscape)
})

onMounted(() => window.addEventListener('keydown', handleMenuEscape))

function openSavedGames() {
  loadError.value = false
  savesPanelOpen.value = true
}

function loadSavedGame(saveId: string) {
  if (!resumeGame(saveId)) {
    loadError.value = true
    return
  }
  savesPanelOpen.value = false
}

function beginSaveRename(save: (typeof state.saves)[number]) {
  editingSaveId.value = save.id
  saveNameDraft.value = save.name
}

function confirmSaveRename() {
  const saveId = editingSaveId.value
  if (!saveId || !saveNameDraft.value.trim()) return
  renameSave(saveId, saveNameDraft.value)
  cancelSaveRename()
}

function cancelSaveRename() {
  editingSaveId.value = null
  saveNameDraft.value = ''
}

function setSaveSelected(saveId: string, event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  selectedSaveIds.value = checked
    ? [...new Set([...selectedSaveIds.value, saveId])]
    : selectedSaveIds.value.filter(id => id !== saveId)
}

function setAllSavesSelected(event: Event) {
  selectedSaveIds.value = (event.target as HTMLInputElement).checked
    ? saves.value.map(save => save.id)
    : []
}

function requestDeleteSelectedSaves() {
  if (selectedSaveIds.value.length > 0) requestDeleteSaves([...selectedSaveIds.value])
}

function confirmDeleteSaves() {
  deleteSaves([...state.deleteSaveIds])
  selectedSaveIds.value = []
}

function handleMenuEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return
  if (pendingDeleteSaveCount.value > 0) cancelDeleteSave()
  else if (editingSaveId.value) cancelSaveRename()
  else return
  event.preventDefault()
}

function formatSaveDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString(locale.value === 'zh' ? 'zh-CN' : 'en')
}

function openOnlineEntry() {
  if (!isStaticBuild) {
    onlineOpen.value = true
    return
  }
  const dialog = onlineNoticeDialog.value
  if (dialog && !dialog.open) dialog.showModal()
}

function closeOnlineNotice() {
  if (onlineNoticeDialog.value?.open) onlineNoticeDialog.value.close()
}

function onOnlineNoticeBackdrop(event: MouseEvent) {
  if (event.target === onlineNoticeDialog.value) closeOnlineNotice()
}

function exportSaves() {
  const { content, count } = buildSaveExport()
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
  downloadSaveExport(content, `aeons-end-saves-${GAME_VERSION}-${stamp}.json`)
  saveTransferMessage.value = t('menu.static.saveExportDone', { count })
}

function openSaveImport() {
  saveImportInput.value?.click()
}

async function onSaveImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const result = importSaveExport(await file.text())
    if (!result.ok) {
      saveTransferMessage.value = result.reason === 'empty'
        ? t('menu.static.saveImportEmpty')
        : t('menu.static.saveImportError')
      return
    }
    saveTransferMessage.value = t('menu.static.saveImportDone', { count: result.imported })
    window.location.reload()
  } catch {
    saveTransferMessage.value = t('menu.static.saveImportError')
  } finally {
    input.value = ''
  }
}
</script>

<template>
  <div class="main-menu">
    <img class="main-menu__panorama" :src="panoramaUrl" alt="" aria-hidden="true" />
    <div class="main-menu__shade" aria-hidden="true" />
    <UiPreferencesControl class="main-menu__preferences" />

    <div class="main-menu__layout" :class="{ 'main-menu__layout--panel-open': savesPanelOpen }">
      <main class="main-menu__hero">
        <div v-if="saveIssueKey" class="main-menu__error" role="status">
          <strong>{{ t('save.issueTitle') }}</strong> · {{ t(saveIssueKey) }}
        </div>
        <p class="main-menu__eyebrow"><span /> {{ t('menu.eyebrow') }}</p>
        <h1>{{ t('menu.title.line1') }}<br />{{ t('menu.title.line2') }}</h1>
        <p class="main-menu__intro">
          {{ t('menu.intro') }}
        </p>

        <div class="main-menu__actions">
          <button class="main-menu__action main-menu__action--primary" type="button" @click="emit('start-game')">
            <span class="main-menu__action-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M12 3.5v17M3.5 12h17M5.99 5.99l12.02 12.02m0-12.02L5.99 18.01" />
                <circle cx="12" cy="12" r="8.8" />
              </svg>
            </span>
            <span class="main-menu__action-copy">
              <strong>{{ t('menu.startNew') }}</strong>
              <small>{{ t('menu.startNewHint') }}</small>
            </span>
            <span class="main-menu__action-arrow" aria-hidden="true">→</span>
          </button>

          <button class="main-menu__action" type="button" @click="emit('tutorial')">
            <span class="main-menu__action-icon" aria-hidden="true">?</span>
            <span class="main-menu__action-copy">
              <strong>{{ t('menu.tutorial') }}</strong>
              <small>{{ t('menu.tutorialHint') }}</small>
            </span>
            <span class="main-menu__action-arrow" aria-hidden="true">→</span>
          </button>

          <button class="main-menu__action" type="button" @click="openSavedGames">
            <span class="main-menu__action-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M5 4.5h11l3 3v12H5z" />
                <path d="M8 4.5v5h8v-5M8 19.5v-7h8v7" />
              </svg>
            </span>
            <span class="main-menu__action-copy">
              <strong>{{ t('menu.loadSaved') }}</strong>
              <small>{{ saves.length ? t('menu.savedAvailable', { count: saves.length }) : t('menu.continueSaved') }}</small>
            </span>
            <span class="main-menu__count">{{ saves.length }}</span>
          </button>

          <button class="main-menu__action" type="button" data-online-open @click="openOnlineEntry">
            <span class="main-menu__action-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="9" cy="8" r="3" />
                <path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5M16 5.5a3 3 0 0 1 0 5.8M17.5 14.2c2 .5 3.4 2.1 3.9 4.8" />
              </svg>
            </span>
            <span class="main-menu__action-copy">
              <strong>{{ t('online.open') }}</strong>
              <small>{{ isStaticBuild ? t('menu.static.onlineHint') : t('online.openHint') }}</small>
            </span>
            <span class="main-menu__action-arrow" aria-hidden="true">→</span>
          </button>

          <CodexContent />

          <UpcomingContent />

          <StaticReleasePanel v-if="isStaticBuild" />
        </div>

        <ReplayViewer ref="viewer" />
        <p class="main-menu__tagline">{{ t('menu.tagline') }}</p>
      </main>

      <aside v-if="savesPanelOpen" class="main-menu__panel" :aria-label="t('menu.savedGames')">
        <div class="main-menu__panel-heading">
          <div>
            <button class="main-menu__back-link" type="button" @click="savesPanelOpen = false">{{ t('menu.back') }}</button>
            <p class="main-menu__section-label">{{ t('menu.campaigns') }}</p>
            <h2>{{ t('menu.savedGames') }} <span class="main-menu__save-count">{{ saves.length }}</span></h2>
          </div>
        </div>

        <div v-if="loadError" class="main-menu__error" role="alert">{{ t('menu.loadError') }}</div>
        <div v-if="isStaticBuild" class="main-menu__save-transfer" data-static-save-transfer>
          <div class="main-menu__save-transfer-actions">
            <button class="btn small" type="button" data-static-save-export @click="exportSaves">
              {{ t('menu.static.saveExport') }}
            </button>
            <button class="btn small" type="button" data-static-save-import @click="openSaveImport">
              {{ t('menu.static.saveImport') }}
            </button>
            <input
              ref="saveImportInput"
              class="main-menu__save-import-input"
              type="file"
              accept="application/json,.json"
              :aria-label="t('menu.static.saveImport')"
              @change="onSaveImportFile"
            />
          </div>
          <p class="main-menu__save-transfer-hint">{{ t('menu.static.saveTransferHint') }}</p>
          <p v-if="saveTransferMessage" class="main-menu__save-transfer-message" role="status" data-static-save-message>
            {{ saveTransferMessage }}
          </p>
        </div>
        <div v-if="saves.length" class="main-menu__save-bulk-actions">
          <label class="main-menu__save-select-all">
            <input type="checkbox" :aria-label="t('menu.selectAllAria')" :checked="allSavesSelected" @change="setAllSavesSelected" />
            <span>{{ t('menu.selectAll') }}</span>
          </label>
          <button class="btn danger small" type="button" :disabled="selectedSaveIds.length === 0" @click="requestDeleteSelectedSaves">
            {{ t('menu.deleteSelected', { count: selectedSaveIds.length }) }}
          </button>
        </div>
        <div v-if="saves.length" class="main-menu__save-list">
          <article
            v-for="save in saves"
            :key="save.id"
            class="main-menu__save-card"
          >
            <label class="main-menu__save-select">
              <input
                type="checkbox"
                :aria-label="t('menu.selectSave', { players: save.players.join(' + '), nemesis: save.nemesisType })"
                :checked="selectedSaveIds.includes(save.id)"
                @change="setSaveSelected(save.id, $event)"
              />
            </label>
            <button class="main-menu__save-load" type="button" @click="loadSavedGame(save.id)">
              <span class="main-menu__save-topline">
                <strong>{{ save.name }}</strong>
                <span aria-hidden="true">→</span>
              </span>
              <span class="main-menu__save-matchup">{{ save.players.join(' + ') }}</span>
              <span class="main-menu__save-meta">{{ t('menu.vsRound', { nemesis: save.nemesisType, round: save.round }) }}</span>
              <span class="main-menu__save-date">{{ formatSaveDate(save.updatedAt) }}</span>
            </button>
            <div class="main-menu__save-actions">
              <form v-if="editingSaveId === save.id" class="main-menu__save-rename-form" @submit.prevent="confirmSaveRename">
                <input v-model="saveNameDraft" type="text" maxlength="60" :aria-label="t('menu.saveNameAria')" autofocus />
                <button class="btn small primary" type="submit" :disabled="!saveNameDraft.trim()">{{ t('menu.saveName') }}</button>
                <button class="btn small" type="button" @click="cancelSaveRename">{{ t('menu.cancel') }}</button>
              </form>
              <template v-else>
                <button v-if="savedReplay(save.id)?.steps?.length" class="btn small" type="button" @click="viewer?.open(savedReplay(save.id)!)">{{ t('replay.open') }}</button>
                <button class="btn small" type="button" @click="beginSaveRename(save)">{{ t('menu.rename') }}</button>
                <button class="btn small" type="button" @click="duplicateSave(save.id)">{{ t('menu.copySave') }}</button>
                <button class="btn danger small" type="button" @click="requestDeleteSave(save.id)">{{ t('menu.delete') }}</button>
              </template>
            </div>
          </article>
        </div>
        <div v-else class="main-menu__empty-saves">
          <span class="main-menu__empty-mark" aria-hidden="true">✦</span>
          <h3>{{ t('menu.noSaves') }}</h3>
          <p>{{ t('menu.noSavesHint') }}</p>
          <button class="btn primary" type="button" @click="emit('start-game')">{{ t('menu.startNew') }}</button>
        </div>
      </aside>

      <ModalBase
        v-if="pendingDeleteSaveCount > 0"
        overlay-class="save-delete-overlay"
        v-model:panel-ref="modalEl"
        panel-class="draggable-modal"
        :panel-style="modalStyle"
        :dragging="dragging"
        @overlay-click="cancelDeleteSave"
        @panel-pointerdown="startDrag"
      >
        <h2>
          {{ pendingDeleteSaveCount === 1
            ? t('menu.deleteOneTitle')
            : t('menu.deleteManyTitle', { count: pendingDeleteSaveCount }) }}
        </h2>
        <p class="exit-copy">
          {{ pendingDeleteSaveCount === 1
            ? t('menu.deleteOneConfirm')
            : t('menu.deleteManyConfirm') }}
        </p>
        <div class="overlay-actions">
          <button class="btn danger" @click="confirmDeleteSaves">
            {{ pendingDeleteSaveCount === 1 ? t('menu.delete') : t('menu.deleteManyAction', { count: pendingDeleteSaveCount }) }}
          </button>
          <button class="btn" @click="cancelDeleteSave">{{ t('menu.cancel') }}</button>
        </div>
      </ModalBase>

      <component :is="OnlineRoom" v-if="onlineOpen && OnlineRoom" @close="onlineOpen = false" />

      <dialog
        v-if="isStaticBuild"
        ref="onlineNoticeDialog"
        class="static-online-notice"
        :aria-label="t('menu.static.onlineNoticeTitle')"
        data-static-online-notice
        @cancel.prevent="closeOnlineNotice"
        @click="onOnlineNoticeBackdrop"
      >
        <div class="static-online-notice__inner">
          <h2>{{ t('menu.static.onlineNoticeTitle') }}</h2>
          <p>{{ t('menu.static.onlineNoticeBody') }}</p>
          <button class="btn primary" type="button" @click="closeOnlineNotice">{{ t('menu.static.close') }}</button>
        </div>
      </dialog>

      <footer class="main-menu__footer">
        <span>{{ t('menu.localPreview') }}</span>
        <span>AEON'S END DIGITAL</span>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.static-online-notice {
  width: min(460px, calc(100vw - 24px));
  padding: 0;
  border: 1px solid rgba(202, 213, 239, .28);
  border-radius: 14px;
  background: linear-gradient(155deg, rgba(28, 33, 49, .98), rgba(15, 18, 27, .99));
  color: var(--text);
  box-shadow: 0 24px 70px rgba(0, 0, 0, .55);
}

.static-online-notice::backdrop { background: rgba(4, 6, 11, .72); }

.static-online-notice__inner {
  display: grid;
  gap: 14px;
  padding: 22px;
}

.static-online-notice__inner h2 { margin: 0; color: #edf0f8; font-size: 20px; }
.static-online-notice__inner p { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.6; }
.static-online-notice__inner .btn { justify-self: start; }

.main-menu__save-transfer {
  display: grid;
  gap: 8px;
  margin-bottom: 14px;
  padding: 11px 12px;
  border: 1px solid rgba(151, 164, 195, .20);
  border-radius: 8px;
  background: rgba(8, 11, 18, .36);
}

.main-menu__save-transfer-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.main-menu__save-import-input { display: none; }
.main-menu__save-transfer-hint { margin: 0; color: var(--muted); font-size: 10px; line-height: 1.5; }
.main-menu__save-transfer-message { margin: 0; color: #d7edb9; font-size: 11px; line-height: 1.45; }
</style>
