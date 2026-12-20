import { createMultiPlayerScenario, getCard, getNemesisDefinition } from '../data'
import { createGame, resolveEffects, resolvePendingDecision } from '../engine'
import { createCardInstance } from '../engine/card-instances'
import { hordeCroneRules } from '../nemesis/horde-crone'
import { buildHordeCroneTroggDeck } from '../data/wave1/nemeses/horde-crone'
import type { DamageTargetRef, GameState, NemesisCardDef, NemesisCardInPlay } from '../types'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function makeGame(difficulty: 'standard' | 'increased' | 'extinction' | 'beginner' = 'standard'): GameState {
  return createGame(createMultiPlayerScenario(['jian'], 'horde_crone', difficulty))
}

function setTroggDeck(game: GameState, deck: string[], discard: string[] = []): void {
  game.nemesis.strikeDeck = [...deck]
  game.nemesis.strikeDiscard = [...discard]
  game.nemesis.strikeDeckInstanceIds = undefined
  game.nemesis.strikeDiscardInstanceIds = undefined
}

function clearMinions(game: GameState): void {
  game.nemesis.playArea = []
  game.nemesis.setAsideCards = []
}

function addMinion(game: GameState, cardId: string, tag?: string): NemesisCardInPlay {
  const definition = getCard(cardId) as NemesisCardDef
  const placedAt = (game.nemesis.cardInstanceCounter ?? 0) + 1
  game.nemesis.cardInstanceCounter = placedAt
  const instanceId = `${cardId}:test:${placedAt}`
  createCardInstance(game, cardId, true, instanceId)
  const minion: NemesisCardInPlay = {
    cardId,
    cardType: 'minion',
    placedAt,
    instanceId,
    lifeTokens: definition.life ?? 0,
    ...((tag ?? definition.minionTag) ? { minionTag: tag ?? definition.minionTag } : {}),
  }
  game.nemesis.playArea.push(minion)
  return minion
}

function activateMinion(game: GameState, minion: NemesisCardInPlay): void {
  game.nemesisResolution = {
    step: 'main',
    mainQueue: [],
    mainIndex: 0,
    activeCardInstanceId: minion.instanceId,
    activeCardId: minion.cardId,
    activeTrigger: 'immediately',
  }
}

function settleMotions(game: GameState): void {
  while (game.pendingDecision?.kind === 'await_card_motions') {
    resolvePendingDecision(game, game.pendingDecision.id, { kind: 'await_card_motions', accepted: true })
  }
}

function resolveCardTrigger(game: GameState, cardId: string, trigger: 'immediately' | 'persistent' | 'power_resolved'): string[] {
  const definition = getCard(cardId) as NemesisCardDef
  const effects = definition.nemesisEffects
    ?.filter(block => block.trigger === trigger)
    .flatMap(block => block.effects) ?? []
  const messages = resolveEffects(game, undefined, effects, cardId, 0, undefined, false)
  settleMotions(game)
  return messages
}

function unleash(game: GameState): string[] {
  const messages = resolveEffects(game, undefined, [{ kind: 'unleash' }], undefined, 0, undefined, false)
  settleMotions(game)
  return messages
}

function answerChooseOne(game: GameState, optionId: string): string[] {
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', `Expected choose_one decision, got ${decision?.kind}`)
  const messages = resolvePendingDecision(game, decision.id, { kind: 'choose_one', optionId })
  settleMotions(game)
  return messages
}

function testUnderworldTotemOwnEffects(): void {
  const game = makeGame()
  const player = game.players[0]!
  player.hp = 30
  player.maxHp = 30
  clearMinions(game)
  setTroggDeck(game, ['orp', 'yud'])
  resolveCardTrigger(game, 'underworld_totem', 'immediately')
  assertEqual(game.nemesis.playArea.length, 2, 'Underworld Totem unleashes twice immediately')
  setTroggDeck(game, ['zom', 'zom'])
  resolveCardTrigger(game, 'underworld_totem', 'persistent')
  assertEqual(game.nemesis.playArea.length, 4, 'Underworld Totem unleashes twice persistently')
  assertEqual(player.hp, 29, 'The second drawn Zom resolved its 2-Zom effect')
}

function testDefinitionAndSetup(): void {
  const definition = getNemesisDefinition('horde_crone')
  assert(definition, 'Horde-Crone is registered')
  assertEqual(definition.hp, 60, 'Horde-Crone has 60 life')
  assertEqual(definition.difficultyLevel, 6, 'Horde-Crone has difficulty 6')
  assertEqual(definition.specificDeckName, 'Trogg deck', 'Specific deck is named Trogg deck')
  for (const tier of [1, 2, 3] as const) {
    assertEqual(definition.uniqueCardIdsByTier[tier].length, 3, `Tier ${tier} has three unique cards`)
  }
  for (const id of [
    'crushing_masses', 'night_raid', 'overwhelm', 'horde_hybrid', 'rabid_hysteria',
    'servitude_to_evil', 'besiege', 'underworld_totem', 'wreak_havoc', 'orp', 'yud', 'zom',
  ]) {
    assert(getCard(id), `${id} is registered in the card catalog`)
  }

  const built = buildHordeCroneTroggDeck(() => 0.42)
  assertEqual(built.length, 12, 'Trogg deck contains twelve cards')
  for (const type of ['orp', 'yud', 'zom']) {
    assertEqual(built.filter(id => id === type).length, 4, `Trogg deck contains four ${type} cards`)
  }

  const game = makeGame()
  assertEqual(game.nemesis.playArea.length, 1, 'Setup places one trogg into play')
  const startingTrogg = game.nemesis.playArea[0]!
  assert(['orp', 'yud', 'zom'].includes(startingTrogg.cardId), 'Starting trogg is drawn from the trogg deck')
  assertEqual(startingTrogg.lifeTokens, 2, 'Starting trogg has two life on standard difficulty')
  assertEqual(startingTrogg.minionTag, startingTrogg.cardId, 'Starting trogg keeps its type tag')
  assertEqual(game.nemesis.strikeDeck.length, 11, 'Setup removes the drawn trogg from the trogg deck')
  assertEqual(game.nemesis.strikeDiscard.length, 0, 'Trogg discard starts empty')
  const allTroggs = [startingTrogg.cardId, ...game.nemesis.strikeDeck]
  for (const type of ['orp', 'yud', 'zom']) {
    assertEqual(allTroggs.filter(id => id === type).length, 4, `Setup preserves four ${type} cards overall`)
  }
}

function testIncreasedDifficultyGivesTroggsThreeLife(): void {
  const game = makeGame('increased')
  const starting = game.nemesis.playArea[0]!
  assertEqual(starting.lifeTokens, 3, 'Increased difficulty starts the initial trogg with three life')
  clearMinions(game)
  setTroggDeck(game, ['orp'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 1, 'Unleash places a trogg')
  assertEqual(game.nemesis.playArea[0]!.lifeTokens, 3, 'A trogg played by Unleash also has three life')
}

function testUnleashShufflesDiscardIntoDeckAndDraws(): void {
  const game = makeGame()
  clearMinions(game)
  setTroggDeck(game, ['yud'], ['orp', 'zom'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 1, 'Unleash draws and places one trogg')
  assertEqual(game.nemesis.strikeDiscard.length, 0, 'The trogg discard pile is shuffled into the trogg deck first')
  assertEqual(game.nemesis.strikeDeck.length, 2, 'Drawing leaves two cards in the trogg deck')
  assert(['orp', 'yud', 'zom'].includes(game.nemesis.playArea[0]!.cardId), 'Drawn card is a trogg')

  clearMinions(game)
  setTroggDeck(game, [], [])
  const messages = unleash(game)
  assertEqual(game.nemesis.playArea.length, 0, 'Unleash with no troggs available does not place a card')
  assert(messages.length > 0, 'Empty trogg deck reports a log message')

  clearMinions(game)
  setTroggDeck(game, ['yud'], ['orp', 'zom'])
  resolveEffects(game, undefined, [{ kind: 'shuffle_specific_discard_into_deck' }], undefined, 0, undefined, false)
  assertEqual(game.nemesis.strikeDiscard.length, 0, 'The shuffle effect empties the trogg discard pile')
  assertEqual(game.nemesis.strikeDeck.length, 3, 'The shuffle effect moves all discarded troggs into the deck')
  assertEqual([...game.nemesis.strikeDeck].sort().join(','), 'orp,yud,zom', 'Shuffle preserves every trogg card')
}

function testOrpEnterEffectsAndDiscard(): void {
  const game = makeGame()
  clearMinions(game)
  setTroggDeck(game, ['orp'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 1, 'First Orp enters play')
  assertEqual(game.gravehold.hp, 30, 'First Orp has no effect')

  setTroggDeck(game, ['orp'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 2, 'Second Orp enters play')
  assertEqual(game.gravehold.hp, 28, 'Two Orps deal 2 damage to Gravehold')

  setTroggDeck(game, ['orp'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 3, 'Third Orp enters play')
  assertEqual(game.gravehold.hp, 25, 'Three Orps deal 3 damage to Gravehold')

  setTroggDeck(game, ['orp'])
  unleash(game)
  assertEqual(game.gravehold.hp, 20, 'Four Orps deal 5 damage to Gravehold')
  const orpsInPlay = game.nemesis.playArea.filter(card => card.cardId === 'orp')
  assertEqual(orpsInPlay.length, 0, 'Four Orps discard all Orps')
  assertEqual(game.nemesis.strikeDiscard.filter(id => id === 'orp').length, 4, 'Discarded Orps go to the trogg discard pile')
  assertEqual(game.nemesis.discard.length, 0, 'Discarded Orps are not placed in the Nemesis discard pile')
}

function testYudEnterEffectsAndDiscard(): void {
  const game = makeGame()
  const player = game.players[0]!
  player.hp = 30
  player.maxHp = 30
  clearMinions(game)
  addMinion(game, 'yud')
  setTroggDeck(game, ['yud'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 2, 'Second Yud enters play')
  assertEqual(player.hp, 28, 'Two Yuds make a player suffer 2 damage')

  setTroggDeck(game, ['yud'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 3, 'Third Yud enters play')
  assertEqual(player.hp, 25, 'Three Yuds make a player suffer 3 damage')

  setTroggDeck(game, ['yud'])
  unleash(game)
  assertEqual(player.hp, 21, 'Four Yuds make the lowest-life player suffer 4 damage')
  assertEqual(game.nemesis.playArea.filter(card => card.cardId === 'yud').length, 0, 'Four Yuds discard all Yuds')
  assertEqual(game.nemesis.strikeDiscard.filter(id => id === 'yud').length, 4, 'Discarded Yuds go to the trogg discard pile')
}

function testZomEnterEffectsAndDiscard(): void {
  const game = makeGame()
  const player = game.players[0]!
  player.hp = 30
  player.maxHp = 30
  clearMinions(game)
  addMinion(game, 'zom')
  setTroggDeck(game, ['zom'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 2, 'Second Zom enters play')
  assertEqual(player.hp, 29, 'Two Zoms make the lowest-life player suffer 1 damage')

  player.hand = ['crystal', 'crystal', 'crystal']
  player.handInstanceIds = undefined
  setTroggDeck(game, ['zom'])
  unleash(game)
  assertEqual(game.nemesis.playArea.length, 3, 'Third Zom enters play')
  assertEqual(player.hand.length, 0, 'Three Zoms make a player discard three cards')
  assertEqual(player.discard.filter(id => id === 'crystal').length, 3, 'Discarded cards move to the player discard pile')

  addMinion(game, 'orp')
  setTroggDeck(game, ['zom'])
  unleash(game)
  assertEqual(game.gravehold.hp, 25, 'Four Zoms deal 1 damage to Gravehold for each of the five troggs in play')
  assertEqual(game.nemesis.playArea.filter(card => card.cardId === 'zom').length, 0, 'Four Zoms discard all Zoms')
  assertEqual(game.nemesis.playArea.filter(card => card.cardId === 'orp').length, 1, 'The Orp remains in play')
  assertEqual(game.nemesis.strikeDiscard.filter(id => id === 'zom').length, 4, 'Discarded Zoms go to the trogg discard pile')
}

function testCrushingMasses(): void {
  const game = makeGame()
  clearMinions(game)
  setTroggDeck(game, ['orp', 'yud'])
  resolveCardTrigger(game, 'crushing_masses', 'power_resolved')
  assertEqual(game.nemesis.playArea.length, 2, 'Crushing Masses unleashes twice when no troggs are in play')
  assertEqual(game.gravehold.hp, 30, 'No Gravehold damage with no troggs at resolution')

  clearMinions(game)
  addMinion(game, 'orp')
  addMinion(game, 'orp')
  resolveCardTrigger(game, 'crushing_masses', 'power_resolved')
  assertEqual(game.gravehold.hp, 26, 'Crushing Masses deals 2 damage per trogg when any are in play')
}

function testNightRaid(): void {
  const game = makeGame()
  clearMinions(game)
  setTroggDeck(game, ['yud', 'zom'])
  resolveCardTrigger(game, 'night_raid', 'immediately')
  assertEqual(game.nemesis.playArea.length, 2, 'Night Raid unleashes twice')
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'Night Raid asks which trogg to discard when several are in play')
  assertEqual(decision.options.length, 2, 'Every trogg in play is offered')
  const before = game.nemesis.playArea.length
  answerChooseOne(game, decision.options[0]!.id)
  assertEqual(game.nemesis.playArea.length, before - 1, 'The chosen trogg leaves play')
  assertEqual(game.nemesis.strikeDiscard.length, 1, 'The discarded trogg goes to the trogg discard pile')
}

function testOverwhelm(): void {
  const game = makeGame()
  const player = game.players[0]!
  clearMinions(game)
  addMinion(game, 'orp')
  addMinion(game, 'orp')
  setTroggDeck(game, ['zom'])
  player.hand = ['crystal', 'crystal', 'crystal', 'crystal', 'spark']
  player.handInstanceIds = undefined
  resolveCardTrigger(game, 'overwhelm', 'immediately')
  assertEqual(game.nemesis.playArea.length, 3, 'Overwhelm unleashes once')
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_collective_cards', 'Overwhelm asks the players to discard gems collectively')
  assertEqual(decision.candidates.length, 4, 'Only gems are eligible for Overwhelm')
  assert(decision.candidates.every(item => getCard(item.choice.cardId).type === 'gem'), 'No non-gem cards are offered')
  assertEqual(decision.min, 3, 'Overwhelm requires discarding one gem per trogg in play')
  const selected = decision.candidates.slice(0, 3)
  resolvePendingDecision(game, decision.id, { kind: 'select_collective_cards', choices: selected })
  assertEqual(player.discard.filter(id => id === 'crystal').length, 3, 'Exactly three gems are discarded')
  assertEqual(player.hand.filter(id => id === 'spark').length, 1, 'The non-gem card remains in hand')
  assertEqual(player.hand.filter(id => id === 'crystal').length, 1, 'One extra gem remains in hand')
}

function testHordeHybridBecomesMostCommonType(): void {
  const game = makeGame()
  clearMinions(game)
  const hybrid = addMinion(game, 'horde_hybrid')
  addMinion(game, 'orp')
  activateMinion(game, hybrid)
  setTroggDeck(game, ['orp'])
  resolveCardTrigger(game, 'horde_hybrid', 'immediately')
  assertEqual(game.gravehold.hp, 25, 'The drawn Orp resolves 2-Orp damage, then Horde Hybrid adds a third Orp for 3 damage')
  assertEqual(hybrid.minionTag, 'orp', 'Horde Hybrid becomes an Orp')
  assertEqual(game.nemesis.playArea.filter(card => card.cardId === 'orp').length, 2, 'Both drawn Orps remain in play')
}

function testHordeHybridWithNoTroggsChoosesAnyType(): void {
  const game = makeGame()
  clearMinions(game)
  const hybrid = addMinion(game, 'horde_hybrid')
  activateMinion(game, hybrid)
  setTroggDeck(game, [])
  resolveCardTrigger(game, 'horde_hybrid', 'immediately')
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'With no troggs in play every type is tied')
  assertEqual(decision.options.map(option => option.id).sort().join(','), 'orp,yud,zom',
    'All three trogg types are offered when none are in play')
  answerChooseOne(game, 'zom')
  assertEqual(hybrid.minionTag, 'zom', 'Horde Hybrid takes the chosen type')
  assertEqual(game.gravehold.hp, 30, 'A single chosen Zom has no entering effect')
}

function testHordeHybridChoosesTypeOnTie(): void {
  const game = makeGame()
  const player = game.players[0]!
  player.hp = 30
  player.maxHp = 30
  clearMinions(game)
  const hybrid = addMinion(game, 'horde_hybrid')
  addMinion(game, 'orp')
  addMinion(game, 'yud')
  activateMinion(game, hybrid)
  setTroggDeck(game, [])
  resolveCardTrigger(game, 'horde_hybrid', 'immediately')
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'A tie lets the players choose the trogg type')
  assert(decision.options.map(option => option.id).sort().join(',') === 'orp,yud',
    'Only types tied for the most troggs are offered')
  answerChooseOne(game, 'yud')
  assertEqual(hybrid.minionTag, 'yud', 'Horde Hybrid takes the chosen type')
  assertEqual(player.hp, 28, 'Becoming the second Yud resolves the 2-Yud effect')
}

function testMinionDiscardRouting(): void {
  const game = makeGame()
  clearMinions(game)
  const hybrid = addMinion(game, 'horde_hybrid', 'orp')
  const orp = addMinion(game, 'orp')
  addMinion(game, 'bane_sire')
  assert(hybrid && orp, 'Test minions exist')
  resolveEffects(game, undefined, [{ kind: 'discard_minion', amount: 'all', minionTags: ['trogg'] }],
    undefined, 0, undefined, false)
  assertEqual(game.nemesis.playArea.some(card => card.cardId === 'horde_hybrid'), false,
    'Horde Hybrid is discarded when it is a trogg')
  assert(game.nemesis.discard.includes('horde_hybrid'), 'Horde Hybrid goes to the Nemesis discard pile')
  assert(game.nemesis.strikeDiscard.includes('orp'), 'Orp goes to the trogg discard pile')
  assertEqual(game.nemesis.playArea.some(card => card.cardId === 'bane_sire'), true,
    'Non-trogg minions are not matched by the trogg tag')
}

function testRabidHysteria(): void {
  const game = makeGame()
  const player = game.players[0]!
  player.hp = 30
  player.maxHp = 30
  clearMinions(game)
  setTroggDeck(game, ['orp', 'yud'])
  resolveCardTrigger(game, 'rabid_hysteria', 'immediately')
  assertEqual(game.nemesis.playArea.length, 2, 'Rabid Hysteria unleashes twice immediately')
  addMinion(game, 'orp')
  resolveCardTrigger(game, 'rabid_hysteria', 'power_resolved')
  assertEqual(player.hp, 27, 'Rabid Hysteria deals 1 damage per trogg in play to any player')
}

function testServitudeToEvil(): void {
  const game = makeGame()
  clearMinions(game)
  const definition = getCard('servitude_to_evil') as NemesisCardDef
  assertEqual(definition.toDiscard?.costs[0]?.kind, 'spend_aether', 'Servitude to Evil can be discarded for Aether')
  assertEqual(definition.toDiscard?.costs[0]?.kind === 'spend_aether' ? definition.toDiscard.costs[0].amount : -1,
    7, 'Servitude to Evil costs 7 Aether to discard')
  addMinion(game, 'orp')
  addMinion(game, 'yud')
  setTroggDeck(game, ['zom', 'orp'])
  resolveCardTrigger(game, 'servitude_to_evil', 'power_resolved')
  assertEqual(game.nemesis.playArea.length, 4, 'Servitude to Evil unleashes four times before discarding')
  assertEqual(game.gravehold.hp, 28, 'The second Orp triggered its 2-Orp effect during Unleash')
  let decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'Discarding two of four troggs asks for the first discard')
  answerChooseOne(game, decision.options[0]!.id)
  decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'Discarding two of four troggs asks for the second discard')
  answerChooseOne(game, decision.options[0]!.id)
  assertEqual(game.nemesis.playArea.length, 2, 'Two troggs remain in play')
  assertEqual(game.nemesis.strikeDiscard.length, 2, 'The two discarded troggs are in the trogg discard pile')
}

function testBesiege(): void {
  const game = makeGame()
  clearMinions(game)
  setTroggDeck(game, ['orp', 'yud', 'zom', 'orp', 'yud'])
  resolveCardTrigger(game, 'besiege', 'immediately')
  assertEqual(game.nemesis.playArea.length, 4, 'Besiege unleashes until four troggs are in play')
  assertEqual(game.nemesis.strikeDeck.length, 1, 'Besiege stops once four troggs are in play')
  assertEqual(game.gravehold.hp, 28, 'The second Orp resolved its 2-Orp effect while Besiege kept unleashing')
}

function testWreakHavocReplaysOnlyPlacedTroggs(): void {
  const game = makeGame()
  const player = game.players[0]!
  player.hp = 30
  player.maxHp = 30
  clearMinions(game)
  addMinion(game, 'yud')
  setTroggDeck(game, ['yud', 'yud'])
  resolveCardTrigger(game, 'wreak_havoc', 'immediately')
  assertEqual(game.nemesis.playArea.length, 3, 'Wreak Havoc unleashes twice')
  assertEqual(player.hp, 19, 'Each of the two newly placed Yuds resolves its effect one additional time')
}

function testUnderworldTotemConstraintHook(): void {
  const game = makeGame()
  clearMinions(game)
  const orp = addMinion(game, 'orp')
  const yud = addMinion(game, 'yud')
  const hybrid = addMinion(game, 'horde_hybrid', 'zom')
  const nemesisTarget: DamageTargetRef = { kind: 'nemesis', id: 'nemesis', label: 'Nemesis' }
  const orpTarget: DamageTargetRef = {
    kind: 'minion', id: `minion:${orp.placedAt}`, placedAt: orp.placedAt, cardId: 'orp', label: 'Orp',
  }
  const yudTarget: DamageTargetRef = {
    kind: 'minion', id: `minion:${yud.placedAt}`, placedAt: yud.placedAt, cardId: 'yud', label: 'Yud',
  }
  const hybridTarget: DamageTargetRef = {
    kind: 'minion', id: `minion:${hybrid.placedAt}`, placedAt: hybrid.placedAt, cardId: 'horde_hybrid', label: 'Horde Hybrid',
  }
  const graveholdTarget: DamageTargetRef = { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }

  let result = hordeCroneRules.damageTargetConstraint!(game, {
    scope: 'nemesis_or_minion',
    targets: [nemesisTarget, orpTarget, yudTarget, hybridTarget],
  })
  assertEqual(result.targets.length, 4, 'Without Underworld Totem all targets stay legal')

  const totem = addMinion(game, 'underworld_totem')
  assert(totem, 'Underworld Totem entered play')
  result = hordeCroneRules.damageTargetConstraint!(game, {
    scope: 'nemesis_or_minion',
    targets: [nemesisTarget, orpTarget, yudTarget, hybridTarget],
  })
  assertEqual(result.targets.map(target => target.id).sort().join(','),
    [orpTarget.id, yudTarget.id, hybridTarget.id].sort().join(','),
    'Underworld Totem restricts damage targets to troggs in play')

  result = hordeCroneRules.damageTargetConstraint!(game, {
    scope: 'nemesis',
    targets: [nemesisTarget],
  })
  assertEqual(result.targets.length, 3, 'A Nemesis-only damage effect is redirected to every trogg')
  assert(result.targets.every(target => target.kind === 'minion'), 'Redirected targets are trogg minions')

  result = hordeCroneRules.damageTargetConstraint!(game, {
    scope: 'gravehold',
    targets: [graveholdTarget],
  })
  assertEqual(result.targets.length, 1, 'Non-enemy damage scopes are unchanged by Underworld Totem')
  assertEqual(result.targets[0]!.kind, 'gravehold', 'Gravehold remains the target')

  clearMinions(game)
  addMinion(game, 'underworld_totem')
  result = hordeCroneRules.damageTargetConstraint!(game, {
    scope: 'nemesis_or_minion',
    targets: [nemesisTarget, orpTarget],
  })
  assertEqual(result.targets.length, 2, 'With no troggs in play Underworld Totem leaves the targets unchanged')
}

testDefinitionAndSetup()
testIncreasedDifficultyGivesTroggsThreeLife()
testUnleashShufflesDiscardIntoDeckAndDraws()
testOrpEnterEffectsAndDiscard()
testYudEnterEffectsAndDiscard()
testZomEnterEffectsAndDiscard()
testCrushingMasses()
testNightRaid()
testOverwhelm()
testHordeHybridBecomesMostCommonType()
testHordeHybridChoosesTypeOnTie()
testMinionDiscardRouting()
testRabidHysteria()
testServitudeToEvil()
testBesiege()
testWreakHavocReplaysOnlyPlacedTroggs()
testUnderworldTotemConstraintHook()
testUnderworldTotemOwnEffects()
testHordeHybridWithNoTroggsChoosesAnyType()

console.log('S1 Horde-Crone tests passed')
