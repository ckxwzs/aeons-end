import type { Replay } from '@engine/engine/replay'
import type { GameState, PlayerId } from '@engine/types'
import { CURRENT_SAVE_FORMAT_VERSION, migrateGameState } from '@engine/engine/save-migrations'
import { displayMageName } from './display-name'
import { storedSaveUsesHiddenContent } from './content-visibility'

export type UiPhase = 'setup' | 'casting' | 'main' | 'discard_order' | 'nemesis_main' | 'nemesis_draw' | 'gameover'

export interface UndoSnapshot {
  replayIndex?: number
  game: GameState
  phase: UiPhase
  prepTarget: number | null
  selectedPlayer: PlayerId
  discardRemaining: string[]
}

export interface SaveSummary {
  id: string
  name: string
  /** Stable Mage definition IDs; display names remain in players for compatibility. */
  mageTypes: string[]
  players: string[]
  /** Stable Nemesis definition ID; nemesisType remains the legacy display field. */
  nemesisDefinitionId: string
  nemesisType: string
  round: number
  turn: number
  currentTurn: string
  updatedAt: number
}

export interface StoredSave extends SaveSummary {
  hotseat?: boolean
  replay?: Replay
  formatVersion: number
  createdAt: number
  game: GameState
  phase: UiPhase
  selectedPlayer: PlayerId
  discardRemaining: string[]
  /** The most recent undo snapshots, persisted so resume keeps Ctrl+Z history. */
  undoStack: UndoSnapshot[]
}

export type SaveIssueCode =
  | 'save_read_failed'
  | 'save_invalid_json'
  | 'save_invalid_root'
  | 'save_entry_invalid'
  | 'save_format_unsupported'
  | 'save_migrated'
  | 'save_undo_entry_invalid'
  | 'save_write_quota_exceeded'
  | 'save_write_blocked'
  | 'save_write_failed'
  | 'save_external_conflict'
  | 'save_resume_failed'
  | 'save_hidden_content'

export interface SaveIssue {
  code: SaveIssueCode
  severity: 'warning' | 'error'
  saveId?: string
  entryIndex?: number
  formatVersion?: number
  reason?: 'quota' | 'blocked' | 'unknown'
}

export interface SaveReadResult {
  saves: StoredSave[]
  /** Unsupported and malformed entries are retained verbatim on later writes. */
  retainedEntries: unknown[]
  /** Entries that use hidden-season content; the user may explicitly clear them. */
  hiddenEntries: unknown[]
  issues: SaveIssue[]
}

export interface SaveWriteResult {
  ok: boolean
  issue: SaveIssue | null
}

export interface StoredSaveMigrationResult {
  save: StoredSave | null
  issues: SaveIssue[]
}

export const SAVE_KEY = 'aeons-end-saves-v3'

interface SnapshotParts {
  replayIndex?: number
  game: GameState
  phase: UiPhase
  prepTarget: number | null
  selectedPlayer: PlayerId
  discardRemaining: string[]
}

/** Create an isolated undo snapshot so later game mutations cannot alter history. */
export function createUndoSnapshot(parts: SnapshotParts): UndoSnapshot {
  return {
    replayIndex: parts.replayIndex,
    game: cloneGameState(parts.game),
    phase: parts.phase,
    prepTarget: parts.prepTarget,
    selectedPlayer: parts.selectedPlayer,
    discardRemaining: [...parts.discardRemaining],
  }
}

/** Clone snapshots when moving them between live history and stored saves. */
export function cloneUndoSnapshot(source: UndoSnapshot): UndoSnapshot {
  return {
    replayIndex: source.replayIndex,
    game: cloneGameState(source.game),
    phase: source.phase,
    prepTarget: source.prepTarget,
    selectedPlayer: source.selectedPlayer,
    discardRemaining: Array.isArray(source.discardRemaining) ? [...source.discardRemaining] : [],
  }
}

export function undoSnapshotsEqual(left: UndoSnapshot, right: UndoSnapshot): boolean {
  return JSON.stringify(left.game) === JSON.stringify(right.game)
    && left.phase === right.phase
    && left.prepTarget === right.prepTarget
    && left.selectedPlayer === right.selectedPlayer
    && JSON.stringify(left.discardRemaining) === JSON.stringify(right.discardRemaining)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function hasGameShape(value: unknown): value is GameState {
  if (!isRecord(value) || !isRecord(value.scenario) || !Array.isArray(value.players) || !isRecord(value.nemesis)) return false
  const count = value.players.length
  if (count < 1 || count > 4 || value.scenario.id !== (count === 2 ? 'two_player' : 'multi_player')) return false
  if (count !== 2 && (value.scenario.playerCount !== count || !Array.isArray(value.scenario.mageTypes) ||
    value.scenario.mageTypes.length !== count || new Set(value.scenario.mageTypes).size !== count)) return false
  return value.players.every(player => isRecord(player) &&
      typeof player.id === 'string' && /^wave\d+_[A-Z0-9_-]+$/.test(player.id) &&
      typeof player.mageType === 'string' && Array.isArray(player.breaches) &&
      Array.isArray(player.playedThisTurn)) &&
    (typeof value.nemesis.definitionId === 'string' || typeof value.nemesis.type === 'string') &&
    typeof value.currentTurn === 'string' &&
    ['casting', 'main', 'draw', 'nemesis_main', 'nemesis_draw'].includes(String(value.currentPhase)) &&
    typeof value.gameOver === 'boolean' && isFiniteNumber(value.round) &&
    Array.isArray(value.turnOrderDiscard)
}

function normalizeUiPhase(game: GameState): UiPhase {
  if (game.gameOver) return 'gameover'
  if (!game.currentTurn) return 'casting'
  if (game.currentTurn === 'nemesis') {
    return game.currentPhase === 'nemesis_draw' ? 'nemesis_draw' : 'nemesis_main'
  }
  if (game.currentPhase === 'main') return 'main'
  if (game.currentPhase === 'draw') return 'discard_order'
  return 'casting'
}

function selectedPlayerOrDefault(value: unknown, game: GameState): PlayerId {
  if (typeof value === 'string' && game.players.some(player => player.id === value)) return value
  if (game.players.some(player => player.id === game.currentTurn)) return game.currentTurn
  return game.players[0]?.id ?? ''
}

function discardRemainingOrDefault(value: unknown, game: GameState, phase: UiPhase): string[] {
  if (Array.isArray(value)) return value.filter((cardId): cardId is string => typeof cardId === 'string')
  if (phase !== 'discard_order') return []
  const currentPlayer = game.players.find(player => player.id === game.currentTurn)
  return [...(currentPlayer?.playedThisTurn ?? [])]
}

function migrateUndoSnapshot(value: unknown): UndoSnapshot | null {
  if (!isRecord(value) || !hasGameShape(value.game)) return null
  const game = migrateGameState(value.game)
  const phase = normalizeUiPhase(game)
  return {
    game,
    phase,
    replayIndex: isFiniteNumber(value.replayIndex) && Number.isInteger(value.replayIndex) && value.replayIndex >= 0 ? value.replayIndex : undefined,
    prepTarget: isFiniteNumber(value.prepTarget) ? value.prepTarget : null,
    selectedPlayer: selectedPlayerOrDefault(value.selectedPlayer, game),
    discardRemaining: discardRemainingOrDefault(value.discardRemaining, game, phase),
  }
}

/** Migrate one v3/legacy or v4 entry without changing the source object. */
export function migrateStoredSave(value: unknown): StoredSaveMigrationResult {
  const saveId = isRecord(value) && typeof value.id === 'string' ? value.id : undefined
  if (!isRecord(value)) {
    return { save: null, issues: [{ code: 'save_entry_invalid', severity: 'warning' }] }
  }
  const sourceVersion = value.formatVersion === undefined ? 3 : value.formatVersion
  if (sourceVersion !== 3 && sourceVersion !== CURRENT_SAVE_FORMAT_VERSION) {
    return {
      save: null,
      issues: [{
        code: 'save_format_unsupported', severity: 'warning', saveId,
        formatVersion: isFiniteNumber(sourceVersion) ? sourceVersion : undefined,
      }],
    }
  }
  if (!saveId || !hasGameShape(value.game)) {
    return { save: null, issues: [{ code: 'save_entry_invalid', severity: 'warning', saveId }] }
  }
  try {
    const game = migrateGameState(value.game)
    const phase = normalizeUiPhase(game)
    const issues: SaveIssue[] = sourceVersion === 3
      ? [{ code: 'save_migrated', severity: 'warning', saveId, formatVersion: sourceVersion }]
      : []
    const undoStack: UndoSnapshot[] = []
    if (Array.isArray(value.undoStack)) {
      value.undoStack.forEach((snapshot, entryIndex) => {
        const migrated = migrateUndoSnapshot(snapshot)
        if (migrated) undoStack.push(migrated)
        else issues.push({ code: 'save_undo_entry_invalid', severity: 'warning', saveId, entryIndex })
      })
    }
    const mageTypes = game.players.map(player => player.mageType)
    const nemesisDefinitionId = game.nemesis.definitionId || game.nemesis.type
    const updatedAt = isFiniteNumber(value.updatedAt) ? value.updatedAt : 0
    const save: StoredSave = {
      replay: isRecord(value.replay) && value.replay.version === 1 && Array.isArray(value.replay.steps)
        ? JSON.parse(JSON.stringify(value.replay)) : undefined,
      hotseat: value.hotseat === true && game.players.length > 1,
      formatVersion: CURRENT_SAVE_FORMAT_VERSION,
      id: saveId,
      name: typeof value.name === 'string' ? value.name : '',
      mageTypes,
      players: mageTypes.map(displayMageName),
      nemesisDefinitionId,
      nemesisType: displayMageName(nemesisDefinitionId),
      round: game.round,
      turn: isFiniteNumber(value.turn) ? value.turn : game.turnOrderDiscard.length,
      currentTurn: typeof value.currentTurn === 'string' ? value.currentTurn : game.currentTurn,
      createdAt: isFiniteNumber(value.createdAt) ? value.createdAt : updatedAt,
      updatedAt,
      game,
      phase,
      selectedPlayer: selectedPlayerOrDefault(value.selectedPlayer, game),
      discardRemaining: discardRemainingOrDefault(value.discardRemaining, game, phase),
      undoStack,
    }
    if (storedSaveUsesHiddenContent(save)) {
      return {
        save: null,
        issues: [{ code: 'save_hidden_content', severity: 'warning', saveId }],
      }
    }
    return { save, issues }
  } catch {
    return { save: null, issues: [{ code: 'save_entry_invalid', severity: 'warning', saveId }] }
  }
}

/** Read independently migratable saves and report malformed or unsupported entries. */
export function readGameSaves(storage: Pick<Storage, 'getItem'>): SaveReadResult {
  let serialized: string | null
  try {
    serialized = storage.getItem(SAVE_KEY)
  } catch {
    return { saves: [], retainedEntries: [], hiddenEntries: [], issues: [{ code: 'save_read_failed', severity: 'warning' }] }
  }
  if (serialized === null) return { saves: [], retainedEntries: [], hiddenEntries: [], issues: [] }
  let current: unknown
  try {
    current = JSON.parse(serialized)
  } catch {
    return { saves: [], retainedEntries: [], hiddenEntries: [], issues: [{ code: 'save_invalid_json', severity: 'warning' }] }
  }
  if (!Array.isArray(current)) {
    return { saves: [], retainedEntries: [], hiddenEntries: [], issues: [{ code: 'save_invalid_root', severity: 'warning' }] }
  }
  const result: SaveReadResult = { saves: [], retainedEntries: [], hiddenEntries: [], issues: [] }
  current.forEach((entry, entryIndex) => {
    const migrated = migrateStoredSave(entry)
    result.issues.push(...migrated.issues.map(issue => ({ ...issue, entryIndex })))
    if (migrated.save) {
      result.saves.push(migrated.save)
    } else {
      result.retainedEntries.push(entry)
      if (migrated.issues.some(issue => issue.code === 'save_hidden_content')) {
        result.hiddenEntries.push(entry)
      }
    }
  })
  return result
}

function writeIssue(error: unknown): SaveIssue {
  const candidate = isRecord(error) ? error : {}
  const name = typeof candidate.name === 'string' ? candidate.name : ''
  const code = isFiniteNumber(candidate.code) ? candidate.code : 0
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014) {
    return { code: 'save_write_quota_exceeded', severity: 'error', reason: 'quota' }
  }
  if (name === 'SecurityError' || name === 'NotAllowedError' || name === 'BlockedError') {
    return { code: 'save_write_blocked', severity: 'error', reason: 'blocked' }
  }
  return { code: 'save_write_failed', severity: 'error', reason: 'unknown' }
}

export function writeGameSaves(
  storage: Pick<Storage, 'setItem'>, saves: StoredSave[], retainedEntries: unknown[] = [],
): SaveWriteResult {
  try {
    storage.setItem(SAVE_KEY, JSON.stringify([...saves, ...retainedEntries]))
    return { ok: true, issue: null }
  } catch (error) {
    return { ok: false, issue: writeIssue(error) }
  }
}

export function clearGameSaves(storage: Pick<Storage, 'removeItem'>): SaveWriteResult {
  try {
    storage.removeItem(SAVE_KEY)
    return { ok: true, issue: null }
  } catch (error) {
    return { ok: false, issue: writeIssue(error) }
  }
}

export function cloneGameState(game: GameState): GameState {
  return JSON.parse(JSON.stringify(game)) as GameState
}

export function summarizeGameSave(save: StoredSave): SaveSummary {
  const mageTypes = save.game.players.map(player => player.mageType)
  const nemesisDefinitionId = save.game.nemesis.definitionId || save.game.nemesis.type
  const currentPlayer = save.game.players.find(player => player.id === save.currentTurn)
  return {
    id: save.id,
    name: save.name?.trim()
      || `${mageTypes.map(displayMageName).join(' + ')} vs ${displayMageName(nemesisDefinitionId)}`,
    mageTypes,
    players: mageTypes.map(displayMageName),
    nemesisDefinitionId,
    nemesisType: displayMageName(nemesisDefinitionId),
    round: save.round,
    turn: save.turn,
    currentTurn: currentPlayer ? displayMageName(currentPlayer.mageType) : 'Nemesis',
    updatedAt: save.updatedAt,
  }
}
