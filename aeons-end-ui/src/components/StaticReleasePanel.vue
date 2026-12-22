<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from '../i18n'
import {
  GAME_VERSION,
  applyStaticReleaseUpdate,
  checkForStaticRelease,
  displayGameVersion,
  latestRelease,
  releaseCheckState,
} from '../game/static-release'

const { locale, t } = useI18n()
const versionDialog = ref<HTMLDialogElement | null>(null)
const confirmDialog = ref<HTMLDialogElement | null>(null)
const dismissedVersion = ref<string | null>(null)
const pendingVersion = ref<string | null>(null)

const availableRelease = computed(() => {
  const release = latestRelease.value
  return release && release.version !== GAME_VERSION ? release : null
})
const showUpdateNotice = computed(() => {
  const release = availableRelease.value
  return !!release && dismissedVersion.value !== release.version
})
const releaseNotes = computed(() => {
  const release = availableRelease.value ?? latestRelease.value
  if (!release) return []
  if (locale.value === 'zh') return release.notesZh?.length ? release.notesZh : release.notes ?? []
  return release.notes?.length ? release.notes : release.notesZh ?? []
})
const checkMessage = computed(() => {
  switch (releaseCheckState.value) {
    case 'checking':
      return t('menu.static.checking')
    case 'up-to-date':
      return t('menu.static.upToDate')
    case 'available':
      return availableRelease.value
        ? t('menu.static.updateAvailable', { version: displayGameVersion(availableRelease.value.version) })
        : ''
    case 'error':
      return t('menu.static.checkFailed')
    default:
      return ''
  }
})

function openDialog(element: HTMLDialogElement | null) {
  if (element && !element.open) element.showModal()
}

function closeDialog(element: HTMLDialogElement | null) {
  if (element?.open) element.close()
}

function openVersionDialog() {
  openDialog(versionDialog.value)
}

function openConfirm(version: string | undefined = availableRelease.value?.version) {
  if (!version) return
  pendingVersion.value = version
  closeDialog(versionDialog.value)
  openDialog(confirmDialog.value)
}

function closeConfirm() {
  closeDialog(confirmDialog.value)
  pendingVersion.value = null
}

function confirmUpdate() {
  const version = pendingVersion.value
  if (!version) return
  applyStaticReleaseUpdate(version)
}

function dismissUpdate() {
  if (availableRelease.value) dismissedVersion.value = availableRelease.value.version
}

function onBackdropClick(event: MouseEvent, element: HTMLDialogElement | null) {
  if (element && event.target === element) closeDialog(element)
}

onMounted(() => {
  void checkForStaticRelease()
})
</script>

<template>
  <div class="static-release">
    <div v-if="showUpdateNotice && availableRelease" class="static-release__notice" role="status" data-static-update-notice>
      <span>{{ t('menu.static.updateNotice', { version: displayGameVersion(availableRelease.version) }) }}</span>
      <div class="static-release__notice-actions">
        <button
          class="btn primary small"
          type="button"
          data-static-update-apply
          @click="openConfirm(availableRelease.version)"
        >{{ t('menu.static.updateAction', { version: displayGameVersion(availableRelease.version) }) }}</button>
        <button class="btn small" type="button" data-static-update-later @click="dismissUpdate">
          {{ t('menu.static.updateLater') }}
        </button>
      </div>
    </div>

    <button class="main-menu__text-button static-release__trigger" type="button" data-static-version-open @click="openVersionDialog">
      {{ t('menu.static.versionLabel') }} · {{ displayGameVersion(GAME_VERSION) }}
    </button>

    <dialog
      ref="versionDialog"
      class="static-release-dialog"
      :aria-label="t('menu.versionUpdates')"
      data-static-version-dialog
      @cancel.prevent="closeDialog(versionDialog)"
      @click="onBackdropClick($event, versionDialog)"
    >
      <div class="static-release-dialog__inner">
        <header class="static-release-dialog__header">
          <div>
            <p class="main-menu__meta-label">{{ t('menu.static.versionLabel') }}</p>
            <h2>{{ t('menu.versionUpdates') }}</h2>
          </div>
          <button class="btn static-release-dialog__close" type="button" :aria-label="t('menu.static.close')" @click="closeDialog(versionDialog)">✕</button>
        </header>

        <div class="main-menu__version-card">
          <div>
            <span class="main-menu__meta-label">{{ t('menu.static.currentVersion') }}</span>
            <strong data-static-current-version :data-version-id="GAME_VERSION">{{ displayGameVersion(GAME_VERSION) }}</strong>
          </div>
          <span class="main-menu__preview-badge">{{ t('menu.preview') }}</span>
        </div>

        <div class="main-menu__update-area">
          <button
            class="btn main-menu__check-button"
            :class="{ 'is-checking': releaseCheckState === 'checking', 'is-success': releaseCheckState === 'up-to-date' }"
            type="button"
            data-static-check-update
            :disabled="releaseCheckState === 'checking'"
            @click="checkForStaticRelease()"
          >{{ releaseCheckState === 'checking' ? t('menu.static.checking') : t('menu.static.checkUpdate') }}</button>
          <p class="main-menu__update-message" role="status" data-static-update-status>{{ checkMessage }}</p>
        </div>

        <div v-if="availableRelease" class="static-release__available" data-static-release-available>
          <p>{{ t('menu.static.updateNotice', { version: displayGameVersion(availableRelease.version) }) }}</p>
          <button class="btn primary" type="button" data-static-update-apply-dialog @click="openConfirm(availableRelease.version)">
            {{ t('menu.static.updateAction', { version: displayGameVersion(availableRelease.version) }) }}
          </button>
        </div>

        <section v-if="releaseNotes.length" class="main-menu__notes-preview">
          <div class="main-menu__notes-title">
            <h3>{{ t('menu.static.releaseNotes') }}</h3>
          </div>
          <ul>
            <li v-for="note in releaseNotes" :key="note">{{ note }}</li>
          </ul>
        </section>

        <p class="main-menu__release-footnote">{{ t('menu.static.footnote', { version: displayGameVersion(GAME_VERSION) }) }}</p>
      </div>
    </dialog>

    <dialog
      ref="confirmDialog"
      class="static-release-dialog static-release-dialog--confirm"
      :aria-label="t('menu.static.updateConfirmTitle', { version: pendingVersion ? displayGameVersion(pendingVersion) : '' })"
      data-static-update-confirm
      @cancel.prevent="closeConfirm"
      @click="onBackdropClick($event, confirmDialog)"
    >
      <div class="static-release-dialog__inner">
        <h2>{{ t('menu.static.updateConfirmTitle', { version: pendingVersion ? displayGameVersion(pendingVersion) : '' }) }}</h2>
        <p class="static-release-dialog__copy">{{ t('menu.static.updateConfirmBody') }}</p>
        <div class="overlay-actions">
          <button class="btn" type="button" data-static-update-cancel @click="closeConfirm">{{ t('menu.static.updateCancel') }}</button>
          <button class="btn primary" type="button" data-static-update-confirm-apply @click="confirmUpdate">{{ t('menu.static.updateReload') }}</button>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.static-release {
  display: grid;
  justify-items: start;
  gap: 10px;
  margin-top: 14px;
}

.static-release__notice {
  display: grid;
  gap: 8px;
  width: min(420px, 100%);
  padding: 11px 13px;
  border: 1px solid rgba(242, 202, 97, .55);
  border-radius: 8px;
  background: rgba(242, 202, 97, .12);
  color: #f4e7c8;
  font-size: 12px;
  line-height: 1.5;
}

.static-release__notice-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.static-release__trigger {
  padding: 0;
}

.static-release-dialog {
  width: min(480px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  padding: 0;
  border: 1px solid rgba(202, 213, 239, .28);
  border-radius: 14px;
  background: linear-gradient(155deg, rgba(28, 33, 49, .98), rgba(15, 18, 27, .99));
  color: var(--text);
  box-shadow: 0 24px 70px rgba(0, 0, 0, .55);
}

.static-release-dialog::backdrop {
  background: rgba(4, 6, 11, .72);
}

.static-release-dialog__inner {
  display: grid;
  gap: 14px;
  padding: 20px;
  overflow: auto;
  max-height: calc(100dvh - 26px);
}

.static-release-dialog__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.static-release-dialog__header h2,
.static-release-dialog--confirm h2 {
  margin: 6px 0 0;
  color: #edf0f8;
  font-size: 20px;
}

.static-release-dialog__close {
  min-width: 34px;
  padding: 4px 9px;
}

.static-release-dialog__copy {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.55;
}

.static-release__available {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px solid rgba(242, 202, 97, .4);
  border-radius: 8px;
  background: rgba(242, 202, 97, .08);
  font-size: 12px;
  line-height: 1.5;
}

.static-release__available p {
  margin: 0;
}
</style>
