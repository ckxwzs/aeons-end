<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from 'vue'
import { MAGES, marketTemplateMissingSlots } from '@engine/data'
import { resolvePublicOrigin, useOnlineRoom } from '../game/useOnlineRoom'
import { parseTrustedOnlineTarget, type TrustedOnlineTarget, type TrustedTargetError } from '../game/online-target'
import {
  ALL_ONLINE_BOX_IDS,
  ONLINE_SEASONS,
  enabledOnlineContent,
  onlineMarketPoolSize,
  onlineMarketSetLabelKey,
  onlineMarketSlotKey,
  type OnlineSeasonDef,
} from '../game/online-content'
import { hasMessageKey, useI18n, type MessageKey } from '../i18n'
import type { NemesisDifficulty } from '@engine/types'
import { displayLocalizedMageName, displayNemesisName } from '../i18n/display'
import '../styles/online-room.css'

const emit = defineEmits<{ (event: 'close'): void }>()
const { locale, t } = useI18n()
const {
  snapshot, status, error, pending, canResume, onlineMode, onlineAvailable,
  trustedTarget, setTrustedTarget, gameVersion, gameVersionSource,
  serverVersion, create, join, resume, act, leave,
} = useOnlineRoom()

const OnlineBoard = defineAsyncComponent(() => import('./OnlineBoard.vue'))

const ROOM_CODE_PATTERN = /^[A-Z2-9]{6}$/

function readRoomCodeFromLocation(): string {
  try {
    if (typeof window === 'undefined') return ''
    const raw = new URLSearchParams(window.location.search).get('room')
    const code = raw ? raw.trim().toUpperCase() : ''
    return ROOM_CODE_PATTERN.test(code) ? code : ''
  } catch {
    return ''
  }
}

function buildInviteUrl(roomCode: string): string {
  try {
    if (!roomCode) return ''
    const origin = isStaticMode.value
      ? trustedTarget.value?.httpsOrigin ?? null
      : resolvePublicOrigin()
    if (!origin) return ''
    const url = new URL('/', origin)
    url.searchParams.set('room', roomCode)
    return url.toString()
  } catch {
    return ''
  }
}

function selectInviteLinkText() {
  try {
    const element = document.querySelector('[data-online-invite-url]')
    if (!element) return
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    if (!selection) return
    selection.removeAllRanges()
    selection.addRange(range)
  } catch {
    // Selection fallback unavailable.
  }
}

function legacyCopyInvite(value: string): boolean {
  let textarea: HTMLTextAreaElement | null = null
  try {
    textarea = document.createElement('textarea')
    textarea.value = value
    textarea.setAttribute('readonly', '')
    textarea.setAttribute('aria-hidden', 'true')
    textarea.style.position = 'fixed'
    textarea.style.top = '0'
    textarea.style.left = '0'
    textarea.style.width = '1px'
    textarea.style.height = '1px'
    textarea.style.padding = '0'
    textarea.style.border = '0'
    textarea.style.outline = '0'
    textarea.style.opacity = '0.01'
    textarea.style.fontSize = '12pt'
    const container = document.querySelector('dialog[open]') || document.body
    container.appendChild(textarea)
    textarea.focus()
    textarea.select()
    textarea.setSelectionRange(0, value.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    if (textarea?.parentNode) textarea.parentNode.removeChild(textarea)
  }
}

const dialog = ref<HTMLDialogElement | null>(null)
const selectedBoxes = ref<string[]>([...ALL_ONLINE_BOX_IDS])
const mages = ref<string[]>(['jian', 'brama'])
const nemesis = ref('rageborne')
const difficulty = ref<NemesisDifficulty>('standard')
const joinCode = ref(readRoomCodeFromLocation())
const inviteCopied = ref(false)
const inviteCopyFailed = ref(false)
const inviteUrl = computed(() => buildInviteUrl(snapshot.value?.roomCode ?? ''))
const hostInput = ref('')
const pendingTarget = ref<TrustedOnlineTarget | null>(null)
const hostError = ref<TrustedTargetError | ''>('')
const hostErrorKey = computed<MessageKey | null>(() => hostError.value
  ? `online.privateError.${hostError.value}` as MessageKey
  : null)

const enabledContent = computed(() => enabledOnlineContent(selectedBoxes.value))
const availableMages = computed(() => {
  const allowed = new Set(enabledContent.value.mages)
  return Object.keys(MAGES)
    .filter(mage => allowed.has(mage))
    .sort((a, b) => displayLocalizedMageName(a, locale.value).localeCompare(displayLocalizedMageName(b, locale.value)))
})
const availableNemeses = computed(() => enabledContent.value.nemeses
  .slice()
  .sort((a, b) => displayNemesisName(a, locale.value).localeCompare(displayNemesisName(b, locale.value))))
const enabledMarketSets = computed(() => enabledContent.value.marketSets)
const missingMarketSlots = computed(() => enabledMarketSets.value.length > 0
  ? marketTemplateMissingSlots(enabledMarketSets.value)
  : [])
const missingMarketSlotsText = computed(() => missingMarketSlots.value
  .map(slot => {
    const key = onlineMarketSlotKey(slot)
    return key ? t(key) : slot
  })
  .join(locale.value === 'zh' ? '、' : ', '))
const marketPoolSize = computed(() => onlineMarketPoolSize(enabledMarketSets.value))
const validationIssues = computed(() => {
  const issues: string[] = []
  if (availableMages.value.length < 2) issues.push(t('online.magePoolTooFew'))
  else if (mages.value.length < 2) issues.push(t('online.mageTooFew'))
  if (availableNemeses.value.length === 0) issues.push(t('online.nemesisNone'))
  else if (!nemesis.value || !availableNemeses.value.includes(nemesis.value)) issues.push(t('online.nemesisMissing'))
  if (enabledMarketSets.value.length === 0) issues.push(t('online.marketNoExpansion'))
  else if (missingMarketSlots.value.length > 0) {
    issues.push(t('online.marketUnfillable', { slots: missingMarketSlotsText.value }))
  }
  return issues
})
const isStaticMode = computed(() => onlineMode === 'static')
const canCreate = computed(() => onlineAvailable.value
  && !pending.value
  && validationIssues.value.length === 0
  && mages.value.length >= 2
  && mages.value.length <= 4
  && new Set(mages.value).size === mages.value.length
  && nemesis.value.length > 0
  && difficulty.value.length > 0)
const boardDisabled = computed(() => pending.value
  || status.value !== 'connected'
  || !snapshot.value
  || snapshot.value.connected.length < snapshot.value.view.players.length)
const errorText = computed(() => {
  if (!error.value) return ''
  const key = `online.error.${error.value}` as MessageKey
  return hasMessageKey(key) ? t(key) : `${t('online.error.unknown')} (${error.value})`
})
const statusKey = computed<MessageKey>(() => {
  if (!onlineAvailable.value && !isStaticMode.value) return 'online.status.unavailable'
  switch (status.value) {
    case 'connecting': return 'online.status.connecting'
    case 'connected': return 'online.status.connected'
    case 'reconnecting': return 'online.status.reconnecting'
    case 'closed': return 'online.status.closed'
    default: return 'online.status.idle'
  }
})

function onJoinCodeInput(event: Event) {
  joinCode.value = (event.target as HTMLInputElement).value.toUpperCase()
}

async function copyInvite() {
  const value = inviteUrl.value
  if (!value) return
  inviteCopied.value = false
  inviteCopyFailed.value = false
  let copied = false
  try {
    if (
      typeof navigator !== 'undefined'
      && navigator.clipboard
      && typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(value)
      copied = true
    }
  } catch {
    copied = false
  }
  if (!copied) copied = legacyCopyInvite(value)
  if (copied) {
    inviteCopied.value = true
    window.setTimeout(() => {
      inviteCopied.value = false
    }, 2000)
  } else {
    selectInviteLinkText()
    inviteCopyFailed.value = true
  }
}

function mageName(type: string): string {
  return displayLocalizedMageName(type, locale.value)
}

function marketSetLabel(set: string): string {
  const key = onlineMarketSetLabelKey(set)
  return key ? t(key) : set
}

function reconcileSelections() {
  const allowedMages = new Set(availableMages.value)
  const nextMages = mages.value.filter(mage => allowedMages.has(mage))
  if (nextMages.length !== mages.value.length) mages.value = nextMages
  if (!availableNemeses.value.includes(nemesis.value)) {
    nemesis.value = availableNemeses.value[0] ?? ''
  }
}

function boxSelected(boxId: string): boolean {
  return selectedBoxes.value.includes(boxId)
}

function seasonSelected(season: OnlineSeasonDef): boolean {
  return season.boxes.every(box => boxSelected(box.id))
}

function seasonPartial(season: OnlineSeasonDef): boolean {
  const count = season.boxes.filter(box => boxSelected(box.id)).length
  return count > 0 && count < season.boxes.length
}

function toggleBox(boxId: string, enabled: boolean) {
  const next = new Set(selectedBoxes.value)
  if (enabled) next.add(boxId)
  else next.delete(boxId)
  selectedBoxes.value = ALL_ONLINE_BOX_IDS.filter(id => next.has(id))
  reconcileSelections()
}

function toggleSeason(season: OnlineSeasonDef, enabled: boolean) {
  const next = new Set(selectedBoxes.value)
  for (const box of season.boxes) {
    if (enabled) next.add(box.id)
    else next.delete(box.id)
  }
  selectedBoxes.value = ALL_ONLINE_BOX_IDS.filter(id => next.has(id))
  reconcileSelections()
}

function onBoxChange(boxId: string, event: Event) {
  toggleBox(boxId, (event.target as HTMLInputElement).checked)
}

function onSeasonChange(season: OnlineSeasonDef, event: Event) {
  toggleSeason(season, (event.target as HTMLInputElement).checked)
}

function toggleMage(type: string) {
  if (mages.value.includes(type)) {
    mages.value = mages.value.filter(mage => mage !== type)
  } else if (mages.value.length < 4) {
    mages.value = [...mages.value, type]
  }
}

function randomMages() {
  const pool = [...availableMages.value]
  if (pool.length < 2) return
  const wanted = mages.value.length >= 2 && mages.value.length <= 4
    ? mages.value.length
    : Math.min(2, pool.length)
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[pool[index], pool[swap]] = [pool[swap]!, pool[index]!]
  }
  mages.value = pool.slice(0, Math.min(wanted, pool.length))
}

function randomNemesis() {
  const pool = availableNemeses.value
  if (pool.length === 0) return
  nemesis.value = pool[Math.floor(Math.random() * pool.length)]!
}

function submitCreate() {
  if (!canCreate.value) return
  void create({
    mages: [...mages.value],
    nemesis: nemesis.value,
    difficulty: difficulty.value,
    expansions: [...selectedBoxes.value],
  })
}

function submitJoin() {
  const code = joinCode.value.trim().toUpperCase()
  if (!code || pending.value || !onlineAvailable.value) return
  void join(code)
}

function resetPendingTarget() {
  pendingTarget.value = null
  hostError.value = ''
}

function inspectHostInput() {
  hostError.value = ''
  pendingTarget.value = null
  const result = parseTrustedOnlineTarget(hostInput.value)
  if (!result.ok) {
    hostError.value = result.error
    return
  }
  pendingTarget.value = result.target
}

function cancelPendingTarget() {
  pendingTarget.value = null
  hostError.value = ''
}

function confirmHostInput() {
  const target = pendingTarget.value
  if (!target) return
  pendingTarget.value = null
  hostError.value = ''
  setTrustedTarget(target)
  joinCode.value = target.roomCode
  if (target.roomCode) void join(target.roomCode)
}

function submitResume() {
  if (!canResume.value || pending.value) return
  void resume()
}

function seatConnected(seatIndex: number): boolean {
  return snapshot.value?.connected.includes(seatIndex) ?? false
}

function closeDialog() {
  dialog.value?.close()
  emit('close')
}

function onNativeClose() {
  emit('close')
}

onMounted(() => {
  void nextTick(() => {
    if (dialog.value && !dialog.value.open) dialog.value.showModal()
  })
})

watch(snapshot, value => {
  if (!value) return
  joinCode.value = ''
  inviteCopied.value = false
  inviteCopyFailed.value = false
  try {
    const url = new URL(window.location.href)
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room')
      window.history.replaceState(null, '', url.toString())
    }
  } catch {
    // Ignore history update failures.
  }
})
</script>

<template>
  <dialog
    ref="dialog"
    class="online-room"
    :aria-label="t('online.title')"
    @cancel.prevent="closeDialog"
    @close="onNativeClose"
    @keydown.stop
  >
    <div class="online-room__inner">
      <header class="online-room__header">
        <div>
          <p class="online-room__eyebrow">{{ t('online.title') }}</p>
          <h2>{{ t('online.title') }}</h2>
          <p class="online-room__subtitle">{{ t('online.subtitle') }}</p>
        </div>
        <button class="btn online-room__close" type="button" :aria-label="t('online.close')" @click="closeDialog">
          ✕
        </button>
      </header>

      <p
        class="online-room__status"
        :data-online-status="status"
        :data-online-mode="onlineMode"
        :data-online-version="gameVersion"
        :data-online-version-source="gameVersionSource"
        :data-online-server-version="serverVersion || undefined"
        aria-live="polite"
      >{{ t(statusKey) }}</p>
      <p class="online-room__meta" data-online-version-label>
        {{ t('online.version', { version: gameVersion }) }}
      </p>
      <p v-if="isStaticMode" class="online-room__notice" role="status" data-online-static-notice>
        {{ t('online.staticNotice') }}
      </p>
      <p v-if="errorText" class="online-room__error" role="alert" data-online-error>{{ errorText }}</p>

      <section v-if="snapshot" class="online-room__room">
        <div class="online-room__room-head">
          <div>
            <p class="online-room__label">{{ t('online.roomCode') }}</p>
            <strong class="online-room__code" data-online-room-code>{{ snapshot.roomCode }}</strong>
          </div>
          <button class="btn danger" type="button" data-online-leave :disabled="pending" @click="leave()">
            {{ t('online.leave') }}
          </button>
        </div>

        <div class="online-room__invite" data-online-invite>
          <p class="online-room__label">{{ t('online.invite') }}</p>
          <p class="online-room__invite-link" data-online-invite-url>{{ inviteUrl }}</p>
          <button class="btn small" type="button" data-online-copy-invite @click="copyInvite">
            {{ inviteCopied ? t('online.inviteCopied') : t('online.copyInvite') }}
          </button>
          <p v-if="inviteCopyFailed" class="online-room__hint" role="alert" data-online-invite-copy-error>
            {{ t('online.inviteCopyFailed') }}
          </p>
          <p class="online-room__hint">{{ t('online.inviteHint') }}</p>
        </div>

        <div class="online-room__seats" :aria-label="t('online.seats')">
          <p class="online-room__label">{{ t('online.seats') }}</p>
          <ul class="online-room__seat-list">
            <li
              v-for="(player, index) in snapshot.view.players"
              :key="index"
              class="online-room__seat"
              :class="{ 'is-self': index === snapshot.seatIndex }"
            >
              <span class="online-room__seat-index">{{ t('online.seat', { seat: index + 1 }) }}</span>
              <strong>{{ mageName(player.mageType) }}</strong>
              <span v-if="index === snapshot.seatIndex" class="online-room__tag">{{ t('online.you') }}</span>
              <span
                class="online-room__seat-state"
                :class="{ 'is-online': seatConnected(index) }"
              >
                {{ seatConnected(index) ? t('online.connected') : t('online.disconnected') }}
              </span>
            </li>
          </ul>
          <p v-if="boardDisabled" class="online-room__hint">{{ t('online.waiting') }}</p>
        </div>

        <OnlineBoard :snapshot="snapshot" :disabled="boardDisabled" @act="act" />
      </section>

      <template v-else>
        <section v-if="isStaticMode" class="online-room__panel" data-online-private-panel>
          <h3>{{ t('online.privateTitle') }}</h3>
          <p class="online-room__hint">{{ t('online.privateHint') }}</p>
          <form class="online-room__join" @submit.prevent="inspectHostInput">
            <label class="online-room__field">
              <span class="online-room__label">{{ t('online.privateInputLabel') }}</span>
              <input
                v-model="hostInput"
                class="online-room__input"
                type="text"
                data-online-host-input
                :placeholder="t('online.privatePlaceholder')"
                autocomplete="off"
                spellcheck="false"
                @input="resetPendingTarget"
              />
            </label>
            <button
              class="btn primary online-room__submit"
              type="submit"
              data-online-host-inspect
              :disabled="pending || !hostInput.trim()"
            >
              {{ t('online.privateInspect') }}
            </button>
          </form>
          <p v-if="hostErrorKey" class="online-room__error" role="alert" data-online-host-error>
            {{ t(hostErrorKey) }}
          </p>
          <div v-if="pendingTarget" class="online-room__target" data-online-host-target>
            <p class="online-room__label">{{ t('online.privateTargetLabel') }}</p>
            <dl class="online-room__target-list">
              <dt>{{ t('online.privateTargetHost') }}</dt>
              <dd data-online-target-host>{{ pendingTarget.host }}</dd>
              <dt>{{ t('online.privateTargetRoom') }}</dt>
              <dd data-online-target-room>{{ pendingTarget.roomCode || t('online.privateTargetNone') }}</dd>
              <dt>{{ t('online.privateTargetSocket') }}</dt>
              <dd data-online-target-socket>{{ pendingTarget.wsUrl }}</dd>
            </dl>
            <div class="online-room__target-actions">
              <button class="btn primary" type="button" data-online-host-confirm @click="confirmHostInput">
                {{ t('online.privateConfirm') }}
              </button>
              <button class="btn" type="button" data-online-host-cancel @click="cancelPendingTarget">
                {{ t('online.privateCancel') }}
              </button>
            </div>
          </div>
          <p v-if="trustedTarget" class="online-room__hint" data-online-confirmed-target>
            {{ t('online.privateConfigured', { host: trustedTarget.host }) }}
          </p>
        </section>

        <section v-if="!isStaticMode" class="online-room__panel">
          <h3>{{ t('online.createTitle') }}</h3>

          <div class="online-room__field" data-online-scope>
            <div class="online-room__field-head">
              <span class="online-room__label">{{ t('online.content') }}</span>
              <span class="online-room__hint">{{ t('online.boxCount', { count: selectedBoxes.length }) }}</span>
            </div>
            <p class="online-room__hint">{{ t('online.contentHint') }}</p>
            <div class="online-room__seasons">
              <div
                v-for="season in ONLINE_SEASONS"
                :key="season.id"
                class="online-room__season"
                :data-online-season="season.id"
              >
                <label class="online-room__check online-room__season-head">
                  <input
                    type="checkbox"
                    :checked="seasonSelected(season)"
                    :indeterminate.prop="seasonPartial(season)"
                    :data-online-season-toggle="season.id"
                    @change="onSeasonChange(season, $event)"
                  />
                  <span>{{ t(season.labelKey) }}</span>
                </label>
                <div class="online-room__boxes">
                  <label
                    v-for="box in season.boxes"
                    :key="box.id"
                    class="online-room__check online-room__box"
                    :data-online-box="box.id"
                  >
                    <input
                      type="checkbox"
                      :checked="boxSelected(box.id)"
                      @change="onBoxChange(box.id, $event)"
                    />
                    <span>{{ t(box.labelKey) }}</span>
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div class="online-room__field">
            <div class="online-room__field-head">
              <div>
                <span class="online-room__label">{{ t('online.mages') }}</span>
                <span class="online-room__hint"> · {{ t('online.magesAvailable', { count: availableMages.length }) }}</span>
              </div>
              <div class="online-room__field-head">
                <span class="online-room__hint">{{ t('online.mageCount', { count: mages.length }) }}</span>
                <button
                  class="online-room__mini-btn"
                  type="button"
                  data-online-random-mages
                  :disabled="availableMages.length < 2"
                  @click="randomMages"
                >
                  {{ t('online.randomMages') }}
                </button>
              </div>
            </div>
            <p class="online-room__hint">{{ t('online.magesHint') }}</p>
            <div class="online-room__mages" role="group" :aria-label="t('online.mages')">
              <button
                v-for="mage in availableMages"
                :key="mage"
                class="online-room__mage"
                :class="{ 'is-selected': mages.includes(mage) }"
                type="button"
                :data-online-mage="mage"
                :aria-pressed="mages.includes(mage)"
                :disabled="!mages.includes(mage) && mages.length >= 4"
                :title="mage"
                @click="toggleMage(mage)"
              >
                {{ mageName(mage) }}
              </button>
            </div>
            <p v-if="availableMages.length === 0" class="online-room__hint">{{ t('online.magePoolTooFew') }}</p>
            <p v-else-if="mages.length < 2" class="online-room__hint">{{ t('online.mageTooFew') }}</p>
          </div>

          <div class="online-room__field-row">
            <div class="online-room__field">
              <div class="online-room__field-head">
                <span class="online-room__label">{{ t('online.nemesis') }}</span>
                <button
                  class="online-room__mini-btn"
                  type="button"
                  data-online-random-nemesis
                  :disabled="availableNemeses.length === 0"
                  @click="randomNemesis"
                >
                  {{ t('online.randomNemesis') }}
                </button>
              </div>
              <select
                v-model="nemesis"
                class="online-room__select"
                data-online-nemesis
                :disabled="availableNemeses.length === 0"
              >
                <option v-if="availableNemeses.length === 0" value="">{{ t('online.nemesisNone') }}</option>
                <option v-for="option in availableNemeses" :key="option" :value="option">
                  {{ displayNemesisName(option, locale) }}
                </option>
              </select>
            </div>
            <label class="online-room__field">
              <span class="online-room__label">{{ t('online.difficulty') }}</span>
              <select v-model="difficulty" class="online-room__select" data-online-difficulty>
                <option value="beginner">{{ t('online.difficulty.beginner') }}</option>
                <option value="standard">{{ t('online.difficulty.standard') }}</option>
                <option value="increased">{{ t('online.difficulty.increased') }}</option>
                <option value="extinction">{{ t('online.difficulty.extinction') }}</option>
              </select>
            </label>
          </div>

          <div class="online-room__field" data-online-market>
            <div class="online-room__field-head">
              <span class="online-room__label">{{ t('online.market') }}</span>
              <span class="online-room__hint">{{ t('online.marketPoolCount', { count: marketPoolSize }) }}</span>
            </div>
            <p class="online-room__hint">{{ t('online.marketHint') }}</p>
            <div v-if="enabledMarketSets.length > 0" class="online-room__chips" data-online-market-sets>
              <span v-for="set in enabledMarketSets" :key="set" class="online-room__chip">
                {{ marketSetLabel(set) }}
              </span>
            </div>
            <p v-else class="online-room__hint" data-online-market-error>
              {{ t('online.marketNoExpansion') }}
            </p>
            <p
              v-if="enabledMarketSets.length > 0 && missingMarketSlots.length > 0"
              class="online-room__hint"
              data-online-market-error
            >
              {{ t('online.marketUnfillable', { slots: missingMarketSlotsText }) }}
            </p>
          </div>

          <ul v-if="validationIssues.length > 0" class="online-room__validation" data-online-validation>
            <li v-for="issue in validationIssues" :key="issue">{{ issue }}</li>
          </ul>

          <button
            class="btn primary online-room__submit"
            type="button"
            data-online-create
            :disabled="!canCreate"
            :aria-busy="pending"
            @click="submitCreate"
          >
            {{ pending ? t('online.connecting') : t('online.create') }}
          </button>
        </section>

        <section class="online-room__panel">
          <h3>{{ t('online.joinTitle') }}</h3>
          <form class="online-room__join" @submit.prevent="submitJoin">
            <label class="online-room__field">
              <span class="online-room__label">{{ t('online.code') }}</span>
              <input
                :value="joinCode"
                class="online-room__input"
                type="text"
                data-online-code
                :placeholder="t('online.codePlaceholder')"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                @input="onJoinCodeInput"
              />
            </label>
            <button
              class="btn primary online-room__submit"
              type="submit"
              data-online-join
              :disabled="pending || !joinCode.trim() || !onlineAvailable"
            >
              {{ t('online.join') }}
            </button>
          </form>
        </section>

        <section class="online-room__panel">
          <h3>{{ t('online.resumeTitle') }}</h3>
          <p class="online-room__hint">{{ t('online.resumeHint') }}</p>
          <button
            class="btn online-room__submit"
            type="button"
            data-online-resume
            :disabled="!canResume || pending || !onlineAvailable"
            @click="submitResume"
          >
            {{ t('online.resume') }}
          </button>
        </section>
      </template>
    </div>
  </dialog>
</template>
