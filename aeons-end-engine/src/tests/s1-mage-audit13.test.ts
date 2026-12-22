import { createMultiPlayerScenario } from '../data'
import {
  activateAbility, canActivateAbilityDuringMain, createGame, getPrepSpellLimit, playCard,
  prepSpell, resolveDrawPhase, resolvePendingDecision,
} from '../engine'
import type { GameState } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function mainPhase(game: GameState, playerId: string): void {
  game.currentTurn = playerId
  game.currentPhase = 'main'
}

function testLashCannotChooseWild(): void {
  const game = createGame(createMultiPlayerScenario(['lash', 'jian', 'brama'], 'rageborne', 'standard', 9))
  const lash = game.players[0]!
  const jian = game.players[1]!
  mainPhase(game, lash.id)
  lash.charge = lash.chargeThreshold

  game.turnOrderDiscard = ['wild']
  assert(!canActivateAbilityDuringMain(game, lash.id), 'Lash is unavailable when only Wild is discarded')
  const blocked = activateAbility(game, lash.id)
  assert(blocked !== null && !blocked.includes('Quicken Thought activated'),
    'Lash rejects a wild-only activation')
  assertEqual(lash.charge, lash.chargeThreshold, 'Lash keeps its charge when only Wild is available')
  assertEqual(game.pendingDecision, null, 'Lash creates no decision from a wild-only discard')

  game.turnOrderDiscard = ['nemesis', 'wild']
  assert(!canActivateAbilityDuringMain(game, lash.id), 'Lash ignores Nemesis and Wild turn-order cards')
  activateAbility(game, lash.id)
  assertEqual(lash.charge, lash.chargeThreshold, 'Lash keeps charge when Nemesis is the only other discard')
  assertEqual(game.pendingDecision, null, 'Lash creates no decision with only Nemesis and Wild')

  game.turnOrderDiscard = ['wild', jian.id]
  assert(canActivateAbilityDuringMain(game, lash.id), 'Lash is available when a player card is discarded')
  assert(activateAbility(game, lash.id)?.includes('Quicken Thought activated'), 'Lash activates with a player card')
  assertEqual(lash.charge, 0, 'Lash spends charge once activation is legal')
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_turn_order_card', 'Lash offers a turn-order card decision')
  assertEqual(decision.cards.map(card => card.cardId).join(','), jian.id,
    'Lash excludes Wild from the turn-order card choices')
  resolvePendingDecision(game, decision.id, {
    kind: 'select_turn_order_card', choice: decision.cards[0]!,
  })
  assertEqual(jian.hp, jian.maxHp - 1, 'Lash damages the chosen player card owner')
  assert(game.turnOrderDiscard.includes('wild'), 'Wild remains in the turn-order discard pile')
  assert(!game.turnOrderDiscard.includes(jian.id), 'The chosen player card leaves the discard pile')
  assert(game.turnOrderDeck.includes(jian.id), 'The chosen player card enters the turn-order deck')
}

function testKadirPrepLimitOnlyOpensOpenedBreaches(): void {
  const game = createGame('kadir', 'brama')
  const kadir = game.players[0]!
  const active = game.players[1]!
  mainPhase(game, active.id)
  kadir.charge = kadir.chargeThreshold
  active.discard = ['crystal']
  active.hand = ['spark', 'buried_light', 'spark', 'spark']
  const openedBreach = active.breaches.find(breach => breach.index === 1)!
  const focusedClosedBreach = active.breaches.find(breach => breach.index === 2)!
  const closedBreach = active.breaches.find(breach => breach.index === 3)!
  openedBreach.opened = true
  openedBreach.focusedThisTurn = false
  focusedClosedBreach.opened = false
  focusedClosedBreach.focusedThisTurn = true
  closedBreach.opened = false
  closedBreach.focusedThisTurn = false

  assert(activateAbility(game, kadir.id)?.includes('Otherworldly Gate activated'), 'Kadir activates')
  assertEqual(game.pendingDecision, null, 'Kadir finishes when no discard spell is eligible')
  assertEqual(getPrepSpellLimit(active, 1), 2, 'Kadir raises the limit on an opened Breach')
  assertEqual(getPrepSpellLimit(active, 2), 1, 'Kadir does not raise the limit on a focused closed Breach')
  assertEqual(getPrepSpellLimit(active, 3), 1, 'Kadir does not raise the limit on a closed Breach')

  assert(prepSpell(game, active.id, 'spark', 2)?.includes('Prepped Spark'),
    'A focused closed Breach still accepts its standard single spell')
  const blockedClosed = prepSpell(game, active.id, 'spark', 2)
  assert(blockedClosed?.includes('already has 1 spell'), 'A closed Breach rejects Kadir\'s second spell')
  assertEqual(focusedClosedBreach.prepSpells.length, 1, 'The closed Breach holds only one spell')

  assert(prepSpell(game, active.id, 'spark', 1)?.includes('Prepped Spark'),
    'An opened Breach accepts the first spell')
  assert(prepSpell(game, active.id, 'buried_light', 1)?.includes('Prepped Buried Light'),
    'An opened Breach accepts Kadir\'s second spell')
  assertEqual(openedBreach.prepSpells.length, 2, 'The opened Breach holds both spells')
  assert(prepSpell(game, active.id, 'spark', 3)?.includes('Cannot prep on this breach'),
    'An unfocused closed Breach still rejects preparation')
  assertEqual(closedBreach.prepSpells.length, 0, 'The unfocused closed Breach stays empty')

  resolveDrawPhase(game, active.id)
  assertEqual(getPrepSpellLimit(active, 1), 1, 'Kadir\'s preparation limit resets at the draw phase')
}

function testTourmalineShardUsesSameAllyForDamageAndDestroy(): void {
  const threePlayer = createGame(createMultiPlayerScenario(['phaedraxa', 'jian', 'brama'], 'rageborne', 'standard', 9))
  const phaedraxa = threePlayer.players[0]!
  const jian = threePlayer.players[1]!
  const brama = threePlayer.players[2]!
  mainPhase(threePlayer, phaedraxa.id)
  phaedraxa.hand = ['tourmaline_shard']
  jian.hand = ['spark']
  brama.hand = ['crystal']

  assert(playCard(threePlayer, phaedraxa.id, 'tourmaline_shard')?.includes('Played Tourmaline Shard'),
    'Tourmaline Shard plays')
  const optional = threePlayer.pendingDecision
  assert(optional?.kind === 'choose_optional', 'Tourmaline Shard offers the ally damage effect')
  resolvePendingDecision(threePlayer, optional.id, { kind: 'choose_optional', accepted: true })
  const damageTarget = threePlayer.pendingDecision
  assert(damageTarget?.kind === 'select_player_target', 'Tourmaline Shard asks which ally suffers damage')
  assertEqual(damageTarget.targets.map(target => target.playerId).sort().join(','),
    [jian.id, brama.id].sort().join(','), 'Only allies with destroyable hand cards are damage targets')
  resolvePendingDecision(threePlayer, damageTarget.id, {
    kind: 'select_player_target', target: { kind: 'player', playerId: jian.id },
  })
  assertEqual(jian.hp, jian.maxHp - 1, 'The chosen ally suffers the damage')
  assertEqual(brama.hp, brama.maxHp, 'The unchosen ally avoids the damage')
  const destroyDecision = threePlayer.pendingDecision
  assert(destroyDecision?.kind === 'select_cards', 'The damaged ally chooses a card to destroy')
  assertEqual(destroyDecision.candidates.map(choice => choice.cardId).join(','), 'spark',
    'Only the damaged ally\'s hand is offered for destruction')
  resolvePendingDecision(threePlayer, destroyDecision.id, {
    kind: 'select_cards', choices: [destroyDecision.candidates[0]!],
  })
  assert(jian.destroyedCards.includes('spark'), 'The damaged ally loses their card')
  assertEqual(brama.hand.join(','), 'crystal', 'The other ally keeps their hand')
  assertEqual(phaedraxa.bonusAether, 1, 'Tourmaline Shard grants one aether')

  const emptyAlly = createGame(createMultiPlayerScenario(['phaedraxa', 'jian', 'brama'], 'rageborne', 'standard', 10))
  const emptyPhaedraxa = emptyAlly.players[0]!
  const emptyJian = emptyAlly.players[1]!
  const cardHolder = emptyAlly.players[2]!
  mainPhase(emptyAlly, emptyPhaedraxa.id)
  emptyPhaedraxa.hand = ['tourmaline_shard']
  emptyJian.hand = []
  cardHolder.hand = ['crystal']
  assert(playCard(emptyAlly, emptyPhaedraxa.id, 'tourmaline_shard')?.includes('Played Tourmaline Shard'),
    'Tourmaline Shard plays with an empty-handed ally')
  const emptyOptional = emptyAlly.pendingDecision
  assert(emptyOptional?.kind === 'choose_optional', 'Tourmaline Shard offers its effect while any ally has a card')
  resolvePendingDecision(emptyAlly, emptyOptional.id, { kind: 'choose_optional', accepted: true })
  assertEqual(emptyAlly.pendingDecision?.kind, 'select_cards',
    'An empty-handed ally is never selected to suffer damage for Tourmaline Shard')
  assertEqual(cardHolder.hp, cardHolder.maxHp - 1, 'The ally holding a card suffers the damage')
  assertEqual(emptyJian.hp, emptyJian.maxHp, 'The empty-handed ally keeps full life')
  const emptyDestroy = emptyAlly.pendingDecision
  assert(emptyDestroy?.kind === 'select_cards', 'The card-holding ally chooses a card to destroy')
  resolvePendingDecision(emptyAlly, emptyDestroy.id, {
    kind: 'select_cards', choices: [emptyDestroy.candidates[0]!],
  })
  assert(cardHolder.destroyedCards.includes('crystal'), 'The damaged ally destroys their own card')

  const noCards = createGame('phaedraxa', 'brama')
  const twoPlayerPhaedraxa = noCards.players[0]!
  const twoPlayerAlly = noCards.players[1]!
  mainPhase(noCards, twoPlayerPhaedraxa.id)
  twoPlayerPhaedraxa.hand = ['tourmaline_shard']
  twoPlayerAlly.hand = []
  assert(playCard(noCards, twoPlayerPhaedraxa.id, 'tourmaline_shard')?.includes('Played Tourmaline Shard'),
    'Tourmaline Shard plays when the only ally has no hand cards')
  assertEqual(noCards.pendingDecision, null, 'Tourmaline Shard skips its optional effect when no ally has a card')
  assertEqual(twoPlayerAlly.hp, twoPlayerAlly.maxHp, 'The cardless ally does not suffer damage')
  assertEqual(twoPlayerPhaedraxa.bonusAether, 1, 'Tourmaline Shard still grants one aether')
}

function setupKadirPair(mage: 'remnant' | 'stake'): { game: GameState; active: GameState['players'][number] } {
  const game = createGame('kadir', mage)
  const kadir = game.players[0]!
  const active = game.players[1]!
  game.currentTurn = active.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  kadir.charge = kadir.chargeThreshold
  active.charge = active.chargeThreshold
  if (mage === 'remnant') {
    active.discard = []
    active.hand = []
  } else {
    active.knowledge = 0
    active.discard = ['wave9_spark']
    active.hand = ['wave9_spark', 'wave9_spark', 'wave9_spark']
  }
  return { game, active }
}

function runRemnantRebuild(game: GameState): void {
  const active = game.players[1]!
  assert(activateAbility(game, active.id)?.includes('Rebuild Matter activated'), 'Remnant activates Rebuild Matter')
  const choice = game.pendingDecision
  assert(choice?.kind === 'choose_one', 'Remnant offers Rebuild Matter choices')
  resolvePendingDecision(game, choice.id, { kind: 'choose_one', optionId: 'rebuild' })
  let guard = 0
  while (game.pendingDecision && guard++ < 10) {
    const decision = game.pendingDecision
    if (decision.kind === 'select_cards') {
      resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [] })
    } else {
      throw new Error(`Unexpected Remnant decision: ${decision.kind}`)
    }
  }
  assertEqual(game.pendingDecision, null, 'Remnant activation finishes cleanly')
}

function runStakeTinker(game: GameState): void {
  const active = game.players[1]!
  assert(activateAbility(game, active.id)?.includes('Tinker activated'), 'Stake activates Tinker')
  const choice = game.pendingDecision
  assert(choice?.kind === 'choose_one', 'Stake offers Tinker choices')
  resolvePendingDecision(game, choice.id, { kind: 'choose_one', optionId: 'prepare_spells' })
  let guard = 0
  while (game.pendingDecision && guard++ < 10) {
    const decision = game.pendingDecision
    if (decision.kind === 'select_cards') {
      resolvePendingDecision(game, decision.id, {
        kind: 'select_cards', choices: [decision.candidates[0]!],
      })
    } else {
      throw new Error(`Unexpected Stake decision: ${decision.kind}`)
    }
  }
  assertEqual(game.pendingDecision, null, 'Stake activation finishes cleanly')
}

function runKadirGate(game: GameState): void {
  const kadir = game.players[0]!
  assert(activateAbility(game, kadir.id)?.includes('Otherworldly Gate activated'), 'Kadir activates Otherworldly Gate')
  let guard = 0
  while (game.pendingDecision && guard++ < 10) {
    const decision = game.pendingDecision
    if (decision.kind === 'select_cards') {
      resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [] })
    } else {
      throw new Error(`Unexpected Kadir decision: ${decision.kind}`)
    }
  }
  assertEqual(game.pendingDecision, null, 'Kadir activation finishes cleanly')
}

function testKadirKeepsBreachSpecificPrepLimits(): void {
  for (const mage of ['remnant', 'stake'] as const) {
    const breachIndex = mage === 'remnant' ? 3 : 4
    const otherSpecificIndex = mage === 'remnant' ? 4 : 3
    const expectedLimit = mage === 'remnant' ? 2 : Number.POSITIVE_INFINITY
    const applyOther = mage === 'remnant' ? runRemnantRebuild : runStakeTinker
    for (const order of ['other_first', 'kadir_first'] as const) {
      const label = `${mage} ${order}`
      const applyBoth = () => {
        const state = setupKadirPair(mage)
        if (order === 'other_first') {
          applyOther(state.game)
          runKadirGate(state.game)
        } else {
          runKadirGate(state.game)
          applyOther(state.game)
        }
        return state
      }

      const limitState = applyBoth()
      const limitBreach = limitState.active.breaches.find(breach => breach.index === breachIndex)!
      limitBreach.opened = false
      limitBreach.focusedThisTurn = true
      assertEqual(getPrepSpellLimit(limitState.active, breachIndex), expectedLimit,
        `${label}: closed focused Breach ${breachIndex} keeps its breach-specific prep limit`)
      limitBreach.opened = true
      limitBreach.focusedThisTurn = false
      assertEqual(getPrepSpellLimit(limitState.active, breachIndex), expectedLimit,
        `${label}: opened Breach ${breachIndex} keeps its breach-specific prep limit`)
      if (mage === 'remnant') {
        assertEqual(getPrepSpellLimit(limitState.active, otherSpecificIndex), expectedLimit,
          `${label}: Remnant keeps the extra limit on Breach IV too`)
        const closedOther = limitState.active.breaches.find(breach => breach.index === 2)!
        closedOther.opened = false
        closedOther.focusedThisTurn = true
        assertEqual(getPrepSpellLimit(limitState.active, 2), 1,
          `${label}: Kadir's opened-only limit still returns 1 on a closed unspecified Breach`)
      } else {
        const otherBreach = limitState.active.breaches.find(breach => breach.index === otherSpecificIndex)!
        otherBreach.opened = false
        otherBreach.focusedThisTurn = true
        assertEqual(getPrepSpellLimit(limitState.active, otherSpecificIndex), 1,
          `${label}: Stake's unlimited limit does not spill to Breach III`)
      }

      const prepState = applyBoth()
      const prepBreach = prepState.active.breaches.find(breach => breach.index === breachIndex)!
      prepBreach.opened = false
      prepBreach.focusedThisTurn = true
      prepBreach.prepSpells = []
      prepBreach.preppedSpellFaceDown = []
      prepBreach.preppedThisTurn = []
      prepBreach.preppedSpellInstanceIds = undefined
      prepState.active.hand = ['wave9_spark', 'wave9_spark', 'wave9_spark']
      assert(prepSpell(prepState.game, prepState.active.id, 'wave9_spark', breachIndex)?.includes('Prepped Spark'),
        `${label}: first spell preps on closed focused Breach ${breachIndex}`)
      assert(prepSpell(prepState.game, prepState.active.id, 'wave9_spark', breachIndex)?.includes('Prepped Spark'),
        `${label}: second spell preps on closed focused Breach ${breachIndex}`)
      assertEqual(prepBreach.prepSpells.length, 2,
        `${label}: Breach ${breachIndex} holds two spells after the combined limits`)

      const resetState = applyBoth()
      resolveDrawPhase(resetState.game, resetState.active.id)
      assertEqual(getPrepSpellLimit(resetState.active, breachIndex), 1,
        `${label}: Breach ${breachIndex} limit resets to 1 at the draw phase`)
      assertEqual(getPrepSpellLimit(resetState.active, otherSpecificIndex), 1,
        `${label}: Breach ${otherSpecificIndex} limit also resets to 1 at the draw phase`)
    }
  }
}

function main(): void {
  testLashCannotChooseWild()
  testKadirPrepLimitOnlyOpensOpenedBreaches()
  testKadirKeepsBreachSpecificPrepLimits()
  testTourmalineShardUsesSameAllyForDamageAndDestroy()
  console.log('S1 mage audit D1-D3 regression tests passed')
}

main()
