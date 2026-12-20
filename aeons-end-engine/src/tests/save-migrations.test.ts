import { createTwoPlayerScenario } from '../data'
import { createGame } from '../engine'
import { CURRENT_SAVE_FORMAT_VERSION, migrateGameState } from '../engine/save-migrations'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function createRemnantGame() {
  return createGame(createTwoPlayerScenario(['remnant', 'brama'], 'rageborne', 'standard'))
}

function testCurrentVersionAndPureMigration(): void {
  assertEqual(CURRENT_SAVE_FORMAT_VERSION, 4, 'Current save format is v4')
  const game = createRemnantGame()
  const before = JSON.stringify(game)
  const migrated = migrateGameState(game)
  assertEqual(JSON.stringify(game), before, 'Migration does not mutate its source')
  assert(migrated !== game, 'Migration returns an independent GameState')
  assert(migrated.players !== game.players, 'Migration clones nested player state')
  assertEqual(JSON.stringify(migrateGameState(migrated)), JSON.stringify(migrated), 'Migration is idempotent')
}

function testLegacyRemnantRiftMigration(): void {
  const game = createRemnantGame()
  const remnant = game.players.find(player => player.mageType === 'remnant')!
  const rift3 = remnant.breaches.find(breach => breach.index === 3)!
  const rift4 = remnant.breaches.find(breach => breach.index === 4)!
  Reflect.deleteProperty(rift3, 'focusCount')
  rift3.focusToOpen = 99
  rift3.opened = true
  rift3.focusDirection = 'south'
  rift4.focusCount = 1
  rift4.focusToOpen = 99
  rift4.opened = true
  rift4.focusDirection = 'west'

  const migrated = migrateGameState(game)
  const migratedPlayer = migrated.players.find(player => player.mageType === 'remnant')!
  const migratedRift3 = migratedPlayer.breaches.find(breach => breach.index === 3)!
  const migratedRift4 = migratedPlayer.breaches.find(breach => breach.index === 4)!
  assertEqual(migratedRift3.focusToOpen, 3, 'Rift III receives its current focus cost')
  assertEqual(migratedRift3.focusCount, 3, 'Legacy open Rift III receives full focus progress')
  assertEqual(migratedRift3.focusDirection, 'north', 'Open Rift III uses its open direction')
  assert(migratedRift3.opened, 'Legacy open Rift III remains open')
  assertEqual(migratedRift4.focusToOpen, 2, 'Rift IV receives its current focus cost')
  assertEqual(migratedRift4.focusCount, 1, 'Partial Rift IV focus progress is preserved')
  assertEqual(migratedRift4.focusDirection, 'north', 'Partial Rift IV focus advances to the next direction')
  assert(!migratedRift4.opened, 'Rift IV opened flag is reconciled with focus progress')

  rift4.focusCount = 99
  const clamped = migrateGameState(game).players.find(player => player.mageType === 'remnant')!
    .breaches.find(breach => breach.index === 4)!
  assertEqual(clamped.focusCount, 2, 'Rift focus progress is clamped to its open cost')
  assert(clamped.opened, 'Clamped full Rift focus opens the Breach')
}

function testNonRemnantStateIsPreserved(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne', 'standard'))
  const before = JSON.stringify(game)
  const migrated = migrateGameState(game)
  assertEqual(JSON.stringify(migrated), before, 'Non-Remnant state passes through unchanged')
}

testCurrentVersionAndPureMigration()
testLegacyRemnantRiftMigration()
testNonRemnantStateIsPreserved()
console.log('Save migration tests passed.')
