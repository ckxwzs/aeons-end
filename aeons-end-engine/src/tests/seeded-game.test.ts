import { createTwoPlayerScenario, getCard, DEFAULT_MARKET_SLOTS, NEMESES } from '../data'
import { migrateGameState } from '../engine/save-migrations'
import { beginReplay, execute, replayTo } from '../engine/replay'
import { stateDigest } from '../engine/state-digest'
import {
  advanceNemesisTurn,
  createGame,
  gainCard, getCastableSpells, getSpellBreachTargets, getTotalAether,
  resolveEffects,
  resolvePendingDecision,
  startTurn,
} from '../engine'
import type { GameState, PendingDecision, PendingDecisionAnswer } from '../types'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function assertUint32(value: unknown, message: string): asserts value is number {
  assert(
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xFFFFFFFF,
    `${message}: expected a uint32, got ${String(value)}`,
  )
}

function createSeededGame(seed: number): GameState {
  return createGame({
    ...createTwoPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', {
      mode: 'template1',
      slots: [],
    }),
    seed,
  })
}

function prepareForLongNemesisRun(game: GameState): void {
  game.gravehold.hp = 999
  game.gravehold.maxHp = 999
  for (const player of game.players) {
    player.hp = 999
    player.maxHp = 999
  }
}

function preppedSpellKey(choice: {
  playerId: string; breachIndex: number; spellIndex: number; cardId: string
}): string {
  return `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`
}

function answerPendingDecision(game: GameState, decision: PendingDecision): PendingDecisionAnswer {
  switch (decision.kind) {
    case 'choose_one': {
      const option = decision.options.find(candidate => !candidate.disabled)
      assert(option, 'choose_one must expose an enabled option')
      return { kind: 'choose_one', optionId: option.id }
    }
    case 'choose_optional':
      return { kind: 'choose_optional', accepted: !decision.accept.disabled }
    case 'select_cards': {
      const choices = decision.candidates
        .filter(candidate => !candidate.disabled)
        .slice(0, decision.min)
      return { kind: 'select_cards', choices }
    }
    case 'distribute_cards':
      return {
        kind: 'distribute_cards',
        assignments: decision.cards.map((card, index) => ({
          instanceId: card.instanceId,
          playerId: decision.players[index % decision.players.length]!,
        })),
      }
    case 'place_specific_deck_card': {
      const card = decision.cards[0]
      assert(card, 'place_specific_deck_card must contain a card')
      return { kind: 'place_specific_deck_card', cardId: card.cardId, placement: 'top', slot: card.slot }
    }
    case 'select_prepped_spell':
      return { kind: 'select_prepped_spell', choice: decision.candidates[0] ?? null }
    case 'select_breach': {
      const choice = decision.candidates[0]
      assert(choice, 'select_breach must contain a Breach')
      return { kind: 'select_breach', choice }
    }
    case 'select_conjure_breach':
      return { kind: 'select_conjure_breach', choice: decision.candidates[0] ?? null }
    case 'select_exhaust_breach': {
      const choice = decision.candidates[0]
      assert(choice, 'select_exhaust_breach must contain a Breach')
      return { kind: 'select_exhaust_breach', choice }
    }
    case 'select_prepped_spells': {
      const choices = [...(decision.requiredChoices ?? [])]
      const selectedKeys = new Set(choices.map(preppedSpellKey))
      for (const candidate of decision.candidates) {
        if (choices.length >= decision.min) break
        const key = preppedSpellKey(candidate)
        if (selectedKeys.has(key)) continue
        choices.push(candidate)
        selectedKeys.add(key)
      }
      return { kind: 'select_prepped_spells', choices }
    }
    case 'select_collective_cards':
      return {
        kind: 'select_collective_cards',
        choices: decision.candidates.slice(0, decision.min),
      }
    case 'select_life_target': {
      const target = decision.targets[0]
      assert(target, 'select_life_target must contain a target')
      return { kind: 'select_life_target', target }
    }
    case 'select_player_target': {
      const target = decision.targets[0]
      assert(target, 'select_player_target must contain a target')
      return { kind: 'select_player_target', target }
    }
    case 'select_damage_target': {
      const target = decision.targets[0]
      assert(target, 'select_damage_target must contain a target')
      return { kind: 'select_damage_target', target }
    }
    case 'allocate_divided_damage': {
      const allocation = game.pendingEffect?.dividedDamageAllocation
      if (allocation && allocation.remaining > 0) {
        const target = decision.targets[0]
        assert(target, 'allocate_divided_damage must contain a target')
        return { kind: 'allocate_divided_damage', action: 'add', targetId: target.id }
      }
      return { kind: 'allocate_divided_damage', action: 'confirm' }
    }
    case 'confirm_oracle_nemesis_damage_target':
      return { kind: 'confirm_oracle_nemesis_damage_target', accepted: true }
    case 'choose_token_amount':
      return { kind: 'choose_token_amount', amount: decision.minAmount }
    case 'select_market_pile': {
      const choice = decision.candidates[0]
      assert(choice, 'select_market_pile must contain a pile')
      return { kind: 'select_market_pile', choice }
    }
    case 'select_setup_devour_pile': {
      const choice = decision.candidates[0]
      assert(choice, 'select_setup_devour_pile must contain a pile')
      return { kind: 'select_setup_devour_pile', choice }
    }
    case 'select_setup_exiled_pile': {
      const choice = decision.candidates[0]
      assert(choice, 'select_setup_exiled_pile must contain a pile')
      return { kind: 'select_setup_exiled_pile', choice }
    }
    case 'select_setup_supply_replacement': {
      const choice = decision.candidates[0]
      assert(choice, 'select_setup_supply_replacement must contain a pile')
      return { kind: 'select_setup_supply_replacement', choice }
    }
    case 'reorder_turn_order':
      return { kind: 'reorder_turn_order', order: decision.cards.map(card => card.index) }
    case 'select_turn_order_card': {
      const choice = decision.cards[0]
      assert(choice, 'select_turn_order_card must contain a card')
      return { kind: 'select_turn_order_card', choice }
    }
    case 'confirm_turn_order_reveal':
      return { kind: 'confirm_turn_order_reveal', accepted: true }
    case 'confirm_nemesis_draw':
      return { kind: 'confirm_nemesis_draw', accepted: true }
    case 'confirm_nemesis_effect':
      return { kind: 'confirm_nemesis_effect', accepted: true }
    case 'confirm_revealed_card':
      return { kind: 'confirm_revealed_card', accepted: true }
    case 'choose_turn_order_position':
      return { kind: 'choose_turn_order_position', position: 'top' }
    case 'confirm_prepped_effect':
      return { kind: 'confirm_prepped_effect', accepted: true }
    case 'confirm_player_card_effect':
      return { kind: 'confirm_player_card_effect', accepted: true }
    case 'await_card_motions':
      return { kind: 'await_card_motions', accepted: true }
  }
}

function resolveAllPendingDecisions(game: GameState): void {
  let steps = 0
  while (game.pendingDecision) {
    steps++
    assert(steps < 1000, 'Pending decisions must resolve without looping')
    const decision = game.pendingDecision
    resolvePendingDecision(game, decision.id, answerPendingDecision(game, decision))
  }
  assertEqual(game.pendingEffect, null, 'Effect resolution finishes once its decisions resolve')
}

function runNemesisTurn(game: GameState): void {
  // Use the real startTurn path while forcing the next actor to be the Nemesis.
  game.turnOrderDeck = ['nemesis']
  game.turnOrderDiscard = []
  startTurn(game)
  assertEqual(game.currentTurn, 'nemesis', 'The seeded test turn belongs to the Nemesis')

  let steps = 0
  while (!game.gameOver && game.nemesisResolution) {
    steps++
    assert(steps < 1000, 'Nemesis turn resolution must terminate')
    if (game.pendingDecision) {
      resolveAllPendingDecisions(game)
      continue
    }
    assertEqual(game.pendingEffect, null, 'A pending effect must be paired with a decision')
    advanceNemesisTurn(game)
  }
}

function performRuntimeShuffle(game: GameState): void {
  const player = game.players[0]!
  gainCard(game, player.id, 'crystal', 'discard_top', undefined, false)
  gainCard(game, player.id, 'crystal', 'discard_top', undefined, false)
  resolveEffects(game, player.id, [
    { kind: 'shuffle_discard_into_deck', target: 'self' },
  ], undefined, 0, player.id)
  resolveAllPendingDecisions(game)
}

function testSeedMetadataAndSerializability(): void {
  const game = createSeededGame(123)
  assertEqual(game.seed, 123, 'Game stores the requested seed')
  assertUint32(game.rngState, 'Initial RNG state is a serializable uint32')
  assertUint32(game.seed, 'Stored seed is a serializable uint32')

  const restored = JSON.parse(JSON.stringify(game)) as GameState
  assertEqual(restored.seed, game.seed, 'Seed survives a JSON round-trip')
  assertEqual(restored.rngState, game.rngState, 'RNG state survives a JSON round-trip')
  assertEqual(JSON.stringify(restored), JSON.stringify(game), 'Fresh seeded state is fully JSON serializable')
}

function testSameSeedSevenNemesisTurnsWithRandomMarket(): void {
  const first = createSeededGame(123)
  const second = createSeededGame(123)

  assertEqual(first.scenario.marketSetup?.mode, 'template1', 'Seeded test scenario uses the randomized market setup')
  assertEqual(first.market.piles.length, 9, 'Randomized market fills all nine piles')
  assertEqual(
    JSON.stringify(first.market.piles),
    JSON.stringify(second.market.piles),
    'Same seed reproduces the randomized market',
  )
  assertEqual(
    JSON.stringify(first.turnOrderDeck),
    JSON.stringify(second.turnOrderDeck),
    'Same seed reproduces the initial turn-order deck',
  )
  assertEqual(JSON.stringify(first), JSON.stringify(second), 'Same seed and configuration produce identical setup state')

  prepareForLongNemesisRun(first)
  prepareForLongNemesisRun(second)
  for (let turn = 0; turn < 7; turn++) {
    runNemesisTurn(first)
    runNemesisTurn(second)
    assertEqual(
      JSON.stringify(first),
      JSON.stringify(second),
      `Same seed and configuration stay identical after Nemesis turn ${turn + 1}`,
    )
  }
  assertEqual(first.nemesis.nemesisTurnNumber, 7, 'The seeded game completed seven Nemesis turns')
  assert(!first.gameOver, 'Stabilized seeded game remains active for all seven Nemesis turns')
  assertUint32(first.rngState, 'RNG state remains a uint32 after seven Nemesis turns')
  assertEqual(first.rngState, second.rngState, 'Same seed keeps the same RNG state after seven Nemesis turns')
  assertEqual(
    JSON.stringify(first.market.piles),
    JSON.stringify(second.market.piles),
    'Same seed keeps the randomized market identical across the run',
  )
  assertEqual(
    JSON.stringify(first.nemesis.deck),
    JSON.stringify(second.nemesis.deck),
    'Same seed keeps the Nemesis deck identical across the run',
  )
}

function testDifferentSeedsDiverge(): void {
  const first = createSeededGame(123)
  const second = createSeededGame(456)
  assertEqual(first.seed, 123, 'First game stores its own seed')
  assertEqual(second.seed, 456, 'Second game stores its own seed')
  assert(first.rngState !== second.rngState, 'Different seeds produce different initial RNG states')
  assert(
    JSON.stringify(first.market.piles) !== JSON.stringify(second.market.piles) ||
      JSON.stringify(first.turnOrderDeck) !== JSON.stringify(second.turnOrderDeck) ||
      JSON.stringify(first.nemesis.deck) !== JSON.stringify(second.nemesis.deck),
    'Different seeds produce different randomized setup state',
  )
  assert(JSON.stringify(first) !== JSON.stringify(second), 'Different seeds produce different initial game states')
}

function testRuntimeShuffleAndSaveContinuation(): void {
  const original = createSeededGame(123)
  const replay = createSeededGame(123)

  const beforeShuffle = original.rngState
  performRuntimeShuffle(original)
  assert(original.rngState !== beforeShuffle, 'A runtime shuffle advances the serialized RNG state')
  assertUint32(original.rngState, 'RNG state remains a uint32 after a runtime shuffle')
  performRuntimeShuffle(replay)
  assertEqual(JSON.stringify(original), JSON.stringify(replay), 'Same seed reproduces a real runtime shuffle')

  const saved = JSON.stringify(original)
  const restored = JSON.parse(saved) as GameState
  assertEqual(restored.seed, original.seed, 'Saved game preserves the seed')
  assertEqual(restored.rngState, original.rngState, 'Saved game preserves the RNG state')
  const beforeContinuedShuffle = original.rngState
  performRuntimeShuffle(original)
  performRuntimeShuffle(restored)
  assert(original.rngState !== beforeContinuedShuffle, 'Continued runtime shuffles keep advancing the RNG state')
  assertEqual(
    JSON.stringify(original),
    JSON.stringify(restored),
    'A game restored from JSON continues the same runtime RNG sequence',
  )
  assertUint32(restored.rngState, 'RNG state remains a uint32 after save and continuation')

  performRuntimeShuffle(replay)
  assertEqual(
    JSON.stringify(original),
    JSON.stringify(replay),
    'Restored continuation matches a clean replay with the same seed',
  )
}

function testIndependentGamesAreIsolated(): void {
  const first = createSeededGame(123)
  const initial = JSON.stringify(first)
  const second = createSeededGame(123)
  assertEqual(JSON.stringify(second), initial, 'Creating another game does not mutate the first game')

  performRuntimeShuffle(first)
  const firstAfterShuffle = JSON.stringify(first)
  const otherSeed = createSeededGame(999)
  performRuntimeShuffle(otherSeed)
  assertEqual(JSON.stringify(first), firstAfterShuffle, 'Advancing an unrelated seeded game does not affect the first game')

  performRuntimeShuffle(second)
  assertEqual(
    JSON.stringify(first),
    JSON.stringify(second),
    'Interleaved same-seed games advance independently and stay identical',
  )

  const fresh = createSeededGame(123)
  assertEqual(JSON.stringify(fresh), initial, 'A new game with the same seed starts from the same initial state')
}

function testSeedZeroIsExplicit(): void {
  const first = createSeededGame(0)
  const second = createSeededGame(0)
  const one = createSeededGame(1)

  assertEqual(first.seed, 0, 'Explicit seed 0 is stored as zero')
  assertUint32(first.rngState, 'Seed 0 initializes a uint32 RNG state')
  assertEqual(JSON.stringify(first), JSON.stringify(second), 'Seed 0 is deterministic across identical games')
  assert(first.rngState !== one.rngState, 'Seed 0 does not collide with seed 1')

  performRuntimeShuffle(first)
  performRuntimeShuffle(second)
  assertEqual(JSON.stringify(first), JSON.stringify(second), 'Seed 0 stays deterministic through runtime shuffles')
  assertUint32(first.rngState, 'Seed 0 keeps a uint32 RNG state after shuffling')
}

function testAllDecksAndMigration(): void {
  const originalRandom = Math.random
  try {
    Math.random = () => { throw new Error('A seeded game used ambient randomness') }
    for (const type of Object.keys(NEMESES)) {
      const scenario = { ...createTwoPlayerScenario(['inco', 'tressa'], type, 'increased', { mode: 'template1', slots: [] }), seed: 0xffffffff }
      const game = createGame(scenario)
      const other = createGame(scenario)
      assertEqual(JSON.stringify(game), JSON.stringify(other), `${type}: identical setup including special decks`)
      const preview = createGame({ ...scenario, marketSetup: { mode: 'template1', slots: game.market.piles.map(pile => pile.cardId) } })
      assertEqual(JSON.stringify(game.nemesis.deck), JSON.stringify(preview.nemesis.deck), `${type}: market preview does not advance deck RNG`)
    }
    const current = createSeededGame(0)
    const restored = migrateGameState(current)
    const legacy = JSON.parse(JSON.stringify(current))
    delete legacy.seed
    delete legacy.rngState
    delete legacy.scenario.seed
    const migrated = migrateGameState(legacy)
    assertEqual(JSON.stringify(migrated.turnOrderDeck), JSON.stringify(current.turnOrderDeck), 'Legacy order is preserved')
    assertEqual(migrated.rngState, 0, 'Legacy games get a deterministic continuation')
    assert(!('rngState' in legacy), 'Migration must not mutate the source')
    current.turnOrderDeck = []
    restored.turnOrderDeck = []
    startTurn(current)
    startTurn(restored)
    assertEqual(JSON.stringify(current), JSON.stringify(restored), 'Restoring the RNG cursor reproduces the next round')
  } finally {
    Math.random = originalRandom
  }
}

testAllDecksAndMigration()
testSeedMetadataAndSerializability()
testSameSeedSevenNemesisTurnsWithRandomMarket()
testDifferentSeedsDiverge()
testRuntimeShuffleAndSaveContinuation()
testIndependentGamesAreIsolated()
testSeedZeroIsExplicit()

function playToEnd(seed: number, fight: boolean) {
  const slots = [...DEFAULT_MARKET_SLOTS]
  slots[5] = 'feral_lightning'
  const game = createGame({ ...createTwoPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', { mode: 'manual', slots }), seed })
  const history = beginReplay(game)
  function settle() {
    for (let i = 0; game.pendingDecision && !game.gameOver; i++) {
      const pending = game.pendingDecision
      assert(i < 80, `Unresolved decision: ${pending.kind}`)
      execute(game, history, 'decide', pending.id, answerPendingDecision(game, pending))
    }
  }
  for (let turn = 0; !game.gameOver && turn < 150; turn++) {
    execute(game, history, 'startTurn')
    settle()
    const id = game.currentTurn
    if (id === 'nemesis') {
      for (let i = 0; game.nemesisResolution && !game.gameOver; i++) {
        assert(i < 100, 'Nemesis turn must finish')
        execute(game, history, 'advanceNemesis')
        settle()
      }
      continue
    }
    const player = game.players.find(item => item.id === id)!
    while (!game.gameOver) {
      const spells = getCastableSpells(game, id)
      const spell = spells.find(item => item.mustCast) ?? spells[0]
      if (!spell) break
      execute(game, history, 'cast', id, spell.breachIndex, spell.spellIndex)
      settle()
    }
    if (game.gameOver) break
    execute(game, history, 'phase', 'main')
    if (fight) {
      for (const card of [...player.hand]) {
        if (getCard(card).type !== 'gem') continue
        execute(game, history, 'play', id, card)
        settle()
      }
      for (const card of [...player.hand].sort((a, b) => getCard(b).cost - getCard(a).cost)) {
        const targets = getSpellBreachTargets(game, id, card)
        if (targets.length) {
          const index = targets[targets.length - 1]!
          execute(game, history, 'prep', id, card, index)
          const breach = player.breaches.find(item => item.index === index)!
          assertEqual(breach.preppedSpellInstanceIds?.length, breach.prepSpells.length,
            'Each prepped spell must have exactly one instance ID before any UI queries')
        }
      }
      if (getTotalAether(player) >= 5 && game.market.piles[5]!.remaining) execute(game, history, 'buy', id, 5)
      else if (getTotalAether(player) >= 3 && game.market.piles[0]!.remaining) execute(game, history, 'buy', id, 0)
      settle()
    }
    execute(game, history, 'phase', 'draw')
    execute(game, history, 'draw', id)
    settle()
    execute(game, history, 'checkEnd')
  }
  return { game, history }
}

for (const fight of [false, true]) {
  const { game, history } = playToEnd(99, fight)
  console.log([game.winner, game.round, game.nemesis.hp, history.steps.length])
  assert(game.gameOver, 'A real seeded game must reach a terminal state')
  const replayed = replayTo(JSON.parse(JSON.stringify(history)))
  assertEqual(stateDigest(replayed), stateDigest(game), 'Complete game reproduces the terminal state')
  assertEqual(replayed.winner, game.winner, 'Winner is preserved')
}
console.log('Seeded game tests passed.')
