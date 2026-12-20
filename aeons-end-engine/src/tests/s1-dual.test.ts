import type { CardDef, GameState, PlayerState, SpellCard } from '../types'
import { ALL_MARKET_CARDS, getCard } from '../data'
import {
  attachDualBreachPartner, canPrepSpellAt, castSpell, checkPlayerDeath, createGame, getBreachCardInstanceZone,
  getCastableSpells, getDualBreachPrepPairs, getPreppedSpellChoices, getSpellBreachTargets, getSpellDamagePreview,
  getSpellDamagePreviewRange, prepSpell, resolveDrawPhase, resolveEffects, resolvePendingDecision,
} from '../engine'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

const TEST_INFERNO = 's1_dual_test_inferno'
const TEST_BRAND = 's1_dual_test_brand'
const TEST_OUTER = 's1_dual_test_outer'

const tempCards: Record<string, CardDef> = {
  [TEST_INFERNO]: {
    id: TEST_INFERNO, name: 'Monstrous Inferno', type: 'spell', cost: 8, set: 'wave1',
    dualBreach: true,
    effects: [{
      trigger: { kind: 'on_cast' },
      effects: [{ kind: 'deal_damage_divided', amount: 7, target: 'nemesis_or_minion' }],
    }],
  } satisfies SpellCard,
  [TEST_BRAND]: {
    id: TEST_BRAND, name: "Sage's Brand", type: 'spell', cost: 7, set: 'wave1',
    dualBreach: true, drawPhaseExtraDraw: 1,
    effects: [{
      trigger: { kind: 'on_cast' },
      effects: [{ kind: 'deal_damage', amount: 6, target: 'nemesis' }],
    }],
  } satisfies SpellCard,
  [TEST_OUTER]: {
    id: TEST_OUTER, name: 'Nested Trigger', type: 'spell', cost: 1, set: 'wave1',
    effects: [{
      trigger: { kind: 'on_cast' },
      effects: [
        { kind: 'deal_damage', amount: 1, target: 'nemesis' },
        { kind: 'cast_prepped_spell', source: 'any_prepped_spell' },
        { kind: 'deal_damage', amount: 1, target: 'nemesis' },
      ],
    }],
  } satisfies SpellCard,
}

function withTempCards(run: () => void): void {
  Object.assign(ALL_MARKET_CARDS, tempCards)
  try {
    run()
  } finally {
    for (const cardId of Object.keys(tempCards)) delete ALL_MARKET_CARDS[cardId]
  }
}

function mainPhase(game: GameState, player: PlayerState): void {
  game.currentTurn = player.id
  game.currentPhase = 'main'
}

function openAllBreaches(player: PlayerState): void {
  for (const breach of player.breaches) {
    if (breach.present !== false) breach.opened = true
  }
}

function breachOf(player: PlayerState, index: number) {
  const breach = player.breaches.find(candidate => candidate.index === index)
  assert(breach, `Breach ${index} exists`)
  return breach
}

function prepFromHand(game: GameState, player: PlayerState, cardId: string, breachIndex: number): string | null {
  player.hand.push(cardId)
  return prepSpell(game, player.id, cardId, breachIndex, player.hand.length - 1)
}

function testDualBreachPrepValidationAndIdentity(): void {
  const game = createGame('jian', 'brama')
  const player = game.players[0]!
  mainPhase(game, player)
  openAllBreaches(player)
  const inferno = getCard(TEST_INFERNO)
  assert(inferno.dualBreach === true, 'Temporary dual-breach definition is available to the engine')

  player.hand.push(TEST_INFERNO)
  assertEqual(getSpellBreachTargets(game, player.id, TEST_INFERNO).join(','), '1,2,3',
    'Dual-breach primary Breaches are the smaller side of each adjacent pair')
  assert(canPrepSpellAt(player, inferno, breachOf(player, 1)), 'Pair I+II is legal')
  assert(!canPrepSpellAt(player, inferno, breachOf(player, 4)), 'The final Breach has no adjacent +1 partner')
  assertEqual(getDualBreachPrepPairs(player, inferno).map(pair => pair.join('-')).join(','), '1-2,2-3,3-4',
    'All adjacent legal pairs are exposed for effect-driven preparation')

  assert(prepSpell(game, player.id, TEST_INFERNO, 4, player.hand.length - 1)?.includes('adjacent'),
    'A dual-breach spell without an adjacent partner is rejected')

  assert(prepSpell(game, player.id, TEST_INFERNO, 1, player.hand.length - 1)?.includes('Breaches I and II'),
    'The dual-breach spell is prepared to its primary and partner Breaches')
  const breach1 = breachOf(player, 1)
  const breach2 = breachOf(player, 2)
  assertEqual(breach1.prepSpells.join(','), TEST_INFERNO, 'The card lives on the primary (smaller) Breach')
  assertEqual(breach2.prepSpells.length, 0, 'The partner Breach holds only a reservation')
  assertEqual(breach1.prepSpellPartnerBreach?.[0], 2, 'The primary stores its partner Breach index')
  const instanceId = breach1.preppedSpellInstanceIds?.[0]
  assert(instanceId, 'The prepped card has a stable instance ID')
  assertEqual(breach2.dualBreachReservation?.cardId, TEST_INFERNO, 'The partner reservation records the card')
  assertEqual(breach2.dualBreachReservation?.primaryBreachIndex, 1, 'The reservation names the primary Breach')
  assertEqual(breach2.dualBreachReservation?.primarySpellIndex, 0, 'The reservation names the primary slot')
  assertEqual(breach2.dualBreachReservation?.instanceId, instanceId, 'The reservation shares the card instance ID')

  const choices = getPreppedSpellChoices(game)
  assertEqual(choices.length, 1, 'A dual-breach spell appears once as a prepped spell choice')
  assertEqual(choices[0]?.breachIndex, 1, 'The choice uses the primary Breach index')
  assertEqual(choices[0]?.partnerBreachIndex, 2, 'The choice carries its partner Breach index')

  const castable = getCastableSpells(game, player.id)
  assertEqual(castable.length, 1, 'A dual-breach spell is castable once')
  assertEqual(castable[0]?.partnerBreachIndex, 2, 'Castable metadata includes the partner Breach')
  assertEqual(castable[0]?.mustCast, false, 'A spell on two open Breaches is not forced')

  player.hand.push(TEST_INFERNO)
  assertEqual(getSpellBreachTargets(game, player.id, TEST_INFERNO).join(','), '3',
    'Breaches occupied by a dual-breach spell cannot host another dual-breach spell')
  assert(prepSpell(game, player.id, TEST_INFERNO, 1, player.hand.length - 1)?.includes('occupied'),
    'Overlapping dual-breach spells are rejected')
  assertEqual(getSpellBreachTargets(game, player.id, TEST_INFERNO).includes(2), false,
    'The occupied partner Breach cannot be a primary either')
}

function testDualBreachNormalPrepRulesLimitsAndOpenedOnly(): void {
  const game = createGame('jian', 'brama')
  const player = game.players[0]!
  mainPhase(game, player)
  const breach1 = breachOf(player, 1)
  const breach2 = breachOf(player, 2)
  const breach3 = breachOf(player, 3)
  breach1.opened = true
  breach1.focusedThisTurn = false
  breach2.opened = false
  breach2.focusedThisTurn = true
  breach3.opened = false
  breach3.focusedThisTurn = false
  const inferno = getCard(TEST_INFERNO)
  const spark = getCard('spark')

  assert(canPrepSpellAt(player, inferno, breach1),
    'Normal prep rules allow a dual-breach spell when the partner is focused this turn')
  assert(!canPrepSpellAt(player, inferno, breach1, true),
    'openedOnly rejects the pair while the partner is not actually opened')
  assert(canPrepSpellAt(player, spark, breach2), 'A normal spell can use a focused Breach')
  assert(!canPrepSpellAt(player, spark, breach2, true), 'openedOnly rejects a focused but unopened Breach')
  assert(!canPrepSpellAt(player, inferno, breach2),
    'A dual-breach spell cannot use two Breaches that are not both eligible')

  assert(prepFromHand(game, player, TEST_INFERNO, 1)?.includes('Prepped'),
    'The dual-breach spell can be prepared while the partner is focused')
  assert(prepFromHand(game, player, 'spark', 1)?.includes('already has'),
    'The dual-breach primary occupies its Breach prep slot')
  assert(prepFromHand(game, player, 'spark', 2)?.includes('already has'),
    'The partner reservation occupies the partner Breach prep slot')

  player.turnEffects.prepSpellLimit = 2
  player.turnEffects.prepSpellLimitByBreach = { 1: 2, 2: 2 }
  assert(canPrepSpellAt(player, spark, breach2, false),
    'Extra prep capacity can still add ordinary spells to a reserved Breach')
  assert(prepFromHand(game, player, 'spark', 2)?.includes('Prepped Spark'),
    'Limit-two Breach accepts an ordinary spell alongside the reservation')
  assertEqual(breach2.prepSpells.length, 1, 'The partner Breach holds the extra ordinary spell')
  assert(prepFromHand(game, player, 'spark', 2)?.includes('already has'),
    'The reserved slot still counts toward the partner Breach capacity')
  assertEqual(breach2.prepSpells.length, 1, 'Over-capacity preparation leaves the partner Breach unchanged')

  breach2.opened = true
  const openedGame = createGame('jian', 'brama')
  const openedPlayer = openedGame.players[0]!
  const openedBreach1 = breachOf(openedPlayer, 1)
  const openedBreach2 = breachOf(openedPlayer, 2)
  openedBreach1.opened = true
  openedBreach2.opened = true
  assert(canPrepSpellAt(openedPlayer, inferno, openedBreach1, true),
    'openedOnly accepts two adjacent opened Breaches')
}

function testDualBreachDrawPhaseExtraDrawConsideredOnce(): void {
  const game = createGame('jian', 'brama')
  const player = game.players[0]!
  mainPhase(game, player)
  openAllBreaches(player)
  assert(prepFromHand(game, player, TEST_BRAND, 1)?.includes('Prepped'),
    'Sage\'s Brand is prepared across two Breaches')

  player.hand = []
  player.playedThisTurn = []
  player.deck = Array.from({ length: 8 }, () => 'crystal')
  player.discard = []
  resolveDrawPhase(game, player.id)
  assertEqual(player.hand.length, 6,
    'A dual-breach card with drawPhaseExtraDraw adds exactly one card, not one per occupied Breach')

  const baseline = createGame('jian', 'brama')
  const baselinePlayer = baseline.players[0]!
  baselinePlayer.hand = []
  baselinePlayer.playedThisTurn = []
  baselinePlayer.deck = Array.from({ length: 8 }, () => 'crystal')
  baselinePlayer.discard = []
  resolveDrawPhase(baseline, baselinePlayer.id)
  assertEqual(baselinePlayer.hand.length, 5, 'Without a draw-phase bonus the hand fills to five')
}

function testDualBreachCastCombinesBothBreachesPreviewAndOnCastEffects(): void {
  const game = createGame('jian', 'brama')
  const player = game.players[0]!
  mainPhase(game, player)
  openAllBreaches(player)
  const breach3 = breachOf(player, 3)
  const breach4 = breachOf(player, 4)
  breach3.installedUpgrades = ['upgraded_energetics']
  breach4.installedUpgrades = ['upgraded_energetics']
  player.charge = 0

  assert(prepFromHand(game, player, TEST_INFERNO, 3)?.includes('Breaches III and IV'),
    'The dual-breach spell is prepared to III+IV')
  assertEqual(getSpellDamagePreview(game, player.id, player.id, 3, 0), 9,
    'Preview includes both Breach III and IV damage bonuses on the 7-damage pool')
  assertEqual(getSpellDamagePreviewRange(game, player.id, player.id, 3, 0)?.min, 9,
    'Range preview includes both Breach bonuses')

  breach4.opened = false
  breach4.focusedThisTurn = true
  assertEqual(getSpellDamagePreview(game, player.id, player.id, 3, 0), 8,
    'Preview only counts the open Breach effect while the partner is merely focused')
  assertEqual(getCastableSpells(game, player.id)[0]?.mustCast, true,
    'A dual-breach spell occupying an unopened Breach must be cast')
  breach4.opened = true
  breach4.focusedThisTurn = false
  assertEqual(getCastableSpells(game, player.id)[0]?.mustCast, false,
    'With both Breaches open the spell is not forced')

  const before = game.nemesis.hp
  const message = castSpell(game, player.id, 3, 0)
  assert(message?.includes('Cast Monstrous Inferno'), 'The dual-breach spell casts from its primary Breach')
  assertEqual(game.nemesis.hp, before - 9,
    'Divided cast damage gains both Breaches\' +1 bonuses exactly once on the pool')
  let simultaneousGuard = 0
  while (game.pendingDecision && simultaneousGuard < 5) {
    simultaneousGuard += 1
    const decision = game.pendingDecision
    assert(decision.kind === 'choose_one', 'Simultaneous Breach on-cast effects ask for their order')
    resolvePendingDecision(game, decision.id, { kind: 'choose_one', optionId: decision.options[0]!.id })
  }
  assertEqual(game.pendingDecision, null, 'All simultaneous Breach on-cast effects resolve')
  assertEqual(player.charge, 2, 'Both Breaches\' on-cast upgrade effects resolve')
  assert(player.discard.includes(TEST_INFERNO), 'The cast spell is discarded from the primary Breach')
  assertEqual(breach3.prepSpells.length, 0, 'The primary Breach slot is cleared after casting')
  assertEqual(breach4.prepSpells.length, 0, 'The partner Breach has no duplicate card entry')
  assertEqual(breach4.dualBreachReservation, undefined, 'The partner reservation is cleared after casting')
  assertEqual(breach3.prepSpellPartnerBreach?.[0] ?? null, null, 'The primary partner slot is cleared')
  assertEmptyBreachPair(breach3, breach4)
}

function assertEmptyBreachPair(primary: PlayerState['breaches'][number], partner: PlayerState['breaches'][number]): void {
  assert((primary.prepSpellPartnerBreach ?? []).every(value => value === null),
    'No stale partner link remains after cleanup')
  assertEqual(partner.dualBreachReservation, undefined, 'No stale reservation remains on the partner')
}

function testDualBreachNestedCastRestoresOuterContext(): void {
  const game = createGame('jian', 'brama')
  const player = game.players[0]!
  mainPhase(game, player)
  openAllBreaches(player)
  assert(prepFromHand(game, player, TEST_OUTER, 1)?.includes('Prepped'),
    'The outer spell is prepared on Breach I')
  assert(prepFromHand(game, player, TEST_BRAND, 3)?.includes('Prepped'),
    'The inner dual-breach spell is prepared on Breaches III+IV')
  const before = game.nemesis.hp

  castSpell(game, player.id, 1, 0)
  let guard = 0
  while (game.pendingDecision && guard < 5) {
    guard += 1
    const decision = game.pendingDecision
    assert(decision.kind === 'select_prepped_spell', 'The nested cast asks which prepped spell to cast')
    const choice = decision.candidates.find(candidate => candidate.cardId === TEST_BRAND)
    assert(choice, 'The nested dual-breach spell is offered to the nested cast')
    assertEqual(choice.partnerBreachIndex, 4, 'The nested choice retains the partner Breach')
    resolvePendingDecision(game, decision.id, { kind: 'select_prepped_spell', choice })
  }
  assertEqual(game.pendingDecision, null, 'The nested dual-breach cast completes')
  assertEqual(game.nemesis.hp, before - 10,
    'Outer pre/post damage and the inner dual-breach spell (6 + 2) both resolve')
  const breach3 = breachOf(player, 3)
  const breach4 = breachOf(player, 4)
  assert(player.discard.includes(TEST_OUTER), 'The outer spell is discarded')
  assert(player.discard.includes(TEST_BRAND), 'The inner spell is discarded')
  assertEqual(breach3.prepSpells.length, 0, 'Nested cast clears the inner primary slot')
  assertEqual(breach4.dualBreachReservation, undefined, 'Nested cast clears the inner partner reservation')
  assertEqual(breach3.prepSpellPartnerBreach?.length ?? 0, 0, 'Nested cast leaves no partner metadata')
}

function testDualBreachSpellCountsOnlyOnce(): void {
  const game = createGame('jian', 'brama')
  const player = game.players[0]!
  mainPhase(game, player)
  openAllBreaches(player)
  assert(prepFromHand(game, player, TEST_BRAND, 1)?.includes('Prepped'), 'The dual-breach spell is prepped')

  assertEqual(getPreppedSpellChoices(game).filter(choice => choice.playerId === player.id).length, 1,
    'Prepped spell choices count the dual-breach spell once')
  const before = game.nemesis.hp
  resolveEffects(game, player.id, [
    { kind: 'deal_damage', amount: { kind: 'per_prepped_spell', base: 0, amountPerSpell: 1 }, target: 'nemesis' },
    { kind: 'conditional', condition: { kind: 'prepped_spell_count', comparison: 'equals', count: 1 },
      effects: [{ kind: 'deal_damage', amount: 1, target: 'nemesis' }] },
  ])
  assertEqual(game.nemesis.hp, before - 2,
    'per_prepped_spell and prepped_spell_count both treat the dual-breach spell as one spell')
}

function testDualBreachDestroyAndCleanupPaths(): void {
  // Destroying the primary Breach clears the partner reservation.
  const primaryGame = createGame('jian', 'brama')
  const primaryPlayer = primaryGame.players[0]!
  mainPhase(primaryGame, primaryPlayer)
  openAllBreaches(primaryPlayer)
  prepFromHand(primaryGame, primaryPlayer, TEST_INFERNO, 1)
  const primaryBreach1 = breachOf(primaryPlayer, 1)
  const primaryBreach2 = breachOf(primaryPlayer, 2)
  primaryPlayer.hp = 0
  checkPlayerDeath(primaryGame, primaryPlayer.id)
  assert(primaryPlayer.destroyedCards.includes(TEST_INFERNO), 'Destroying the primary Breach destroys the dual-breach spell')
  assertEqual(primaryBreach1.prepSpells.length, 0, 'The destroyed primary Breach loses its card')
  assertEqual(primaryBreach2.dualBreachReservation, undefined, 'Destroying the primary Breach clears the partner reservation')

  // Destroying the partner Breach also destroys the spell living on the primary Breach.
  const partnerGame = createGame('jian', 'brama')
  const partnerPlayer = partnerGame.players[0]!
  mainPhase(partnerGame, partnerPlayer)
  openAllBreaches(partnerPlayer)
  prepFromHand(partnerGame, partnerPlayer, TEST_INFERNO, 1)
  const partnerBreach1 = breachOf(partnerPlayer, 1)
  const partnerBreach2 = breachOf(partnerPlayer, 2)
  partnerBreach1.indestructible = true
  partnerPlayer.hp = 0
  checkPlayerDeath(partnerGame, partnerPlayer.id)
  assert(partnerPlayer.destroyedCards.includes(TEST_INFERNO),
    'Destroying the partner Breach also destroys the dual-breach spell')
  assertEqual(partnerBreach1.prepSpells.length, 0, 'The primary Breach loses the spell when its partner is destroyed')
  assertEqual(partnerBreach1.prepSpellPartnerBreach?.length ?? 0, 0,
    'Destroying the partner Breach clears the primary partner metadata')

  // Discarding the prepped spell through an effect also releases the partner.
  const discardGame = createGame('jian', 'brama')
  const discardPlayer = discardGame.players[0]!
  mainPhase(discardGame, discardPlayer)
  openAllBreaches(discardPlayer)
  prepFromHand(discardGame, discardPlayer, TEST_INFERNO, 1)
  const discardBreach2 = breachOf(discardPlayer, 2)
  resolveEffects(discardGame, discardPlayer.id, [
    { kind: 'discard_prepped_spells', amount: 1, target: 'self' },
  ])
  assert(discardPlayer.discard.includes(TEST_INFERNO), 'Discarding the prepped spell moves it to the discard pile')
  assertEqual(discardBreach2.dualBreachReservation, undefined, 'Discarding the prepped spell clears the partner reservation')
}

function testDualBreachDirectReservationHelperForMalastarPrep(): void {
  const game = createGame('jian', 'brama')
  const player = game.players[0]!
  openAllBreaches(player)
  const breach1 = breachOf(player, 1)
  const breach2 = breachOf(player, 2)
  // A Mage ability that prepares a gained spell directly can store it on the
  // primary Breach and then attach the partner reservation with this helper.
  breach1.prepSpells.push(TEST_BRAND)
  breach1.preppedThisTurn ??= []
  breach1.preppedThisTurn.push(false)
  breach1.preppedSpellFaceDown ??= []
  breach1.preppedSpellFaceDown.push(false)
  const zone = getBreachCardInstanceZone(game, player.id, 1)
  const instanceId = zone.instanceIds[0]
  assert(instanceId, 'Directly prepared card receives an instance ID')
  assert(attachDualBreachPartner(player, breach1, 0, 2, instanceId),
    'The helper reserves the adjacent partner Breach')
  assertEqual(breach2.dualBreachReservation?.instanceId, instanceId,
    'The helper records the same stable card instance ID')
  assertEqual(getPreppedSpellChoices(game)[0]?.partnerBreachIndex, 2,
    'Cards prepared through the helper behave as dual-breach spells')
}

withTempCards(() => {
  testDualBreachPrepValidationAndIdentity()
  testDualBreachNormalPrepRulesLimitsAndOpenedOnly()
  testDualBreachDrawPhaseExtraDrawConsideredOnce()
  testDualBreachCastCombinesBothBreachesPreviewAndOnCastEffects()
  testDualBreachNestedCastRestoresOuterContext()
  testDualBreachSpellCountsOnlyOnce()
  testDualBreachDestroyAndCleanupPaths()
  testDualBreachDirectReservationHelperForMalastarPrep()
})

console.log('S1 dual-breach tests passed')
