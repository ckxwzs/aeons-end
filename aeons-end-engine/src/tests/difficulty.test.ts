import { createGame, resolveEffects, resolvePendingDecision } from '../engine'
import { createTwoPlayerScenario, getCard, getNemesisDefinition, MAGES } from '../data'
import { difficultySatisfies, usesIncreasedDifficulty, type NemesisDifficulty } from '../types'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function testSharedDifficultyClassification(): void {
  assertEqual(usesIncreasedDifficulty('beginner'), false, 'Beginner does not use increased-difficulty rules')
  assertEqual(usesIncreasedDifficulty('standard'), false, 'Standard does not use increased-difficulty rules')
  assertEqual(usesIncreasedDifficulty('increased'), true, 'Increased uses increased-difficulty rules')
  assertEqual(usesIncreasedDifficulty('extinction'), true, 'Extinction uses increased-difficulty rules')
  assertEqual(difficultySatisfies('extinction', 'increased'), true, 'Extinction satisfies an increased condition')
  assertEqual(difficultySatisfies('extinction', 'standard'), false, 'Extinction does not satisfy a standard condition')
  assertEqual(difficultySatisfies('beginner', 'increased'), false, 'Beginner does not satisfy an increased condition')
  assertEqual(difficultySatisfies('beginner', 'standard'), true, 'Beginner satisfies a standard condition')
  assertEqual(difficultySatisfies('standard', 'increased'), false, 'Standard does not satisfy an increased condition')
  assertEqual(difficultySatisfies('increased', 'increased'), true, 'Increased satisfies an increased condition')
  assertEqual(difficultySatisfies('increased', 'standard'), false, 'Increased does not satisfy a standard condition')
}

function testStartingLifeByDifficulty(): void {
  const jian = MAGES.jian!.hp
  const brama = MAGES.brama!.hp
  const rageborneHp = getNemesisDefinition('rageborne').hp
  const expectations: Array<{
    difficulty: NemesisDifficulty
    player: number
    gravehold: number
    nemesis: number
  }> = [
    { difficulty: 'beginner', player: 12, gravehold: 35, nemesis: rageborneHp - 10 },
    { difficulty: 'standard', player: 10, gravehold: 30, nemesis: rageborneHp },
    { difficulty: 'increased', player: 10, gravehold: 30, nemesis: rageborneHp },
    { difficulty: 'extinction', player: 8, gravehold: 25, nemesis: rageborneHp + 10 },
  ]
  for (const expected of expectations) {
    const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne', expected.difficulty))
    assertEqual(game.nemesis.difficulty, expected.difficulty, `${expected.difficulty} is stored on the game`)
    assertEqual(game.players[0]!.maxHp, jian + (expected.player - 10),
      `${expected.difficulty} adjusts the first Mage's maximum life`)
    assertEqual(game.players[1]!.maxHp, brama + (expected.player - 10),
      `${expected.difficulty} adjusts the second Mage's maximum life`)
    for (const player of game.players) {
      assertEqual(player.hp, player.maxHp, `${expected.difficulty} starts each Mage at full life`)
      assertEqual(player.hp, expected.player, `${expected.difficulty} starts a Mage with the rulebook life`)
    }
    assertEqual(game.gravehold.hp, expected.gravehold, `${expected.difficulty} sets Gravehold's starting life`)
    assertEqual(game.gravehold.maxHp, expected.gravehold, `${expected.difficulty} sets Gravehold's maximum life`)
    assertEqual(game.nemesis.hp, expected.nemesis, `${expected.difficulty} sets the Nemesis's starting life`)
    assertEqual(game.nemesis.maxHp, expected.nemesis, `${expected.difficulty} sets the Nemesis's maximum life`)
  }
}

function strikeFuryAfterStrike(difficulty: NemesisDifficulty): number {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne', difficulty))
  game.nemesis.strikeDeck = ['devastate']
  game.nemesis.counters.fury = 4
  resolveEffects(game, game.players[0]!.id, [{ kind: 'resolve_strike' }])
  const decision = game.pendingDecision
  assert(decision?.kind === 'confirm_nemesis_draw', 'Strike draw asks for confirmation')
  resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_draw', accepted: true })
  assertEqual(game.pendingDecision, null, 'Strike resolution completes')
  assert(game.nemesis.strikeDeck.includes('devastate'), 'Resolved Strike returns to the Strike deck')
  return game.nemesis.counters.fury ?? -1
}

function testRageborneStrikeUsesDifficultyRules(): void {
  assertEqual(strikeFuryAfterStrike('beginner'), 1, 'Beginner uses standard Rageborne Strike rules (lose 3 Fury)')
  assertEqual(strikeFuryAfterStrike('standard'), 1, 'Standard loses 3 Fury after a Strike')
  assertEqual(strikeFuryAfterStrike('increased'), 3, 'Increased loses 1 Fury after a Strike')
  assertEqual(strikeFuryAfterStrike('extinction'), 3, 'Extinction uses increased Rageborne Strike rules (lose 1 Fury)')
}

function testCrookedMaskExtinctionUsesIncreasedSetup(): void {
  const extinction = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask', 'extinction'))
  for (const player of extinction.players) {
    assertEqual(getCard(player.deck[player.deck.length - 1]!).type, 'corruption',
      'Extinction places an unseen Corruption on each starting deck bottom')
    assertEqual(player.hp, 8, 'Extinction Crooked Mask starts Mages with 8 life')
  }
  assertEqual(extinction.nemesis.corruptionDeck?.length, 9,
    'Extinction removes one Corruption per Mage for their starting decks')
  assertEqual(extinction.nemesis.hp, getNemesisDefinition('crooked_mask').hp + 10,
    'Extinction adds 10 life to Crooked Mask')

  const standard = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask', 'standard'))
  assertEqual(standard.nemesis.corruptionDeck?.length, 11,
    'Standard Crooked Mask keeps all Corruption cards in the Corruption deck')
  for (const player of standard.players) {
    assert(!player.deck.some(cardId => getCard(cardId).type === 'corruption'),
      'Standard Crooked Mask does not add Corruption to starting decks')
  }
}

function testPrinceOfGluttonsExtinctionUsesIncreasedSetup(): void {
  const extinction = createGame(createTwoPlayerScenario(['jian', 'brama'], 'prince_of_gluttons', 'extinction'))
  const decision = extinction.pendingDecision
  assert(decision?.kind === 'select_setup_devour_pile',
    'Extinction Prince of Gluttons setup asks for the increased-difficulty Devours')
  assertEqual(decision.remainingChoices, 9,
    'Extinction applies the increased difficulty nine extra Devours')
  assertEqual(extinction.nemesis.hp, getNemesisDefinition('prince_of_gluttons').hp + 10,
    'Extinction adds 10 life to Prince of Gluttons')

  const standard = createGame(createTwoPlayerScenario(['jian', 'brama'], 'prince_of_gluttons', 'standard'))
  assertEqual(standard.pendingDecision, null,
    'Standard Prince of Gluttons setup has no extra Devour decision')
  assertEqual(standard.nemesis.hp, getNemesisDefinition('prince_of_gluttons').hp,
    'Standard Prince of Gluttons keeps its printed life')
}

function testTwiceDeadProphetExtinctionAppliesBothBonuses(): void {
  const printed = getNemesisDefinition('twice_dead_prophet').hp
  const standard = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet', 'standard'))
  assertEqual(standard.nemesis.hp, printed, 'Standard Twice-Dead Prophet starts at printed life')
  const increased = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet', 'increased'))
  assertEqual(increased.nemesis.hp, printed + 20,
    'Increased Twice-Dead Prophet adds its panel bonus')
  const extinction = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet', 'extinction'))
  assertEqual(extinction.nemesis.hp, printed + 30,
    'Extinction combines the +10 rulebook bonus with the increased-difficulty setup bonus')
  assertEqual(extinction.players[0]!.hp, 8, 'Extinction also lowers player life')
  assertEqual(extinction.gravehold.hp, 25, 'Extinction also lowers Gravehold life')
}

function main(): void {
  testSharedDifficultyClassification()
  testStartingLifeByDifficulty()
  testRageborneStrikeUsesDifficultyRules()
  testCrookedMaskExtinctionUsesIncreasedSetup()
  testPrinceOfGluttonsExtinctionUsesIncreasedSetup()
  testTwiceDeadProphetExtinctionAppliesBothBonuses()
  console.log('Difficulty tests passed')
}

main()
