import { createGame } from '../engine'
import { createTwoPlayerScenario } from '../data'
import { beginReplay, execute, replayTo, ReplayMismatch, type Replay } from '../engine/replay'
import { stateDigest } from '../engine/state-digest'

declare const console: { log(message: string): void }
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

const game = createGame({ ...createTwoPlayerScenario(['jian', 'brama'], 'rageborne'), seed: 0 })
const history = beginReplay(game)
execute(game, history, 'startTurn')
const player = game.currentTurn
assert(player === game.players[0]!.id, 'Fixture must begin with Jian')
execute(game, history, 'phase', 'main')
const initial = stateDigest(game)
execute(game, history, 'play', player, 'crystal', 1)
execute(game, history, 'play', player, 'crystal', 1)
execute(game, history, 'charge', player, 1)
assert(game.players[0]!.charge === 1, 'Playing two Crystals pays for one charge')
execute(game, history, 'phase', 'draw')
execute(game, history, 'discard', player, 1)
execute(game, history, 'discard', player, 0)
execute(game, history, 'draw', player)
execute(game, history, 'startTurn')
const file: Replay = JSON.parse(JSON.stringify(history))
assert(stateDigest(replayTo(file, 2)) === initial, 'Seeking reproduces the requested step')
assert(stateDigest(replayTo(file)) === stateDigest(game), 'Replay must reproduce the next turn')
assert(JSON.stringify(file) === JSON.stringify(history), 'Playback cannot mutate the file')
file.steps[2]!.rngBefore++
let detected = false
try { replayTo(file) } catch (error) { detected = error instanceof ReplayMismatch && error.step === 3 }
assert(detected, 'Corrupted random cursor must be reported at step three')
const setup = createGame({ ...createTwoPlayerScenario(['jian', 'brama'], 'oracle_of_filth'), seed: 5 })
const setupHistory = beginReplay(setup)
for (let i = 0; i < 2; i++) {
  const decision = setup.pendingDecision
  assert(decision?.kind === 'select_setup_supply_replacement', 'Expected Oracle supply choice')
  execute(setup, setupHistory, 'decide', decision.id, { kind: decision.kind, choice: decision.candidates[0]! })
}
assert(setupHistory.steps.length === 2, 'Both setup choices are recorded')
assert(stateDigest(replayTo(setupHistory)) === stateDigest(setup), 'Replay must reproduce setup decisions')
console.log('Replay protocol and divergence tests passed.')
