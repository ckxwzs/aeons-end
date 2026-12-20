<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { cardImageUrl, cardThumbUrl, playerCardBackUrl } from '../card-images'
import { animateCardFlight } from '../game/card-flight'
import type { CardFlightSnapshot } from '../game/card-flight'
import { animateCardMotionFlight } from '../game/card-motion-flight'
import { resolveCardFlightTiming, resolveCardMotionPolicy } from '../game/card-motion-policy'
import { createCardMotionQueue } from '../game/card-motion-queue'
import { playSound, type Sound } from '../game/useAudio'
import { useUiPreferences } from '../game/useUiPreferences'
import { useI18n } from '../i18n'
import type {
  BoardCardEvent,
  BoardCardEventBatch,
  BoardFeedbackEvent,
  BoardSnapshot,
} from './battle-board/types'

const props = defineProps<{
  snapshot: BoardSnapshot
  stage?: HTMLElement | null
}>()

const { t } = useI18n()
const { motion, reducedMotion } = useUiPreferences()

const ZONE_NAMES: Record<string, string> = {
  hand: 'hand',
  deck: 'deck',
  discard: 'discard',
  played_this_turn: 'played',
  swap_zone: 'swap',
  specific_deck: 'specific_deck',
  player_cards_in_play: 'player_cards_in_play',
  breach: 'breach',
  develop: 'develop',
  supply: 'supply',
  nemesis_deck: 'nemesis_deck',
  nemesis_discard: 'nemesis_discard',
  nemesis_play_area: 'nemesis_play_area',
  nemesis_set_aside: 'nemesis_set_aside',
  nemesis_card_stack: 'nemesis_card_stack',
  corruption_deck: 'corruption_deck',
  strike_deck: 'strike_deck',
  strike_discard: 'strike_discard',
  trinket_deck: 'trinket_deck',
  destroyed: 'destroyed',
  temporary: 'conjure',
}

const REASON_SOUNDS: Record<string, Sound> = {
  play: 'play',
  prep_spell: 'play',
  cast_spell: 'cast',
  buy: 'buy',
  discard: 'discard',
  discard_cost: 'discard',
  discard_phase: 'discard',
  destroy: 'destroy',
  draw: 'draw',
  reveal: 'reveal',
  gain: 'aether',
  develop: 'buy',
  recall: 'discard',
  swap: 'discard',
  return: 'discard',
  nemesis_turn: 'reveal',
  setup: 'draw',
  shuffle: 'discard',
  reorder: 'discard',
  temporary: 'aether',
  effect: 'play',
}

interface FeedbackItem {
  id: number
  kind: string
  targetId: string
  amount: number
  left: number
  top: number
  width: number
  height: number
  stackIndex: number
}

const queue = createCardMotionQueue()
const status = ref<'idle' | 'playing' | 'resync'>('idle')
const lastSeq = ref<number | null>(null)
const resyncCount = ref(0)
const playedEventCount = ref(0)
const feedbackItems = ref<FeedbackItem[]>([])
const motionTargets = new Set<HTMLElement>()
const feedbackTimers = new Map<number, ReturnType<typeof setTimeout>>()
const playedEventKeys = new Set<string>()
let feedbackCounter = 0
let playbackGeneration = 0
let pendingBatches = 0
let currentRoomKey = ''
let baselinePending = true
let connectionInterrupted = false
let statusObserver: MutationObserver | null = null

const SESSION_STORAGE_KEY = 'aeonsEnd.onlineMotion.v1'

function readSessionSeq(key: string): number | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { key?: unknown; seq?: unknown }
    if (parsed.key === key && typeof parsed.seq === 'number' && Number.isInteger(parsed.seq)) {
      return parsed.seq
    }
  } catch {
    // Session storage may be unavailable.
  }
  return null
}

function writeSessionSeq(key: string, seq: number) {
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ key, seq }))
  } catch {
    // Keep the in-memory dedupe state when storage is blocked.
  }
}

function rootNode(): ParentNode {
  return props.stage ?? document
}

function queryElement(selector: string, root: ParentNode = rootNode()): HTMLElement | null {
  try {
    return root.querySelector<HTMLElement>(selector)
  } catch {
    return null
  }
}

function escapeSelector(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value)
  return value.replace(/["\\]/g, '\\$&')
}

function playerSeat(playerId: string | null | undefined): number {
  if (!playerId) return -1
  const players = Array.isArray(props.snapshot.view.players) ? props.snapshot.view.players : []
  return players.findIndex((player) => player.id === playerId)
}

function selfPlayerId(): string | undefined {
  const players = Array.isArray(props.snapshot.view.players) ? props.snapshot.view.players : []
  return players[props.snapshot.seatIndex]?.id
}

function seatPanel(seat: number): HTMLElement | null {
  if (seat < 0) return null
  return queryElement(`[data-online-player="${seat}"]`)
}

function seatButton(seat: number): HTMLElement | null {
  if (seat < 0) return null
  return queryElement(`[data-online-seat="${seat}"]`)
}

function boardFallback(): HTMLElement | null {
  const root = rootNode()
  return queryElement('[data-online-board]', root) ??
    (root === document ? document.querySelector<HTMLElement>('[data-online-board]') : null)
}

function resolveZoneElement(address: BoardCardEvent['source'], cardId?: string): HTMLElement | null {
  const root = rootNode()
  const board = boardFallback()
  if (!address) return board
  const seat = playerSeat(address.ownerId)
  const panel = seatPanel(seat)
  const button = seatButton(seat)
  switch (address.zone) {
    case 'hand': {
      if (address.ownerId === selfPlayerId()) {
        const card = cardId
          ? queryElement(`[data-online-hand] [data-online-card-id="${escapeSelector(cardId)}"]`, root)
          : null
        return card ?? queryElement('[data-online-hand]', root) ?? panel ?? board
      }
      return panel?.querySelector<HTMLElement>('[data-online-opponent-hand]') ?? button ?? panel ?? board
    }
    case 'played_this_turn': {
      const card = panel && cardId
        ? panel.querySelector<HTMLElement>(`[data-online-played] [data-battle-card-id="${escapeSelector(cardId)}"]`)
        : null
      return card ?? panel?.querySelector<HTMLElement>('[data-online-played]') ?? panel ?? button ?? board
    }
    case 'breach': {
      const match = typeof address.zoneId === 'string' ? /:breach:(\d+)/.exec(address.zoneId) : null
      const breach = match && panel ? panel.querySelector<HTMLElement>(`[data-online-breach="${match[1]}"]`) : null
      return breach ?? panel?.querySelector<HTMLElement>('[data-online-prepped]') ?? panel ?? button ?? board
    }
    case 'player_cards_in_play': {
      const card = panel && cardId
        ? panel.querySelector<HTMLElement>(`.ob-inplay-section [data-battle-card-id="${escapeSelector(cardId)}"]`)
        : null
      return card ?? panel?.querySelector<HTMLElement>('.ob-inplay-section') ?? panel ?? button ?? board
    }
    case 'supply': {
      const card = cardId
        ? queryElement(`[data-supply-card-id="${escapeSelector(cardId)}"]`, root)
        : null
      return card ?? queryElement('[data-battle-pile-index]', root) ??
        queryElement('[data-online-market]', root) ??
        queryElement('[data-battle-market]', root) ?? board
    }
    case 'develop':
      return queryElement('[data-online-market]', root) ??
        queryElement('[data-battle-market]', root) ?? board
    case 'nemesis_play_area': {
      const card = cardId
        ? queryElement(`[data-online-nemesis-card="${escapeSelector(cardId)}"]`, root)
        : null
      return card ?? queryElement('[data-online-nemesis-play]', root) ??
        queryElement('[data-online-nemesis]', root) ?? board
    }
    case 'nemesis_set_aside':
      return queryElement('[data-online-set-aside]', root) ?? queryElement('[data-online-nemesis]', root) ?? board
    case 'strike_deck':
      return queryElement('[data-online-specific-deck]', root) ??
        queryElement('[data-online-nemesis]', root) ?? board
    case 'strike_discard':
      return queryElement('[data-online-specific-discard]', root) ??
        queryElement('[data-online-nemesis]', root) ?? board
    case 'nemesis_deck':
    case 'nemesis_discard':
    case 'corruption_deck':
      return queryElement('[data-online-nemesis]', root) ?? board
    case 'trinket_deck':
      return queryElement('[data-online-market]', root) ??
        queryElement('[data-battle-market]', root) ?? board
    case 'temporary':
      return queryElement('[data-online-nemesis]', root) ?? board
    case 'destroyed':
      return null
    case 'deck':
    case 'discard':
    case 'swap_zone':
    case 'specific_deck':
      return panel ?? button ?? board
    default:
      return panel ?? board
  }
}

function elementRect(element: HTMLElement | null): DOMRect | null {
  if (!element) return null
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return rect
}

function compactRect(rect: DOMRect | null): { left: number; top: number; width: number; height: number } {
  if (rect && rect.width <= 260 && rect.height <= 360) {
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  }
  if (rect) {
    const width = Math.min(92, Math.max(56, rect.width * 0.5))
    const height = Math.min(126, Math.max(76, rect.height * 0.6))
    return {
      left: rect.left + (rect.width - width) / 2,
      top: rect.top + (rect.height - height) / 2,
      width,
      height,
    }
  }
  const width = 88
  const height = 122
  return {
    left: Math.max(8, window.innerWidth / 2 - width / 2),
    top: Math.max(8, window.innerHeight / 2 - height / 2),
    width,
    height,
  }
}

function destroyedRect(): { left: number; top: number; width: number; height: number } {
  const width = 72
  const height = 100
  return {
    left: Math.max(8, window.innerWidth - width - 28),
    top: Math.max(8, window.innerHeight - height - 36),
    width,
    height,
  }
}

function createVirtualTarget(rect: { left: number; top: number; width: number; height: number }): HTMLElement {
  const target = document.createElement('div')
  target.className = 'online-motion-target'
  target.dataset.onlineMotionTarget = 'true'
  target.setAttribute('aria-hidden', 'true')
  Object.assign(target.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    pointerEvents: 'none',
    opacity: '0',
  })
  document.body.append(target)
  motionTargets.add(target)
  return target
}

function destinationTarget(
  address: BoardCardEvent['destination'],
  event: BoardCardEvent,
): { element: HTMLElement | null; mode?: 'overlay'; cleanup: () => void } {
  const removeTarget = (target: HTMLElement) => {
    target.remove()
    motionTargets.delete(target)
  }
  if (event.kind === 'destroy' || (address && address.zone === 'destroyed')) {
    const virtual = createVirtualTarget(destroyedRect())
    return { element: virtual, mode: 'overlay', cleanup: () => removeTarget(virtual) }
  }
  const element = resolveZoneElement(address, event.cardId)
  const rect = elementRect(element)
  if (element && rect && rect.width <= 280 && rect.height <= 360) {
    return { element, cleanup: () => undefined }
  }
  const virtual = createVirtualTarget(compactRect(rect))
  return { element: virtual, mode: 'overlay', cleanup: () => removeTarget(virtual) }
}

function createFlight(rect: { left: number; top: number; width: number; height: number }, event: BoardCardEvent): CardFlightSnapshot {
  const clone = document.createElement('div')
  clone.className = 'card-flight-clone online-motion-flight'
  clone.dataset.onlineMotionFlight = 'true'
  clone.setAttribute('aria-hidden', 'true')
  const image = document.createElement('img')
  image.alt = ''
  image.draggable = false
  const hidden = event.hidden === true || !event.cardId
  const source = hidden ? playerCardBackUrl() : (cardThumbUrl(event.cardId!) ?? cardImageUrl(event.cardId!))
  image.src = source || playerCardBackUrl()
  image.style.width = '100%'
  image.style.height = '100%'
  image.style.objectFit = 'cover'
  image.style.display = 'block'
  clone.append(image)
  return { clone, ...rect }
}

function animationsDisabled(): boolean {
  if (reducedMotion.value || motion.value === 'instant') return true
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true
  return false
}

function playBatchSounds(events: BoardCardEvent[], feedback: BoardFeedbackEvent[]) {
  const played = new Set<Sound>()
  const playOnce = (sound: Sound | undefined) => {
    if (!sound || played.has(sound)) return
    played.add(sound)
    playSound(sound)
  }
  for (const event of events) playOnce(REASON_SOUNDS[event.reason])
  for (const item of feedback) {
    if (item.kind === 'damage') playOnce('damage')
    else if (item.kind === 'healing') playOnce('heal')
    else if (item.kind === 'charge') playOnce('charge')
  }
}

function feedbackAnchor(item: BoardFeedbackEvent): HTMLElement | null {
  const root = rootNode()
  if (item.kind === 'charge' && item.playerId) {
    const seat = playerSeat(item.playerId)
    return (seat >= 0 ? queryElement(`[data-online-player="${seat}"] [data-online-player-charge]`, root) : null) ??
      seatButton(seat) ?? seatPanel(seat) ?? boardFallback()
  }
  const targetId = typeof item.targetId === 'string' ? item.targetId : ''
  if (targetId.startsWith('player:')) {
    const seat = playerSeat(targetId.slice('player:'.length))
    return (seat >= 0 ? queryElement(`[data-online-player="${seat}"] [data-online-player-life]`, root) : null) ??
      seatButton(seat) ?? seatPanel(seat) ?? boardFallback()
  }
  if (targetId === 'gravehold') {
    return queryElement('[data-online-gravehold]', root) ??
      queryElement('[data-online-board] .ob-header', root) ?? boardFallback()
  }
  if (targetId.startsWith('minion:') || targetId.startsWith('sub-board:')) {
    return queryElement('[data-online-nemesis-play]', root) ??
      queryElement('[data-online-nemesis] .ob-subboard', root) ??
      queryElement('[data-online-nemesis]', root) ?? boardFallback()
  }
  return queryElement('[data-online-nemesis] .ob-nemesis__mat-frame', root) ??
    queryElement('[data-online-nemesis]', root) ?? boardFallback()
}

function scheduleFeedback(feedback: BoardFeedbackEvent[]) {
  if (!feedback.length) return
  for (const item of feedback) {
    if (!item || typeof item !== 'object') continue
    const amount = typeof item.amount === 'number' && Number.isFinite(item.amount)
      ? Math.abs(Math.floor(item.amount))
      : 0
    if (amount <= 0) continue
    if (!['damage', 'healing', 'charge'].includes(item.kind)) continue
    const anchor = feedbackAnchor(item)
    const rect = elementRect(anchor)
    const width = Math.max(48, rect ? Math.min(rect.width, 160) : 64)
    const height = Math.max(26, rect ? Math.min(rect.height, 80) : 32)
    const left = rect ? rect.left + (rect.width - width) / 2 : window.innerWidth / 2 - width / 2
    const top = rect ? rect.top + (rect.height - height) / 2 : window.innerHeight / 2 - height / 2
    const targetId = item.kind === 'charge'
      ? (item.playerId ?? '')
      : (item.targetId ?? '')
    const stackIndex = feedbackItems.value.filter((entry) =>
      entry.kind === item.kind && entry.targetId === targetId).length
    feedbackCounter += 1
    const entry: FeedbackItem = {
      id: feedbackCounter,
      kind: item.kind,
      targetId,
      amount,
      left,
      top,
      width,
      height,
      stackIndex,
    }
    feedbackItems.value = [...feedbackItems.value, entry]
    const timer = setTimeout(() => {
      feedbackTimers.delete(entry.id)
      feedbackItems.value = feedbackItems.value.filter((candidate) => candidate.id !== entry.id)
    }, 1500)
    feedbackTimers.set(entry.id, timer)
  }
}

function clearFeedback() {
  for (const timer of feedbackTimers.values()) clearTimeout(timer)
  feedbackTimers.clear()
  feedbackItems.value = []
}

function cancelPlayback() {
  playbackGeneration += 1
  pendingBatches = 0
  queue.cancelAll()
  clearFeedback()
  for (const target of motionTargets) target.remove()
  motionTargets.clear()
}

function isPlaybackCurrent(generation: number): boolean {
  return generation === playbackGeneration
}

function readConnectionStatus(): string | null {
  try {
    return typeof document !== 'undefined'
      ? document.querySelector('[data-online-status]')?.getAttribute('data-online-status') ?? null
      : null
  } catch {
    return null
  }
}

function observeConnectionStatus() {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
  statusObserver = new MutationObserver(() => {
    const value = readConnectionStatus()
    if (value !== null && value !== 'connected') connectionInterrupted = true
  })
  statusObserver.observe(document.documentElement, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-online-status'],
  })
  const current = readConnectionStatus()
  if (current !== null && current !== 'connected') connectionInterrupted = true
}

async function animateEvent(snapshot: BoardSnapshot, event: BoardCardEvent, generation: number) {
  if (!isPlaybackCurrent(generation)) return
  if (!['move', 'create', 'temporary', 'destroy'].includes(event.kind)) return
  const destinationZone = event.kind === 'destroy' ? 'destroyed' : ZONE_NAMES[event.destination?.zone ?? '']
  const sourceZone = ZONE_NAMES[event.source?.zone ?? ''] ??
    (event.kind === 'create' ? 'supply' : undefined)
  if (!destinationZone || !sourceZone) return
  const sourceElement = resolveZoneElement(event.source, event.cardId)
  const sourceRect = compactRect(elementRect(sourceElement))
  const target = destinationTarget(event.destination, event)
  if (!target.element) return
  const policy = resolveCardMotionPolicy({
    sourceZone,
    destinationZone,
    reason: event.reason,
    targetIsNewCard: true,
  })
  const timing = resolveCardFlightTiming(policy.timing)
  if (timing.duration <= 0 || animationsDisabled()) {
    target.cleanup()
    return
  }
  const flight = createFlight(sourceRect, event)
  const isCurrent = () => isPlaybackCurrent(generation)
  const hidden = event.hidden === true || !event.cardId
  try {
    if (hidden) {
      await animateCardFlight(flight, target.element, {
        timing: policy.timing,
        destinationMode: target.mode ?? 'overlay',
        isCurrent,
      })
    } else {
      await animateCardMotionFlight({
        cardId: event.cardId!,
        sourceZone,
        destinationZone,
        reason: event.reason,
        flight,
        destination: target.element,
        destinationMode: target.mode ?? policy.destinationMode,
        timing: policy.timing,
        targetIsNewCard: true,
        isCurrent,
      })
    }
  } finally {
    target.cleanup()
  }
}

function playBatch(snapshot: BoardSnapshot, events: BoardCardEvent[], feedback: BoardFeedbackEvent[]) {
  playBatchSounds(events, feedback)
  scheduleFeedback(feedback)
  if (!events.length) {
    status.value = 'idle'
    return
  }
  playedEventCount.value += events.length
  if (animationsDisabled()) {
    status.value = 'idle'
    return
  }
  const generation = playbackGeneration
  const animatable = events.filter((event) =>
    ['move', 'create', 'temporary', 'destroy'].includes(event.kind))
  if (!animatable.length) {
    status.value = 'idle'
    return
  }
  status.value = 'playing'
  pendingBatches += 1
  const task = queue.enqueue(async () => {
    for (const event of animatable) {
      if (!isPlaybackCurrent(generation)) break
      await animateEvent(snapshot, event, generation)
    }
  })
  void task.then(
    () => {
      if (generation !== playbackGeneration) return
      pendingBatches = Math.max(0, pendingBatches - 1)
      if (pendingBatches === 0 && status.value === 'playing') status.value = 'idle'
    },
    () => {
      if (generation !== playbackGeneration) return
      pendingBatches = Math.max(0, pendingBatches - 1)
      if (pendingBatches === 0 && status.value === 'playing') status.value = 'idle'
    },
  )
}

function validateBatch(batch: BoardCardEventBatch, snapshot: BoardSnapshot): BoardCardEvent[] | null {
  if (!batch || !Array.isArray(batch.events)) return null
  const batchSeq = typeof batch.seq === 'number'
    ? batch.seq
    : (typeof batch.actionSeq === 'number' ? batch.actionSeq : undefined)
  if (batchSeq !== undefined && batchSeq !== snapshot.seq) return null
  const seen = new Set<number>()
  const ordered: BoardCardEvent[] = []
  for (const raw of batch.events) {
    if (!raw || typeof raw !== 'object') continue
    if (!Number.isInteger(raw.seq) || raw.seq <= 0) return null
    if (seen.has(raw.seq)) continue
    seen.add(raw.seq)
    ordered.push(raw)
  }
  ordered.sort((left, right) => left.seq - right.seq)
  for (let index = 0; index < ordered.length; index += 1) {
    if (ordered[index].seq !== index + 1) return null
  }
  const fresh: BoardCardEvent[] = []
  for (const event of ordered) {
    const key = `${snapshot.roomCode}:${snapshot.seatIndex}:${snapshot.seq}:${event.seq}`
    if (playedEventKeys.has(key)) continue
    playedEventKeys.add(key)
    fresh.push(event)
  }
  return fresh
}

function resync(snapshot: BoardSnapshot, reason: string) {
  cancelPlayback()
  lastSeq.value = snapshot.seq
  writeSessionSeq(currentRoomKey, snapshot.seq)
  status.value = 'resync'
  resyncCount.value += 1
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aeons-online-motion-resync', {
      detail: { roomCode: snapshot.roomCode, seatIndex: snapshot.seatIndex, seq: snapshot.seq, reason },
    }))
  }
}

function handleSnapshot(snapshot: BoardSnapshot, reconnectLike = false) {
  const key = `${snapshot.roomCode}:${snapshot.seatIndex}`
  if (key !== currentRoomKey) {
    cancelPlayback()
    currentRoomKey = key
    playedEventKeys.clear()
    baselinePending = true
    connectionInterrupted = false
    lastSeq.value = null
    status.value = 'idle'
  }
  if (baselinePending) {
    baselinePending = false
    connectionInterrupted = false
    lastSeq.value = snapshot.seq
    writeSessionSeq(key, snapshot.seq)
    return
  }
  if (lastSeq.value === null) {
    connectionInterrupted = false
    lastSeq.value = snapshot.seq
    writeSessionSeq(key, snapshot.seq)
    return
  }
  if (snapshot.seq < lastSeq.value || snapshot.seq === lastSeq.value) {
    // Stale and duplicate snapshots never replay events.
    connectionInterrupted = false
    return
  }
  if (reconnectLike || connectionInterrupted) {
    connectionInterrupted = false
    cancelPlayback()
    lastSeq.value = snapshot.seq
    writeSessionSeq(key, snapshot.seq)
    status.value = 'idle'
    return
  }
  const stored = readSessionSeq(key)
  if (stored !== null && snapshot.seq <= stored) {
    lastSeq.value = snapshot.seq
    return
  }
  const expected = lastSeq.value + 1
  if (snapshot.seq > expected) {
    resync(snapshot, 'seq-gap')
    return
  }
  const batch = snapshot.view.cardEvents
  if (!batch) {
    lastSeq.value = snapshot.seq
    writeSessionSeq(key, snapshot.seq)
    status.value = 'idle'
    return
  }
  const events = validateBatch(batch, snapshot)
  if (events === null) {
    resync(snapshot, 'event-seq')
    return
  }
  lastSeq.value = snapshot.seq
  writeSessionSeq(key, snapshot.seq)
  const feedback = Array.isArray(batch.feedback) ? batch.feedback : []
  playBatch(snapshot, events, feedback)
}

watch(
  () => [props.snapshot.roomCode, props.snapshot.seatIndex, props.snapshot.seq] as const,
  () => {
    const statusValue = readConnectionStatus()
    const reconnectLike = statusValue !== null && statusValue !== 'connected'
    const snapshot = props.snapshot
    void nextTick().then(() => handleSnapshot(snapshot, reconnectLike))
  },
  { immediate: true },
)

onMounted(() => {
  observeConnectionStatus()
})

onBeforeUnmount(() => {
  statusObserver?.disconnect()
  statusObserver = null
  cancelPlayback()
  for (const target of motionTargets) target.remove()
  motionTargets.clear()
  for (const timer of feedbackTimers.values()) clearTimeout(timer)
  feedbackTimers.clear()
  if (typeof document !== 'undefined') {
    for (const clone of document.querySelectorAll<HTMLElement>('[data-online-motion-flight="true"]')) {
      clone.remove()
    }
  }
})
</script>

<template>
  <Teleport to="body">
    <div
      class="online-motion-layer"
      :class="{ 'is-reduced': reducedMotion || motion === 'instant' }"
      data-online-motion
      :data-online-motion-status="status"
      :data-online-motion-seq="lastSeq ?? ''"
      :data-online-motion-events="playedEventCount"
      :data-online-motion-resync="resyncCount"
      aria-hidden="true"
    >
      <div
        v-for="item in feedbackItems"
        :key="item.id"
        class="online-feedback"
        :class="[`online-feedback--${item.kind}`, { 'is-stacked': item.stackIndex > 0 }]"
        :data-online-feedback="item.kind"
        :data-online-feedback-target="item.targetId"
        :data-online-feedback-amount="item.amount"
        :style="{
          left: `${item.left}px`,
          top: `${item.top}px`,
          width: `${item.width}px`,
          height: `${item.height}px`,
          '--online-feedback-stack': item.stackIndex,
        }"
      >
        <span class="online-feedback__aura" />
        <span class="online-feedback__number">
          {{ item.kind === 'damage' ? '−' : '+' }}{{ item.amount }}
        </span>
        <span v-if="item.kind === 'charge'" class="online-feedback__label">{{ t('online.charge') }}</span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.online-motion-layer {
  position: fixed;
  inset: 0;
  z-index: var(--z-damage-feedback);
  overflow: hidden;
  pointer-events: none;
}

.online-feedback {
  position: fixed;
  pointer-events: none;
  border-radius: 8px;
}

.online-feedback__aura {
  position: absolute;
  inset: -2px;
  border: 1px solid rgba(255, 164, 150, .62);
  border-radius: inherit;
  background: radial-gradient(ellipse at 50% 50%, rgba(255, 87, 77, .2), rgba(255, 87, 77, 0) 74%);
  box-shadow: 0 0 18px rgba(255, 76, 72, .22), inset 0 0 16px rgba(255, 76, 72, .16);
  animation: online-feedback-aura 540ms cubic-bezier(.18, .72, .24, 1) both;
}

.online-feedback__number {
  position: absolute;
  top: calc(-4px - var(--online-feedback-stack, 0) * 15px);
  right: 5px;
  display: grid;
  min-width: 46px;
  height: 28px;
  place-items: center;
  padding: 0 8px;
  border: 1px solid rgba(255, 227, 222, .82);
  border-radius: 999px;
  background: linear-gradient(145deg, #ff786c, #c93246 72%);
  color: #fff;
  box-shadow: 0 5px 18px rgba(67, 8, 20, .42), 0 0 16px rgba(255, 76, 72, .3);
  font-size: 15px;
  font-weight: 850;
  line-height: 1;
  text-shadow: 0 1px 2px rgba(56, 0, 12, .5);
  animation: online-feedback-number 1500ms cubic-bezier(.16, .76, .28, 1) both;
}

.online-feedback--healing .online-feedback__aura {
  border-color: rgba(184, 255, 205, .75);
  background: radial-gradient(ellipse at 50% 50%, rgba(78, 218, 133, .22), rgba(78, 218, 133, 0) 74%);
  box-shadow: 0 0 18px rgba(70, 220, 130, .25), inset 0 0 16px rgba(70, 220, 130, .18);
}

.online-feedback--healing .online-feedback__number {
  border-color: rgba(214, 255, 225, .88);
  background: linear-gradient(145deg, #69d68b, #27975a 72%);
  box-shadow: 0 5px 18px rgba(8, 55, 25, .42), 0 0 16px rgba(70, 220, 130, .3);
  text-shadow: 0 1px 2px rgba(0, 35, 12, .5);
}

.online-feedback--charge .online-feedback__aura {
  border-color: rgba(190, 226, 255, .75);
  background: radial-gradient(ellipse at 50% 50%, rgba(86, 164, 255, .22), rgba(86, 164, 255, 0) 74%);
  box-shadow: 0 0 18px rgba(86, 164, 255, .25), inset 0 0 16px rgba(86, 164, 255, .18);
}

.online-feedback--charge .online-feedback__number {
  border-color: rgba(214, 236, 255, .88);
  background: linear-gradient(145deg, #5fa8f2, #2770b8 72%);
  box-shadow: 0 5px 18px rgba(8, 30, 55, .42), 0 0 16px rgba(86, 164, 255, .3);
  text-shadow: 0 1px 2px rgba(0, 20, 40, .5);
}

.online-feedback__label {
  position: absolute;
  top: 30px;
  right: 5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(8, 18, 32, .82);
  color: #dcefff;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

@keyframes online-feedback-aura {
  0% { opacity: 0; transform: scale(.965); }
  18% { opacity: 1; transform: scale(1); }
  48% { opacity: .78; transform: scale(1.012); }
  100% { opacity: 0; transform: scale(1.035); }
}

@keyframes online-feedback-number {
  0% { opacity: 0; transform: translateY(6px) scale(.78); }
  14% { opacity: 1; transform: translateY(0) scale(1.06); }
  30% { opacity: 1; transform: translateY(-2px) scale(1); }
  100% { opacity: 0; transform: translateY(-28px) scale(.96); }
}

.is-reduced .online-feedback__aura,
.is-reduced .online-feedback__number {
  animation-duration: 1ms;
}

@media (prefers-reduced-motion: reduce) {
  .online-feedback__aura,
  .online-feedback__number {
    animation-duration: 1ms;
  }
}
</style>
