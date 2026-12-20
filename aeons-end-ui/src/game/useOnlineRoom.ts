import { computed, getCurrentScope, onScopeDispose, ref } from 'vue'
import { resolveLegacyOnlineUrl } from './online-loopback'
import type { TrustedOnlineTarget } from './online-target'

export interface OnlineAction {
  type: string
  args: unknown[]
}

export interface OnlineBreach {
  status: string
  preppedSpells: string[]
  preppedSpellPartnerBreaches?: Array<number | null>
}

export interface OnlinePlayer {
  id: string
  mageType: string
  hp: number
  charges: number
  aether: number
  handCount: number
  deckCount: number
  discardCount: number
  playedThisTurn: string[]
  breaches: OnlineBreach[]
  hand?: string[]
}

export interface OnlineNemesisCard {
  cardId: string
  lifeTokens: number
  powerTokens: number
  minionTag?: string
}

export interface OnlineSubBoardToken {
  tokenId: string
  regionId: string
  lifeTokens?: number
  maxLifeTokens?: number
}

export interface OnlineNemesis {
  type: string
  hp: number
  deckCount: number
  playArea: OnlineNemesisCard[]
  subBoardTokens?: OnlineSubBoardToken[]
  specificDeckCount?: number
  specificDiscardCount?: number
}

export interface OnlineSupplyPile {
  cardId: string
  remaining: number
}

export interface OnlineChoiceOption {
  id: string
  label: string
  labelKey?: string
  regionId?: string
  labelParams?: Record<string, string | number>
}

export interface OnlineChoiceCard {
  index: number
  cardId: string
  instanceId?: string
}

export interface OnlinePowerTarget {
  instanceId: string
  cardId: string
  position: number
}

export interface OnlineChoice {
  kind: string
  promptKey?: string
  promptParams?: Record<string, string | number>
  options?: OnlineChoiceOption[]
  cardId?: string
  cards?: OnlineChoiceCard[]
  destination?: string
  total?: number
  remaining?: number
  reorderable?: boolean
}

export interface OnlineView {
  currentTurn: string
  currentPhase: string
  gameOver: boolean
  winner: 'players' | 'nemesis' | null
  graveholdHp: number
  nemesis: OnlineNemesis
  players: OnlinePlayer[]
  supply: OnlineSupplyPile[]
  actions: OnlineAction[]
  choice?: OnlineChoice
  powerTargets?: OnlinePowerTarget[]
  specificPurchase?: string
}

export interface OnlineSnapshot {
  type: 'state'
  roomCode: string
  seatIndex: number
  seq: number
  connected: number[]
  view: OnlineView
}

export type OnlineStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed'

export interface OnlineRoomConfig {
  mages: string[]
  nemesis: string
  difficulty: string
  expansions?: string[]
}

interface SeatCredential {
  roomCode: string
  token: string
  seatIndex: number
}

type ConnectKind = 'create' | 'join' | 'resume' | 'reconnect'

interface QueuedAct {
  requestId: string
  command: OnlineAction
  expectedSeq: number | null
  awaitingAck: boolean
  resolve: (ok: boolean) => void
}

export const GAME_VERSION = import.meta.env.VITE_GAME_VERSION || 'preview-13'
export const GAME_VERSION_SOURCE = 'build' as const

const IS_STATIC_BUILD = import.meta.env.MODE === 'static' || import.meta.env.MODE === 'pages'
const SAME_ORIGIN_WS_PATH = '/ws'
const STORAGE_KEY_PREFIX = 'aeons-end-online-seat:v2:'
const LEGACY_STORAGE_KEY = 'aeons-end-online-seat'
const MAX_RECONNECT_ATTEMPTS = 5
const RECONNECT_DELAYS = [250, 500, 1000, 2000, 4000]
const HEARTBEAT_INTERVAL_MS = 15000
const HEARTBEAT_TIMEOUT_MS = 10000
const SOCKET_OPEN = 1

export type OnlineMode = 'static' | 'same-origin' | 'loopback'

export interface OnlineEndpoint {
  mode: OnlineMode
  url: string | null
}

function readRuntimeConfig(): Record<string, unknown> | null {
  try {
    if (typeof window === 'undefined') return null
    const raw = (window as unknown as { __AEONS_END_RUNTIME__?: unknown }).__AEONS_END_RUNTIME__
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    return raw as Record<string, unknown>
  } catch {
    return null
  }
}

export function resolvePublicOrigin(): string | null {
  const runtime = readRuntimeConfig()
  if (runtime) {
    const raw = runtime.publicOrigin
    if (typeof raw === 'string' && raw.length > 0) {
      try {
        const parsed = new URL(raw)
        if (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:')
          && !parsed.username
          && !parsed.password
          && parsed.pathname === '/'
          && !parsed.search
          && !parsed.hash
        ) {
          return parsed.origin
        }
      } catch {
        // Fall back to the page origin below.
      }
    }
  }
  try {
    if (typeof window !== 'undefined') {
      const origin = window.location?.origin
      if (typeof origin === 'string' && origin.length > 0 && origin !== 'null') {
        return new URL(origin).origin
      }
    }
  } catch {
    // Page origin unavailable.
  }
  return null
}

export function resolveOnlineEndpoint(): OnlineEndpoint {
  if (IS_STATIC_BUILD) return { mode: 'static', url: null }
  if (typeof window !== 'undefined') {
    const runtime = readRuntimeConfig()
    if (
      runtime
      && runtime.onlineMode === 'same-origin'
      && runtime.wsPath === SAME_ORIGIN_WS_PATH
      && typeof window.location?.host === 'string'
      && window.location.host.length > 0
    ) {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      return {
        mode: 'same-origin',
        url: `${protocol}//${window.location.host}${SAME_ORIGIN_WS_PATH}`,
      }
    }
  }
  const legacyUrl = resolveLegacyOnlineUrl()
  if (legacyUrl) return { mode: 'loopback', url: legacyUrl }
  return { mode: 'loopback', url: null }
}

function storageKey(scope: string): string {
  return `${STORAGE_KEY_PREFIX}${scope}`
}

function parseCredential(raw: string | null): SeatCredential | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const value = parsed as Record<string, unknown>
    if (typeof value.roomCode !== 'string' || value.roomCode.length === 0) return null
    if (typeof value.token !== 'string' || value.token.length === 0) return null
    if (
      typeof value.seatIndex !== 'number'
      || !Number.isInteger(value.seatIndex)
      || value.seatIndex < 0
    ) return null
    return {
      roomCode: value.roomCode,
      token: value.token,
      seatIndex: value.seatIndex,
    }
  } catch {
    return null
  }
}

function readStoredCredential(scope: string): SeatCredential | null {
  try {
    if (typeof sessionStorage === 'undefined') return null
    return parseCredential(sessionStorage.getItem(storageKey(scope)))
  } catch {
    return null
  }
}

function readLegacyCredential(): SeatCredential | null {
  try {
    if (typeof sessionStorage === 'undefined') return null
    return parseCredential(sessionStorage.getItem(LEGACY_STORAGE_KEY))
  } catch {
    return null
  }
}

function persistCredential(scope: string, credential: SeatCredential) {
  try {
    if (typeof sessionStorage === 'undefined') return
    sessionStorage.setItem(storageKey(scope), JSON.stringify({
      roomCode: credential.roomCode,
      token: credential.token,
      seatIndex: credential.seatIndex,
    }))
  } catch {
    // Storage unavailable.
  }
}

function removeStoredCredential(scope: string) {
  try {
    if (typeof sessionStorage === 'undefined') return
    sessionStorage.removeItem(storageKey(scope))
  } catch {
    // Storage unavailable.
  }
}

function removeLegacyCredential() {
  try {
    if (typeof sessionStorage === 'undefined') return
    sessionStorage.removeItem(LEGACY_STORAGE_KEY)
  } catch {
    // Storage unavailable.
  }
}

export function useOnlineRoom() {
  const endpoint = resolveOnlineEndpoint()
  const onlineMode = endpoint.mode
  const staticTarget = ref<TrustedOnlineTarget | null>(null)
  let activeScope: string | null = IS_STATIC_BUILD ? null : endpoint.url
  let credentials: SeatCredential | null = activeScope ? readStoredCredential(activeScope) : null
  if (
    !IS_STATIC_BUILD
    && credentials === null
    && onlineMode === 'same-origin'
    && endpoint.url !== null
  ) {
    const legacy = readLegacyCredential()
    if (legacy) {
      credentials = legacy
      persistCredential(endpoint.url, legacy)
      removeLegacyCredential()
    }
  }
  const onlineUrl = computed(() => IS_STATIC_BUILD ? staticTarget.value?.wsUrl ?? null : endpoint.url)
  const onlineAvailable = computed(() => onlineUrl.value !== null)

  const snapshot = ref<OnlineSnapshot | null>(null)
  const status = ref<OnlineStatus>('idle')
  const error = ref('')
  const pending = ref(false)
  const canResume = ref(credentials !== null)
  const serverVersion = ref('')

  let socket: WebSocket | null = null
  let currentKind: ConnectKind | null = null
  let joined = false
  let inRoom = false
  let handshakeBusy = false
  let lastSeq: number | null = null
  let reconnectAttempt = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let pongTimer: ReturnType<typeof setTimeout> | null = null
  let awaitingPong = false
  let requestCounter = 0
  let disposed = false
  let readyWaiters: Array<(ok: boolean) => void> = []
  let actQueue: QueuedAct[] = []

  function updateCanResume() {
    const active = status.value === 'connecting'
      || status.value === 'connected'
      || status.value === 'reconnecting'
    canResume.value = credentials !== null && !active
  }

  function setStatus(next: OnlineStatus) {
    status.value = next
    updateCanResume()
  }

  function setCredentials(next: SeatCredential) {
    credentials = next
    if (activeScope) persistCredential(activeScope, next)
    updateCanResume()
  }

  function clearCredentials() {
    credentials = null
    if (activeScope) removeStoredCredential(activeScope)
    if (!IS_STATIC_BUILD && onlineMode === 'same-origin') removeLegacyCredential()
    updateCanResume()
  }

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function clearPongTimer() {
    if (pongTimer !== null) {
      clearTimeout(pongTimer)
      pongTimer = null
    }
  }

  function stopHeartbeat() {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
    clearPongTimer()
    awaitingPong = false
  }

  function markPong(ws: WebSocket) {
    if (ws !== socket) return
    awaitingPong = false
    clearPongTimer()
  }

  function heartbeatTick(ws: WebSocket) {
    if (ws !== socket || ws.readyState !== SOCKET_OPEN) return
    if (typeof document !== 'undefined' && document.hidden) return
    if (awaitingPong) return
    awaitingPong = true
    const sent = sendMessage(ws, { type: 'ping', t: Date.now() })
    if (!sent) {
      awaitingPong = false
      return
    }
    clearPongTimer()
    pongTimer = setTimeout(() => {
      pongTimer = null
      if (ws !== socket || !awaitingPong) return
      awaitingPong = false
      onSocketGone(ws, 1006, true)
    }, HEARTBEAT_TIMEOUT_MS)
  }

  function startHeartbeat(ws: WebSocket) {
    stopHeartbeat()
    if (ws !== socket) return
    heartbeatTimer = setInterval(() => heartbeatTick(ws), HEARTBEAT_INTERVAL_MS)
  }

  function syncPending() {
    pending.value = handshakeBusy || actQueue.length > 0
  }

  function resolveReadyWaiters(ok: boolean) {
    const waiters = readyWaiters
    readyWaiters = []
    for (const resolve of waiters) resolve(ok)
  }

  function failActQueue() {
    const queue = actQueue
    actQueue = []
    for (const item of queue) {
      item.awaitingAck = false
      item.resolve(false)
    }
    syncPending()
  }

  function dropSocket(ws: WebSocket, shouldClose: boolean) {
    if (socket === ws) {
      socket = null
      stopHeartbeat()
    }
    ws.onopen = null
    ws.onmessage = null
    ws.onerror = null
    ws.onclose = null
    if (!shouldClose) return
    try {
      ws.close(1000)
    } catch {
      // Socket already closed.
    }
  }

  function sendMessage(ws: WebSocket, message: unknown): boolean {
    if (ws !== socket) return false
    if (typeof ws.readyState === 'number' && ws.readyState !== SOCKET_OPEN) return false
    try {
      ws.send(JSON.stringify(message))
      return true
    } catch {
      return false
    }
  }

  function nextRequestId(): string {
    requestCounter += 1
    const unique = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    return `${unique}-${requestCounter.toString(36)}`
  }

  function flushActs() {
    if (disposed) return
    if (!socket || !joined || status.value !== 'connected') return
    const head = actQueue[0]
    if (!head || head.awaitingAck) return
    if (head.expectedSeq === null) {
      if (lastSeq === null) return
      head.expectedSeq = lastSeq
    }
    const sent = sendMessage(socket, {
      type: 'act',
      requestId: head.requestId,
      expectedSeq: head.expectedSeq,
      command: head.command,
    })
    if (sent) head.awaitingAck = true
  }

  function markConnected() {
    if (disposed) return
    if (status.value !== 'connected') {
      error.value = ''
      reconnectAttempt = 0
      clearReconnectTimer()
      handshakeBusy = false
      setStatus('connected')
      resolveReadyWaiters(true)
      syncPending()
    }
    flushActs()
  }

  function handleJoined(ws: WebSocket, message: Record<string, unknown>) {
    if (ws !== socket) return
    const { roomCode, seatIndex } = message
    const token = typeof message.token === 'string' && message.token.length > 0
      ? message.token
      : credentials?.token
    if (typeof roomCode !== 'string' || roomCode.length === 0) return
    if (typeof seatIndex !== 'number' || !Number.isInteger(seatIndex) || seatIndex < 0) return
    if (typeof token !== 'string' || token.length === 0) return
    if (typeof message.version === 'string' && message.version.length > 0) {
      if (message.version !== GAME_VERSION) {
        error.value = 'VERSION_MISMATCH'
        joined = false
        inRoom = false
        handshakeBusy = false
        currentKind = null
        clearReconnectTimer()
        dropSocket(ws, true)
        resolveReadyWaiters(false)
        failActQueue()
        setStatus('closed')
        syncPending()
        return
      }
      serverVersion.value = message.version
    }
    setCredentials({ roomCode, token, seatIndex })
    joined = true
    inRoom = true
  }

  function handleState(ws: WebSocket, message: Record<string, unknown>) {
    if (ws !== socket) return
    if (!joined || !credentials) return
    const { roomCode, seatIndex, seq, view } = message
    if (typeof roomCode !== 'string' || roomCode !== credentials.roomCode) return
    if (typeof seatIndex !== 'number' || seatIndex !== credentials.seatIndex) return
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) return
    if (!view || typeof view !== 'object' || Array.isArray(view)) return
    if (lastSeq !== null && seq < lastSeq) {
      if (snapshot.value !== null) markConnected()
      return
    }
    lastSeq = seq
    snapshot.value = {
      type: 'state',
      roomCode,
      seatIndex,
      seq,
      connected: Array.isArray(message.connected)
        ? message.connected.filter((value): value is number => typeof value === 'number')
        : [],
      view: view as OnlineView,
    }
    markConnected()
  }

  function handleAck(ws: WebSocket, message: Record<string, unknown>) {
    if (ws !== socket) return
    const { requestId, seq } = message
    if (typeof requestId !== 'string') return
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) return
    const head = actQueue[0]
    if (!head || head.requestId !== requestId || !head.awaitingAck) return
    head.awaitingAck = false
    lastSeq = lastSeq === null ? seq : Math.max(lastSeq, seq)
    actQueue.shift()
    head.resolve(true)
    syncPending()
    flushActs()
  }

  function handleError(ws: WebSocket, message: Record<string, unknown>) {
    if (ws !== socket) return
    const code = typeof message.code === 'string' && message.code.length > 0
      ? message.code
      : 'UNKNOWN_ERROR'
    const kind = currentKind
    if (!joined) {
      error.value = code
      dropSocket(ws, true)
      clearReconnectTimer()
      currentKind = null
      reconnectAttempt = 0
      inRoom = false
      handshakeBusy = false
      if (
        (kind === 'resume' || kind === 'reconnect')
        && (code === 'INVALID_TOKEN' || code === 'ROOM_NOT_FOUND')
      ) {
        clearCredentials()
      }
      resolveReadyWaiters(false)
      failActQueue()
      setStatus('closed')
      syncPending()
      return
    }
    error.value = code
    const head = actQueue[0]
    if (head && head.awaitingAck) {
      head.awaitingAck = false
      actQueue.shift()
      head.resolve(false)
      syncPending()
      flushActs()
    }
  }

  function handleIncoming(ws: WebSocket, raw: unknown) {
    let parsed: unknown = raw
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw)
      } catch {
        return
      }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
    const message = parsed as Record<string, unknown>
    markPong(ws)
    if (message.type === 'pong') return
    if (message.type === 'joined') handleJoined(ws, message)
    else if (message.type === 'state') handleState(ws, message)
    else if (message.type === 'ack') handleAck(ws, message)
    else if (message.type === 'error') handleError(ws, message)
  }

  function scheduleReconnect() {
    if (disposed) return
    if (!credentials) {
      inRoom = false
      setStatus('closed')
      return
    }
    if (reconnectTimer !== null) return
    if (reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
      currentKind = null
      inRoom = false
      handshakeBusy = false
      error.value = 'RECONNECT_FAILED'
      resolveReadyWaiters(false)
      failActQueue()
      setStatus('closed')
      syncPending()
      return
    }
    setStatus('reconnecting')
    const delay = RECONNECT_DELAYS[Math.min(reconnectAttempt, RECONNECT_DELAYS.length - 1)]
    reconnectAttempt += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (disposed) return
      if (!credentials) {
        inRoom = false
        setStatus('closed')
        return
      }
      const stored = credentials
      openSocket('reconnect', () => ({
        type: 'reconnect',
        roomCode: stored.roomCode,
        token: stored.token,
      }))
    }, delay)
  }

  function onSocketGone(ws: WebSocket, code: number, shouldClose = false) {
    if (ws !== socket) return
    dropSocket(ws, shouldClose)
    const wasJoined = joined
    joined = false
    const head = actQueue[0]
    if (head) {
      head.awaitingAck = false
      head.expectedSeq = null
    }
    if (disposed) return
    if (code === 4001) {
      currentKind = null
      inRoom = false
      handshakeBusy = false
      error.value = 'REPLACED'
      clearReconnectTimer()
      resolveReadyWaiters(false)
      failActQueue()
      setStatus('closed')
      syncPending()
      return
    }
    const kind = currentKind
    if (credentials && (wasJoined || kind === 'reconnect')) {
      if (wasJoined) inRoom = true
      scheduleReconnect()
      return
    }
    currentKind = null
    inRoom = false
    handshakeBusy = false
    if (!error.value) {
      error.value = code === 4002 ? 'STALE_CONNECTION' : 'CONNECTION_FAILED'
    }
    clearReconnectTimer()
    resolveReadyWaiters(false)
    failActQueue()
    setStatus('closed')
    syncPending()
  }

  function openSocket(kind: ConnectKind, buildRequest: () => Record<string, unknown>) {
    const url = onlineUrl.value
    if (!url) throw new Error('Online multiplayer is unavailable')
    const ws = new WebSocket(url)
    socket = ws
    currentKind = kind
    joined = false
    ws.onopen = () => {
      if (ws !== socket) return
      startHeartbeat(ws)
      try {
        ws.send(JSON.stringify({ ...buildRequest(), clientVersion: GAME_VERSION }))
      } catch {
        onSocketGone(ws, 1006, true)
      }
    }
    ws.onmessage = (event: MessageEvent) => {
      if (ws !== socket) return
      handleIncoming(ws, event.data)
    }
    ws.onerror = () => {
      if (ws !== socket) return
      if (ws.readyState === SOCKET_OPEN) return
      onSocketGone(ws, 1006)
    }
    ws.onclose = (event: CloseEvent) => {
      if (ws !== socket) return
      const code = event && typeof event.code === 'number' ? event.code : 1006
      onSocketGone(ws, code)
    }
  }

  function beginSession(
    kind: ConnectKind,
    buildRequest: () => Record<string, unknown>,
  ): Promise<boolean> {
    if (disposed) return Promise.resolve(false)
    if (!onlineAvailable.value) {
      error.value = 'ONLINE_UNAVAILABLE'
      setStatus('closed')
      return Promise.resolve(false)
    }
    if (
      socket !== null
      || status.value === 'connecting'
      || status.value === 'connected'
      || status.value === 'reconnecting'
    ) {
      error.value = 'ALREADY_IN_ROOM'
      return Promise.resolve(false)
    }
    clearReconnectTimer()
    reconnectAttempt = 0
    currentKind = null
    joined = false
    inRoom = false
    lastSeq = null
    serverVersion.value = ''
    error.value = ''
    snapshot.value = null
    handshakeBusy = true
    syncPending()
    setStatus('connecting')
    return new Promise((resolve) => {
      readyWaiters.push(resolve)
      try {
        openSocket(kind, buildRequest)
      } catch {
        currentKind = null
        handshakeBusy = false
        error.value = 'CONNECTION_FAILED'
        resolveReadyWaiters(false)
        setStatus('closed')
        syncPending()
      }
    })
  }

  function create(config: OnlineRoomConfig): Promise<boolean> {
    return beginSession('create', () => ({ type: 'create', config }))
  }

  function join(roomCode: string): Promise<boolean> {
    return beginSession('join', () => ({ type: 'join', roomCode }))
  }

  function resume(): Promise<boolean> {
    if (disposed) return Promise.resolve(false)
    if (!onlineAvailable.value) {
      error.value = 'ONLINE_UNAVAILABLE'
      setStatus('closed')
      return Promise.resolve(false)
    }
    if (!credentials) {
      error.value = 'NO_CREDENTIAL'
      updateCanResume()
      return Promise.resolve(false)
    }
    if (
      socket !== null
      || status.value === 'connecting'
      || status.value === 'connected'
      || status.value === 'reconnecting'
    ) {
      error.value = 'ALREADY_IN_ROOM'
      return Promise.resolve(false)
    }
    const stored = credentials
    return beginSession('resume', () => ({
      type: 'reconnect',
      roomCode: stored.roomCode,
      token: stored.token,
    }))
  }

  function act(command: OnlineAction): Promise<boolean> {
    if (disposed) return Promise.resolve(false)
    if (
      !command
      || typeof command !== 'object'
      || typeof command.type !== 'string'
      || !Array.isArray(command.args)
    ) {
      error.value = 'INVALID_COMMAND'
      return Promise.resolve(false)
    }
    if (!inRoom || status.value !== 'connected') {
      error.value = 'NOT_CONNECTED'
      return Promise.resolve(false)
    }
    if (
      actQueue.length > 0
      || !snapshot.value
      || lastSeq === null
      || snapshot.value.seq !== lastSeq
    ) {
      error.value = 'STALE_SEQ'
      return Promise.resolve(false)
    }
    let stored: OnlineAction
    try {
      stored = JSON.parse(JSON.stringify({
        type: command.type,
        args: command.args,
      })) as OnlineAction
    } catch {
      error.value = 'INVALID_COMMAND'
      return Promise.resolve(false)
    }
    error.value = ''
    return new Promise((resolve) => {
      actQueue.push({
        requestId: nextRequestId(),
        command: stored,
        expectedSeq: null,
        awaitingAck: false,
        resolve,
      })
      syncPending()
      flushActs()
    })
  }

  function resetSession(clearStored: boolean) {
    clearReconnectTimer()
    reconnectAttempt = 0
    currentKind = null
    const ws = socket
    socket = null
    if (ws) dropSocket(ws, true)
    joined = false
    inRoom = false
    handshakeBusy = false
    lastSeq = null
    serverVersion.value = ''
    snapshot.value = null
    error.value = ''
    if (clearStored) {
      credentials = null
      if (activeScope) removeStoredCredential(activeScope)
      if (!IS_STATIC_BUILD && onlineMode === 'same-origin') removeLegacyCredential()
    } else {
      credentials = null
    }
    resolveReadyWaiters(false)
    failActQueue()
    setStatus('closed')
    syncPending()
  }

  function leave() {
    resetSession(true)
  }

  function setTrustedTarget(next: TrustedOnlineTarget) {
    if (!IS_STATIC_BUILD) return
    if (activeScope === next.httpsOrigin) {
      staticTarget.value = next
      return
    }
    resetSession(false)
    staticTarget.value = next
    activeScope = next.httpsOrigin
    credentials = readStoredCredential(activeScope)
    error.value = ''
    setStatus('idle')
  }

  function dispose() {
    if (disposed) return
    disposed = true
    clearReconnectTimer()
    currentKind = null
    const ws = socket
    socket = null
    if (ws) dropSocket(ws, true)
    joined = false
    inRoom = false
    handshakeBusy = false
    resolveReadyWaiters(false)
    failActQueue()
    setStatus('closed')
    syncPending()
  }

  if (getCurrentScope()) {
    onScopeDispose(dispose)
  }

  return {
    snapshot,
    status,
    error,
    pending,
    canResume,
    onlineMode,
    onlineUrl,
    onlineAvailable,
    trustedTarget: staticTarget,
    setTrustedTarget,
    gameVersion: GAME_VERSION,
    gameVersionSource: GAME_VERSION_SOURCE,
    serverVersion,
    create,
    join,
    resume,
    act,
    leave,
  }
}
