import {
  createGame, discardNemesisPower, resolveEffects, resolvePendingDecision,
} from '../engine'
import { getCard, createTwoPlayerScenario } from '../data'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function removeFromCorruptionDeck(game: ReturnType<typeof createGame>, cardId: string): number {
  const deck = game.nemesis.corruptionDeck!
  const index = deck.indexOf(cardId)
  if (index >= 0) deck.splice(index, 1)
  game.nemesis.corruptionDeckInstanceIds = undefined
  return deck.length
}

function testCoreStandardDestroyedCorruptionReturnsToCorruptionDeck(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask_core'))
  const [first] = game.players
  assert(first, 'A Mage is available')
  const destroyedId = 'blind_abandon'
  const deckCount = removeFromCorruptionDeck(game, destroyedId)
  first.hand = [destroyedId]
  resolveEffects(game, first.id, [
    { kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1 },
  ], undefined, 0, first.id)
  let decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Destroying a Corruption asks for a card selection')
  resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  assertEqual(game.pendingDecision, null, 'Standard difficulty does not ask for a discard pile owner')
  assertEqual(game.nemesis.corruptionDeck!.length, deckCount + 1,
    'A destroyed Core Corruption returns to the Corruption deck on standard difficulty')
  assertEqual(game.nemesis.corruptionDeck![game.nemesis.corruptionDeck!.length - 1], destroyedId,
    'The destroyed Corruption is placed on the bottom of the Corruption deck')
  assert(!first.discard.includes(destroyedId), 'Standard difficulty does not place the Corruption in discard')

  const resolvedId = 'endless_hunger'
  const resolvedDeckCount = removeFromCorruptionDeck(game, resolvedId)
  first.hand = [resolvedId]
  resolveEffects(game, first.id, [{ kind: 'resolve_corruptions', timing: 'turn_start' }], undefined, 0, first.id)
  decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Resolving a Corruption asks the player to select it')
  resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  assertEqual(game.pendingDecision, null, 'Standard resolution returns without a destination choice')
  assertEqual(game.nemesis.corruptionDeck!.length, resolvedDeckCount + 1,
    'A resolved Core Corruption returns to the Corruption deck on standard difficulty')
  assert(!first.discard.includes(resolvedId), 'A resolved Corruption is not placed in discard on standard difficulty')
}

function testCoreIncreasedDestroyedCorruptionGoesToAnyPlayersDiscard(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask_core', 'increased'))
  const [first, second] = game.players
  assert(first && second, 'Two Mages are available')
  for (const player of game.players) {
    assert(!player.deck.some(cardId => getCard(cardId).type === 'corruption'),
      'Core increased difficulty only changes destroyed Corruptions, not starting decks')
  }
  const destroyedId = 'blind_abandon'
  const deckCount = removeFromCorruptionDeck(game, destroyedId)
  first.hand = [destroyedId]
  resolveEffects(game, first.id, [
    { kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1 },
  ], undefined, 0, first.id)
  let decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Destroying a Corruption asks for a card selection')
  resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  decision = game.pendingDecision
  assert(decision?.kind === 'select_player_target', 'Destroying a Corruption asks which discard pile receives it')
  assertEqual(decision.promptKey, 'engine.prompt.choosePlayerForDestroyedCorruption',
    'The destination prompt has a localizable promptKey')
  assert(decision.targets.some(target => target.playerId === first.id) &&
    decision.targets.some(target => target.playerId === second.id),
  'Any player can receive the destroyed Corruption')
  resolvePendingDecision(game, decision.id, {
    kind: 'select_player_target', target: decision.targets.find(target => target.playerId === second.id)!,
  })
  assertEqual(second.discard[0], destroyedId, 'The chosen player discard pile receives the Corruption')
  assert(!first.discard.includes(destroyedId), 'The other player discard pile does not receive it')
  assertEqual(game.nemesis.corruptionDeck!.length, deckCount,
    'The destroyed Corruption does not return to the Corruption deck')
  assert(!first.destroyedCards.includes(destroyedId),
    'The Corruption is not recorded in the destroyed-card area')
  assertEqual(game.pendingCorruptionDiscards?.length, 0, 'The pending Corruption discard queue is drained')
  assertEqual(game.pendingDecision, null, 'The destruction sequence completes')

  const secondId = 'contagion'
  removeFromCorruptionDeck(game, secondId)
  second.hand = [secondId]
  resolveEffects(game, second.id, [
    { kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1 },
  ], undefined, 0, second.id)
  decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Destroying the second Corruption asks for a card selection')
  resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  decision = game.pendingDecision
  assert(decision?.kind === 'select_player_target', 'The second destruction asks for a destination player')
  resolvePendingDecision(game, decision.id, {
    kind: 'select_player_target', target: decision.targets.find(target => target.playerId === first.id)!,
  })
  assertEqual(first.discard[0], secondId, 'The destroying player may also choose their own discard pile')
  assertEqual(game.pendingDecision, null, 'The second destination choice completes')
}

function testCoreIncreasedSelfResolvedCorruptionGoesToAnyPlayersDiscard(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask_core', 'increased'))
  const [first, second] = game.players
  assert(first && second, 'Two Mages are available')
  const resolvedId = 'lust_for_power'
  const deckCount = removeFromCorruptionDeck(game, resolvedId)
  first.hand = [resolvedId]
  const hpBefore = first.hp
  const chargeBefore = first.charge
  resolveEffects(game, first.id, [{ kind: 'resolve_corruptions', timing: 'turn_start' }], undefined, 0, first.id)
  let decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Resolving a Corruption asks the player to select it')
  resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  assertEqual(first.hp, hpBefore - 1, 'Lust for Power deals its damage before being destroyed')
  assertEqual(first.charge, chargeBefore + 1, 'Lust for Power grants its charge before being destroyed')
  decision = game.pendingDecision
  assert(decision?.kind === 'select_player_target',
    'A self-resolved Corruption asks which discard pile receives it under Core increased difficulty')
  assertEqual(decision.promptKey, 'engine.prompt.choosePlayerForDestroyedCorruption',
    'The self-resolution destination uses the localized prompt key')
  resolvePendingDecision(game, decision.id, {
    kind: 'select_player_target', target: decision.targets.find(target => target.playerId === second.id)!,
  })
  assertEqual(second.discard[0], resolvedId, 'The chosen player discard pile receives the resolved Corruption')
  assert(!first.discard.includes(resolvedId), 'The resolving player discard pile does not receive it')
  assertEqual(game.nemesis.corruptionDeck!.length, deckCount,
    'A resolved Corruption does not return to the Corruption deck under Core increased difficulty')
  assert(!first.destroyedCards.includes(resolvedId),
    'A resolved Corruption routed to discard is not recorded as permanently destroyed')
  assertEqual(game.pendingDecision, null, 'The self-resolution destination choice completes')
}

function testCoreTwistingMadnessToDiscardCost(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask_core'))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.nemesis.playArea = [{
    cardId: 'twisting_madness', cardType: 'power', placedAt: 9100,
    instanceId: 'twisting-madness:core-test', powerTokens: 2,
  }]

  player.hand = ['crystal', 'crystal', 'crystal']
  player.deck = ['jade']
  player.discard = []
  const rejected = discardNemesisPower(game, player.id, 'twisting-madness:core-test')
  assert(rejected.some(message => message.includes('cannot be discarded')),
    'Twisting Madness cannot be discarded with fewer than four hand cards')
  assertEqual(player.hand.length, 3, 'A failed To Discard cost leaves the hand unchanged')
  assertEqual(game.nemesis.playArea.length, 1, 'A failed To Discard cost keeps Twisting Madness in play')

  player.hand = ['crystal', 'crystal', 'crystal', 'crystal']
  const messages = discardNemesisPower(game, player.id, 'twisting-madness:core-test')
  const motionBarrier = game.pendingDecision
  assert(motionBarrier?.kind === 'await_card_motions',
    'Paying the four-card cost pauses for the discarded card motions')
  const motionMessages = resolvePendingDecision(game, motionBarrier.id, { kind: 'await_card_motions', accepted: true })
  assertEqual(player.hand.length, 1, 'Twisting Madness discards four cards and draws one card')
  assertEqual(player.hand[0], 'jade', 'The drawn card enters the hand after the cost is paid')
  assertEqual(player.discard.length, 4, 'All four discarded cards enter the discard pile')
  assertEqual(game.nemesis.playArea.length, 0, 'Paying To Discard discards Twisting Madness')
  assert([...messages, ...motionMessages].some(message => message.includes('draws 1 card')),
    'The To Discard resolution reports its draw')
}

testCoreStandardDestroyedCorruptionReturnsToCorruptionDeck()
testCoreIncreasedDestroyedCorruptionGoesToAnyPlayersDiscard()
testCoreIncreasedSelfResolvedCorruptionGoesToAnyPlayersDiscard()
testCoreTwistingMadnessToDiscardCost()
console.log('S1 Crooked Mask (Core Box) tests passed.')
