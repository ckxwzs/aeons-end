import { createMultiPlayerScenario, NEMESES } from '../data'
import { startTurn, activateAbility, createGame, resolveCardEffects, resolveEffects, resolvePendingDecision } from '../engine'
import { BASIC_NEMESIS_CARDS_BY_TIER } from '../data/wave1/nemeses/cards'
import type { GameState } from '../types'

declare const console: { log(message: string): void }
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

// War Eternal rulebook, pp. 8, 10 and 20: standard turn cards and basic Nemesis counts.
for (const [count, copies, tiers] of [
  [1, 3, [1, 3, 7]], [2, 2, [3, 5, 7]], [3, 1, [5, 6, 7]], [4, 1, [8, 7, 7]],
] as const) {
  for (const type of Object.keys(NEMESES)) {
    const mages = ['jian', 'brama', 'mist', 'lash'].slice(0, count)
    const scenario = createMultiPlayerScenario(mages, type, 'standard', 123)
    const game = createGame(scenario)
    const label = `${type} with ${count} Mage(s)`
    assert(game.players.length === count, label)
    assert(game.turnOrderDeck.length === (count === 1 ? 5 : 6), `${label}: turn deck size`)
    for (const player of game.players) {
      assert(game.turnOrderDeck.filter(id => id === player.id).length === copies, `${label}: player cards`)
    }
    assert(game.turnOrderDeck.filter(id => id === 'wild').length === (count === 3 ? 1 : 0), `${label}: wild`)
    assert(game.turnOrderDeck.filter(id => id === 'nemesis').length === 2, `${label}: Nemesis turns`)
    for (const tier of [1, 2, 3] as const) {
      const basics = game.nemesis.deck.filter(id => BASIC_NEMESIS_CARDS_BY_TIER[tier].includes(id))
      assert(basics.length === tiers[tier - 1], `${label}: tier ${tier} basic count ${basics.length}`)
    }
  }
}
console.log('All 28 scenario setup combinations passed.')

function testAllyChargeFromReconnectTissue(): void {
  const game = createGame(createMultiPlayerScenario(['tressa', 'brama'], 'rageborne', 'standard', 123))
  const tressa = game.players[0]!
  const ally = game.players[1]!
  const setup = game.pendingDecision
  assert(setup?.kind === 'select_cards' && setup.candidates.length > 0,
    'Tressa setup offers a revealed Vault card')
  resolvePendingDecision(game, setup.id, { kind: 'select_cards', choices: [setup.candidates[0]!] })
  const setupFinished = !game.pendingDecision && !game.pendingEffect
  if (!setupFinished) throw new Error('Tressa setup must finish before the turn')

  game.currentTurn = tressa.id
  game.currentPhase = 'main'
  tressa.charge = tressa.chargeThreshold
  ally.charge = 0
  game.chargeGainEvents = []
  activateAbility(game, tressa.id)

  assert(ally.charge === 2, 'Reconnect Tissue gives the chosen ally two charge')
  assert(tressa.charge === 0, 'Tressa spends her own charge to use Reconnect Tissue')
  const events = game.chargeGainEvents ?? []
  assert(events.length === 1 && events[0]!.playerId === ally.id && events[0]!.amount === 2,
    'Charge feedback records the ally as the recipient')
  assert(game.pendingDecision?.kind === 'select_cards' && game.pendingEffect?.effectPlayerId === ally.id,
    'The follow-up destruction prompt belongs to the charged ally')
}

function testMagesTalismanChargesSelfAndAllyOnceEach(): void {
  const game = createGame(createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 123))
  const [caster, ally] = game.players
  assert(caster && ally, 'The scenario has two players')
  game.chargeGainEvents = []
  resolveCardEffects(game, caster.id, 'mages_talisman', { kind: 'on_play' })

  assert(caster.charge === 1, 'Mage\'s Talisman gives its user one charge')
  assert(ally.charge === 1, 'Mage\'s Talisman gives the ally one charge')
  const events = game.chargeGainEvents ?? []
  assert(events.length === 2, 'Mage\'s Talisman records one gain per recipient')
  for (const player of [caster, ally]) {
    const own = events.filter(event => event.playerId === player.id)
    assert(own.length === 1 && own[0]!.amount === 1, `${player.mageType} gains charge exactly once`)
  }
}

function exhaustMage(game: GameState, playerId: string): string[] {
  const player = game.players.find(candidate => candidate.id === playerId)
  assert(player, 'The scenario contains the Mage to exhaust')
  const messages = resolveEffects(game, playerId, [{
    kind: 'deal_player_damage', amount: player.hp + 1, target: 'self',
  }])
  let decision = game.pendingDecision
  while (decision?.kind === 'select_exhaust_breach') {
    messages.push(...resolvePendingDecision(game, decision.id, {
      kind: 'select_exhaust_breach', choice: decision.candidates[0]!,
    }))
    decision = game.pendingDecision
  }
  return messages
}

function testSingleExhaustionDoesNotLoseButZeroGraveholdLoses(): void {
  const game = createGame(createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 123))
  const [first, second] = game.players
  assert(first && second, 'The scenario has two players')
  exhaustMage(game, first.id)

  assert(first.exhausted && first.hp === 0, 'The damaged Mage is exhausted at zero life')
  assert(!game.gameOver && game.winner === null, 'Exhausting one of two Mages does not end the game')
  assert(!second.exhausted, 'The ally remains active after the first Mage is exhausted')

  game.gravehold.hp = 1
  resolveEffects(game, first.id, [{ kind: 'deal_damage', amount: 1, target: 'gravehold' }])
  assert(game.gravehold.hp === 0, 'Gravehold damage clamps life at zero')
  assert(game.gameOver && game.winner === 'nemesis', 'Gravehold reaching zero loses the game')
}

function testAllMagesExhaustedLoses(): void {
  const game = createGame(createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 123))
  const [first, second] = game.players
  assert(first && second, 'The scenario has two players')
  exhaustMage(game, first.id)
  assert(!game.gameOver, 'The game continues while one Mage can still act')

  const messages = exhaustMage(game, second.id)
  assert(first.exhausted && second.exhausted, 'Both Mages are exhausted')
  assert(game.gameOver && game.winner === 'nemesis', 'Exhausting every Mage loses the game')
  assert(messages.some(message => message.includes('All mages exhausted')),
    'The final exhaustion reports the all-Mages-exhausted defeat')
}

testAllyChargeFromReconnectTissue()
testMagesTalismanChargesSelfAndAllyOnceEach()
testSingleExhaustionDoesNotLoseButZeroGraveholdLoses()
testAllMagesExhaustedLoses()
console.log('All multiplayer charge and exhaustion tests passed.')

function testSoloAndWild(): void {
  const solo = createGame(createMultiPlayerScenario(['jian'], 'rageborne', 'standard', 1))
  const mage = solo.players[0]!
  resolveCardEffects(solo, mage.id, 'mages_talisman', { kind: 'on_play' })
  assert(mage.charge === 2, 'True solo is both self and ally')
  exhaustMage(solo, mage.id)
  assert(mage.exhausted && !solo.gameOver, 'Solo exhaustion is not defeat')
  solo.gravehold.hp = 2
  resolveEffects(solo, mage.id, [{ kind: 'deal_player_damage', amount: 1, target: 'self' }])
  assert(solo.gameOver && solo.gravehold.hp === 0, 'Exhausted solo damage doubles against Gravehold')

  const game = createGame(createMultiPlayerScenario(['jian', 'lash', 'mist'], 'rageborne', 'standard', 9))
  game.turnOrderDeck = ['wild', ...game.turnOrderDeck.filter(id => id !== 'wild')]
  startTurn(game)
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_player_target' && decision.wildTurn, 'Wild turn requires a Mage choice')
  const restored: GameState = JSON.parse(JSON.stringify(game))
  const before = JSON.stringify(restored)
  resolvePendingDecision(restored, decision.id, { kind: 'select_player_target', target: { kind: 'player', playerId: 'invalid' } })
  assert(JSON.stringify(restored) === before, 'Invalid Wild choice cannot consume the turn')
  const lash = restored.players[1]!
  resolvePendingDecision(restored, decision.id, { kind: 'select_player_target', target: { kind: 'player', playerId: lash.id } })
  assert(restored.currentTurn === lash.id && restored.turnOrderDiscard.join() === 'wild', 'Wild card remains distinct from its actor')
  restored.currentPhase = 'main'
  resolveEffects(restored, lash.id, [{ kind: 'shuffle_turn_order_card', damage: 1 }])
  const pick = restored.pendingDecision
  assert(pick?.kind === 'select_turn_order_card' && pick.cards[0]?.cardId === 'wild', 'Wild can be shuffled back')
  resolvePendingDecision(restored, pick.id, { kind: 'select_turn_order_card', choice: pick.cards[0] })
  const affected = restored.pendingDecision
  assert(affected?.kind === 'select_player_target' && affected.wildShuffle, 'Choose the Mage affected by Wild')
  const victim = restored.players[2]!
  resolvePendingDecision(restored, affected.id, { kind: 'select_player_target', target: { kind: 'player', playerId: victim.id } })
  assert(victim.hp === 9 && lash.hp === 10 && restored.turnOrderDeck.includes('wild'), 'Only the chosen Mage suffers Wild damage')
}
testSoloAndWild()
