import { createGame, resolveEffects, resolvePendingDecision } from '../engine'
import { createTwoPlayerScenario } from '../data'
import { replayTo, ReplayMismatch, type Replay } from '../engine/replay'
import { stateDigest } from '../engine/state-digest'

declare const require: (id: string) => any
declare const process: { cwd(): string }
declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function testRageborneReturnsStrikeBeforeLosingFury(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne', 'standard'))
  game.nemesis.strikeDeck = ['eviscerate']
  game.nemesis.counters.fury = 4
  resolveEffects(game, game.players[0]!.id, [{ kind: 'resolve_strike' }])
  const draw = game.pendingDecision
  assert(draw?.kind === 'confirm_nemesis_draw' && draw.cardId === 'eviscerate', 'Strike draw pauses for confirmation')
  const drawMessages = resolvePendingDecision(game, draw.id, { kind: 'confirm_nemesis_draw', accepted: true })
  const target = game.pendingDecision
  assert(target?.kind === 'select_player_target', 'Eviscerate pauses for its damage target')
  const queue = game.pendingEffect?.remainingEffects ?? []
  assert(queue.length === 2 && queue[0]?.kind === 'return_strike_card' && queue[1]?.kind === 'lose_nemesis_counter' &&
    queue[1].counter === 'fury' && queue[1].amount === 3,
  'A resolved Strike queues the return to the Strike deck before losing Fury')
  const messages = [...drawMessages, ...resolvePendingDecision(game, target.id, {
    kind: 'select_player_target', target: target.targets[0]!,
  })]
  const resolved = messages.findIndex(message => message.includes('Resolve Strike: Eviscerate'))
  const returned = messages.findIndex(message => message.includes('Returned Strike Eviscerate'))
  const lost = messages.findIndex(message => message.includes('Rageborne loses 3 fury'))
  assert(resolved >= 0 && returned > resolved && lost > returned,
    'The Strike resolves, returns to the Strike deck, then loses Fury')
  assert(game.nemesis.counters.fury === 1, 'Standard Strike loses three Fury')
  assert(game.nemesis.strikeDeck.includes('eviscerate'), 'The resolved Strike returns to its deck')
}

function loadFixture(): Replay {
  const fs = require('fs')
  const path = require('path')
  const candidates = [
    path.resolve(process.cwd(), 'fixtures', 'victory-27.json'),
    path.resolve(process.cwd(), '..', 'fixtures', 'victory-27.json'),
    path.resolve(process.cwd(), '..', '..', 'fixtures', 'victory-27.json'),
    'D:/UserData/AeonsEnd/fixtures/victory-27.json',
  ]
  const file = candidates.find((candidate: string) => fs.existsSync(candidate))
  assert(file, 'The 526-step victory fixture must be available')
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Replay
}

function expectMismatch(history: Replay, step: number, message: string): void {
  let detected = false
  try { replayTo(history) } catch (error) {
    detected = error instanceof ReplayMismatch && error.step === step
  }
  assert(detected, message)
}

function testLegacyVictoryFixtureAndTamperDetection(): void {
  const fixture = loadFixture()
  const replayed = replayTo(fixture)
  assert(replayed.winner === 'players', 'The legacy fixture still replays to a player victory')
  assert(stateDigest(replayed) === fixture.steps[fixture.steps.length - 1]!.digest,
    'The legacy fixture final digest matches its recorded final state')

  const digestTamper = JSON.parse(JSON.stringify(fixture)) as Replay
  digestTamper.steps[145]!.digest = '0000000000000000'
  expectMismatch(digestTamper, 146, 'A tampered pause digest is rejected')

  const rngTamper = JSON.parse(JSON.stringify(fixture)) as Replay
  rngTamper.steps[145]!.rngBefore++
  expectMismatch(rngTamper, 146, 'A tampered RNG cursor is rejected')

  const finalTamper = JSON.parse(JSON.stringify(fixture)) as Replay
  finalTamper.steps[finalTamper.steps.length - 1]!.digest = 'deadbeefdeadbeef'
  expectMismatch(finalTamper, finalTamper.steps.length, 'A tampered final digest is rejected')

  const paused = replayTo(fixture, 146)
  assert(paused.pendingEffect?.remainingEffects.length === 2, 'Step 146 pauses on the Strike effect queue')
  const derivedVariants = [
    (state: ReturnType<typeof replayTo>) => {
      ;(state.pendingEffect!.remainingEffects[1] as { counter: string }).counter = 'mana'
    },
    (state: ReturnType<typeof replayTo>) => {
      ;(state.pendingEffect!.remainingEffects[1] as unknown as Record<string, unknown>).legacy = true
    },
    (state: ReturnType<typeof replayTo>) => {
      state.pendingEffect!.remainingEffects = [
        state.pendingEffect!.remainingEffects[0]!,
        { kind: 'resolve_strike', count: 1 },
        state.pendingEffect!.remainingEffects[1]!,
      ]
    },
    (state: ReturnType<typeof replayTo>) => {
      state.pendingEffect!.remainingEffects.push(
        { kind: 'return_strike_card', cardId: 'eviscerate' },
        { kind: 'lose_nemesis_counter', counter: 'fury', amount: 3 },
      )
    },
  ]
  for (const mutate of derivedVariants) {
    const variant = JSON.parse(JSON.stringify(paused)) as ReturnType<typeof replayTo>
    mutate(variant)
    const tampered = JSON.parse(JSON.stringify(fixture)) as Replay
    tampered.steps[145]!.digest = stateDigest(variant)
    expectMismatch(tampered, 146, 'Legacy queue matching accepts only the exact old Rageborne order')
  }
}

function main(): void {
  testRageborneReturnsStrikeBeforeLosingFury()
  testLegacyVictoryFixtureAndTamperDetection()
  console.log('Rageborne replay compatibility tests passed.')
}

main()
