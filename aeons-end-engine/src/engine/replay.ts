import * as engine from '../engine'
import type { GameState, ScenarioConfig } from '../types'
import { isSeed } from './random'
import { stateDigest } from './state-digest'

// Internal commands include the automatic continuations. They are not network permissions.
export const operations = {
  startTurn: engine.startTurn,
  mageSetup: engine.resolveMageSetups,
  advanceNemesis: engine.advanceNemesisTurn,
  decide: engine.resolvePendingDecision,
  play: engine.playCard,
  prep: engine.prepSpell,
  cast: engine.castSpell,
  buy: engine.buyCardAction,
  charge: engine.gainChargeAction,
  focus: engine.focusBreachAction,
  open: engine.openBreachDirectAction,
  ability: engine.activateAbility,
  recall: engine.activateRecall,
  preppedCard: engine.activatePreppedCardAction,
  preppedSpell: engine.activatePreppedSpellAction,
  inPlay: engine.activatePlayerCardInPlayAction,
  developSupply: engine.developCardFromSupply,
  developZone: engine.developCardFromZone,
  buySpecific: engine.buySpecificPileCard,
  firethorn: engine.gainFirethornTopCard,
  placeToken: engine.placeNemesisSubBoardToken,
  discardPower: engine.discardNemesisPower,
  preppedEffects: engine.resolvePreppedEffects,
  inPlayEffects: engine.resolvePlayerInPlayPhaseEffects,
  draw: engine.resolveDrawPhase,
  checkEnd: engine.checkGameOver,
  phase(game: GameState, phase: 'casting' | 'main' | 'draw') {
    if (phase === 'draw') {
      const player = engine.getPlayer(game, game.currentTurn)
      if (player.playedThisTurn.length) player.pendingEndTurnCardIds = [...player.playedThisTurn]
    }
    game.currentPhase = phase
  },
  discard(game: GameState, playerId: string, index: number) {
    const source = engine.getPlayerCardInstanceZone(game, playerId, 'played_this_turn')
    const target = engine.getPlayerCardInstanceZone(game, playerId, 'discard')
    if (!Number.isInteger(index) || !source.cards[index]) throw new Error('Invalid discard index')
    return engine.moveCardBetweenZones(game, source, index, target, 0, 'discard_phase')
  },
  corruptions(game: GameState, playerId: string, timing: 'turn_start' | 'end_main') {
    if (timing === 'end_main') game.pendingCorruptionEndTurnPlayerId = playerId
    return engine.resolveEffects(game, playerId, [{ kind: 'resolve_corruptions', timing }], undefined, 0, playerId)
  },
  finishCorruption(game: GameState, timing: 'turn_start' | 'end_main') {
    if (timing === 'turn_start') game.pendingCorruptionStartPlayerId = undefined
    else game.pendingCorruptionEndTurnPlayerId = undefined
  },
} as const

export type Operation = keyof typeof operations
export type Arguments<K extends Operation> = Parameters<typeof operations[K]> extends [GameState, ...infer Args] ? Args : never
export type GameCommand = { [K in Operation]: { type: K; args: Arguments<K> } }[Operation]
export interface ReplayStep {
  seq: number
  actor: string
  rngBefore: number
  command: GameCommand
  digest: string
}
export interface Replay {
  version: 1
  scenario: ScenarioConfig
  initial: string
  steps: ReplayStep[]
}

export class ReplayMismatch extends Error {
  constructor(readonly step: number) { super(`Replay mismatch at step ${step}`) }
}

export function beginReplay(game: GameState): Replay {
  if (!isSeed(game.seed)) throw new Error('Missing seed')
  return { version: 1, scenario: JSON.parse(JSON.stringify({ ...game.scenario, seed: game.seed })),
    initial: stateDigest(game), steps: [] }
}

/** Capture arguments before the engine can mutate objects shared with a decision. */
export function execute<K extends Operation>(game: GameState, history: Replay | undefined, type: K, ...args: Arguments<K>): ReturnType<typeof operations[K]> {
  if (!Object.prototype.hasOwnProperty.call(operations, type)) throw new Error('Unknown replay operation')
  const actor = game.currentTurn
  const rngBefore = game.rngState
  const command = history ? JSON.parse(JSON.stringify({ type, args })) as GameCommand : undefined
  const result: ReturnType<typeof operations[K]> = Reflect.apply(operations[type], undefined, [game, ...args])
  if (history && command) {
    const digest = stateDigest(game)
    const last = history.steps[history.steps.length - 1]?.digest ?? history.initial
    if (digest !== last) history.steps.push({ seq: history.steps.length + 1, actor, rngBefore, command, digest })
  }
  return result
}

function withoutLegacyEndTurnMarker(game: GameState): GameState | undefined {
  if (!game.nemesisResolution?.endTurnRuleResolved) return undefined
  const { endTurnRuleResolved: _endTurnRuleResolved, ...nemesisResolution } = game.nemesisResolution
  return { ...game, nemesisResolution }
}

/** Match only the old Rageborne pause queue: lose Fury immediately before returning the Strike. */
function withLegacyRageborneStrikeQueue(game: GameState): GameState | undefined {
  if (game.nemesis.definitionId !== 'rageborne') return undefined
  const pending = game.pendingEffect
  if (!pending || pending.revealedStrikeCardId !== undefined) return undefined
  const effects = pending.remainingEffects
  let pairIndex = -1
  for (let i = 0; i + 1 < effects.length; i++) {
    const returned = effects[i]!
    const lost = effects[i + 1]!
    if (
      returned.kind === 'return_strike_card' &&
      Object.keys(returned).length === 2 &&
      typeof returned.cardId === 'string' &&
      returned.cardId.length > 0 &&
      lost.kind === 'lose_nemesis_counter' &&
      Object.keys(lost).length === 3 &&
      lost.counter === 'fury' &&
      typeof lost.amount === 'number'
    ) {
      if (pairIndex >= 0) return undefined
      pairIndex = i
      i++
    }
  }
  if (pairIndex < 0) return undefined
  const remainingEffects = effects.slice()
  remainingEffects[pairIndex] = effects[pairIndex + 1]!
  remainingEffects[pairIndex + 1] = effects[pairIndex]!
  return { ...game, pendingEffect: { ...pending, remainingEffects } }
}

function matchesLegacyDigest(game: GameState, digest: string): boolean {
  const legacyEndTurn = withoutLegacyEndTurnMarker(game)
  if (legacyEndTurn && stateDigest(legacyEndTurn) === digest) return true
  const legacyQueue = withLegacyRageborneStrikeQueue(game)
  if (!legacyQueue) return false
  if (stateDigest(legacyQueue) === digest) return true
  const legacyBoth = withoutLegacyEndTurnMarker(legacyQueue)
  return legacyBoth !== undefined && stateDigest(legacyBoth) === digest
}

/** Replay on an isolated game. Never apply imported commands to the live board. */
export function replayTo(history: Replay, index = history.steps.length): GameState {
  if (history.version !== 1 || !isSeed(history.scenario?.seed) || !Array.isArray(history.steps) ||
    !Number.isInteger(index) || index < 0 || index > history.steps.length) throw new ReplayMismatch(0)
  const game = engine.createGame(JSON.parse(JSON.stringify(history.scenario)))
  if (stateDigest(game) !== history.initial) throw new ReplayMismatch(0)
  for (let i = 0; i < index; i++) {
    const step = history.steps[i]!
    try {
      if (step.seq !== i + 1 || step.actor !== game.currentTurn || step.rngBefore !== game.rngState ||
        !Array.isArray(step.command.args)) throw new ReplayMismatch(i + 1)
      const args = JSON.parse(JSON.stringify(step.command.args))
      execute(game, undefined, step.command.type, ...args)
      if (stateDigest(game) !== step.digest && !matchesLegacyDigest(game, step.digest)) {
        throw new ReplayMismatch(i + 1)
      }
    } catch {
      throw new ReplayMismatch(i + 1)
    }
  }
  return game
}
