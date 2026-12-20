import {
  advanceNemesisTurn, castSpell, createGame, getSpellDamagePreview, getSpellDamagePreviewRange,
  getSpendableAether, isNemesisSpecificDeckCardRevealed, playCard, prepSpell, resolveEffects,
  resolvePendingDecision, startTurn,
} from '../engine'
import { createMultiPlayerScenario } from '../data'
import type { GameState, PendingDecision, PendingDecisionAnswer, PlayerState } from '../types'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function gameFor(
  nemesis: string,
  mages: string[] = ['jian', 'brama'],
  difficulty: 'standard' | 'increased' = 'standard',
): GameState {
  return createGame(createMultiPlayerScenario(mages, nemesis, difficulty))
}

function trackToken(game: GameState) {
  return game.nemesis.subBoardTokens?.find(token => token.tokenId === 'blight')
}

/** Give the Nemesis the next turn with a known deck, using the normal turn-order entry. */
function forceNemesisTurn(game: GameState, deck: string[] = ['dark_conclusion']): void {
  game.turnOrderDeck = ['nemesis', ...game.turnOrderDeck.filter(card => card !== 'nemesis')]
  game.turnOrderDiscard = []
  startTurn(game)
  game.nemesis.deck = [...deck]
  game.nemesis.deckInstanceIds = undefined
}

function defaultAnswer(decision: PendingDecision): PendingDecisionAnswer {
  if (decision.kind === 'choose_one') return { kind: 'choose_one', optionId: decision.options[0]!.id }
  if (decision.kind === 'select_player_target') return { kind: 'select_player_target', target: decision.targets[0]! }
  if (decision.kind === 'select_breach') return { kind: 'select_breach', choice: decision.candidates[0]! }
  if (decision.kind === 'select_damage_target') return { kind: 'select_damage_target', target: decision.targets[0]! }
  if (decision.kind === 'select_prepped_spells') {
    return { kind: 'select_prepped_spells', choices: decision.candidates.slice(0, decision.min) }
  }
  if (decision.kind === 'select_cards') {
    return { kind: 'select_cards', choices: decision.candidates.slice(0, decision.min) }
  }
  if (decision.kind === 'select_collective_cards') {
    return { kind: 'select_collective_cards', choices: decision.candidates.slice(0, decision.min) }
  }
  throw new Error(`Unhandled decision ${decision.kind}: ${decision.prompt}`)
}

/** Mirror the UI's Nemesis state machine: answer decisions, otherwise advance until pause or end. */
function driveNemesisTurn(
  game: GameState,
  answer: (decision: PendingDecision) => PendingDecisionAnswer = defaultAnswer,
): string[] {
  const messages: string[] = []
  for (let step = 0; step < 120; step += 1) {
    if (game.gameOver) break
    const decision = game.pendingDecision
    if (decision) {
      if (decision.kind === 'confirm_nemesis_draw') {
        messages.push(...resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_draw', accepted: true }))
      } else if (decision.kind === 'confirm_nemesis_effect') {
        messages.push(...resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_effect', accepted: true }))
      } else if (decision.kind === 'await_card_motions') {
        messages.push(...resolvePendingDecision(game, decision.id, { kind: 'await_card_motions', accepted: true }))
      } else {
        messages.push(...resolvePendingDecision(game, decision.id, answer(decision)))
      }
      continue
    }
    if (!game.nemesisResolution) break
    const batch = advanceNemesisTurn(game)
    messages.push(...batch)
    if (batch.length === 0 && !game.pendingDecision) break
  }
  return messages
}

function openBreaches(player: PlayerState): void {
  for (const breach of player.breaches) {
    if (breach.present !== false) breach.opened = true
  }
}

function prepFromHand(game: GameState, player: PlayerState, cardId: string, breachIndex: number): void {
  const index = player.hand.indexOf(cardId)
  assert(index >= 0, `${cardId} is in hand`)
  player.handInstanceIds = undefined
  const message = prepSpell(game, player.id, cardId, breachIndex, index)
  assert(message?.includes('Prepped') === true, `Prepped ${cardId}: ${message}`)
}

function testHordeTroggsEnterPlayInRealNemesisTurn(): void {
  const game = gameFor('horde_crone')
  game.nemesis.playArea = [{
    cardId: 'orp', cardType: 'minion', placedAt: 1, instanceId: 'starting-orp', lifeTokens: 2,
    minionTag: 'orp', enteredOnNemesisTurn: 0,
  }]
  game.nemesis.strikeDeck = ['orp', 'orp', 'yud', 'zom']
  game.nemesis.strikeDeckInstanceIds = undefined
  game.nemesis.strikeDiscard = []
  game.nemesis.strikeDiscardInstanceIds = undefined
  forceNemesisTurn(game, ['night_raid'])
  const messages = driveNemesisTurn(game)
  assert(messages.some(message => message.includes('Played Orp from the Trogg deck')),
    'Night Raid Unleash plays troggs from the Trogg deck into play')
  assertEqual(game.gravehold.hp, 25,
    'Troggs drawn during a real Night Raid resolve their entering effects (2 Orps, then 3 Orps)')
  assertEqual(game.nemesis.playArea.length, 2, 'Night Raid discards one trogg after Unleashing twice')
  assertEqual(game.nemesis.strikeDiscard.length, 1, 'The discarded trogg goes to the Trogg discard pile')
  assertEqual(game.nemesis.discard.filter(cardId => ['orp', 'yud', 'zom'].includes(cardId)).length, 0,
    'Troggs are never discarded into the Nemesis discard pile')
}

function testHordeHybridRealDrawResolvesAfterUnleash(): void {
  const game = gameFor('horde_crone')
  game.nemesis.playArea = [{
    cardId: 'orp', cardType: 'minion', placedAt: 1, instanceId: 'starting-orp', lifeTokens: 2,
    minionTag: 'orp', enteredOnNemesisTurn: 0,
  }]
  game.nemesis.strikeDeck = ['orp', 'yud']
  game.nemesis.strikeDeckInstanceIds = undefined
  game.nemesis.strikeDiscard = []
  game.nemesis.strikeDiscardInstanceIds = undefined
  forceNemesisTurn(game, ['horde_hybrid'])
  driveNemesisTurn(game)
  const hybrid = game.nemesis.playArea.find(card => card.cardId === 'horde_hybrid')
  assert(hybrid, 'Horde Hybrid entered play from the real Nemesis draw')
  assertEqual(hybrid.minionTag, 'orp', 'Horde Hybrid becomes the most common trogg type after Unleash')
  assertEqual(game.gravehold.hp, 25,
    'The drawn Orp resolves 2-Orp damage, then Horde Hybrid resolving as a third Orp deals 3')
}

function testIncreasedDifficultyRealDrawnTroggHasThreeLife(): void {
  const game = gameFor('horde_crone', ['jian'], 'increased')
  assertEqual(game.nemesis.playArea[0]!.lifeTokens, 3,
    'Increased difficulty gives the setup trogg three life')
  game.nemesis.playArea = []
  game.nemesis.strikeDeck = ['zom']
  game.nemesis.strikeDeckInstanceIds = undefined
  game.nemesis.strikeDiscard = []
  game.nemesis.strikeDiscardInstanceIds = undefined
  forceNemesisTurn(game, [])
  driveNemesisTurn(game)
  const zom = game.nemesis.playArea.find(card => card.cardId === 'zom')
  assert(zom, 'The empty Nemesis deck unleashes and places a trogg in play')
  assertEqual(zom.lifeTokens, 3,
    'A trogg entering play through a real Unleash has three life on increased difficulty')
}

function testHordeHybridTieDecisionSurvivesSaveRoundTrip(): void {
  const game = gameFor('horde_crone')
  game.nemesis.playArea = []
  game.nemesis.strikeDeck = []
  game.nemesis.strikeDeckInstanceIds = undefined
  game.nemesis.strikeDiscard = []
  game.nemesis.strikeDiscardInstanceIds = undefined
  forceNemesisTurn(game, ['horde_hybrid'])
  let tie: PendingDecision | null = null
  for (let step = 0; step < 30 && !tie; step += 1) {
    const pending = game.pendingDecision
    if (pending?.kind === 'choose_one') {
      tie = pending
      break
    }
    if (pending?.kind === 'confirm_nemesis_draw') {
      resolvePendingDecision(game, pending.id, { kind: 'confirm_nemesis_draw', accepted: true })
      continue
    }
    if (pending?.kind === 'confirm_nemesis_effect') {
      resolvePendingDecision(game, pending.id, { kind: 'confirm_nemesis_effect', accepted: true })
      continue
    }
    if (pending) throw new Error(`Unexpected decision ${pending.kind}`)
    if (!game.nemesisResolution) break
    advanceNemesisTurn(game)
  }
  assert(tie?.kind === 'choose_one', 'Horde Hybrid with no troggs in play offers the trogg type choice')
  assertEqual(tie.options.map(option => option.id).sort().join(','), 'orp,yud,zom',
    'Every trogg type is tied when no trogg is in play')
  const restored = JSON.parse(JSON.stringify(game)) as GameState
  const restoredDecision = restored.pendingDecision
  assert(restoredDecision?.kind === 'choose_one', 'The Hybrid type decision survives a save round-trip')
  resolvePendingDecision(restored, restoredDecision.id, { kind: 'choose_one', optionId: 'yud' })
  const hybrid = restored.nemesis.playArea.find(card => card.cardId === 'horde_hybrid')
  assertEqual(hybrid?.minionTag, 'yud', 'After loading, the Hybrid still becomes the chosen trogg type')
}

function testBlightTrackAdvancesInRealNemesisTurns(): void {
  const one = gameFor('blight_lord')
  one.nemesis.strikeDeck = ['tainted_jade']
  one.nemesis.strikeDeckInstanceIds = undefined
  forceNemesisTurn(one, ['dark_conclusion'])
  const messages = driveNemesisTurn(one)
  assertEqual(trackToken(one)?.regionId, 'b2',
    'One Jade left in the supply advances the Tainted Track at the start of the Nemesis turn')
  assert(messages.includes('Advanced blight token to b2'),
    'The start-of-turn track advance is logged')
  assert(one.nemesis.playArea.some(card => card.cardId === 'dark_conclusion'),
    'The Nemesis turn continues into the draw phase after the start-of-turn rule')

  const zero = gameFor('blight_lord')
  zero.nemesis.subBoardTokens![0]!.regionId = 'b2'
  zero.nemesis.strikeDeck = []
  zero.nemesis.strikeDeckInstanceIds = undefined
  forceNemesisTurn(zero, ['dark_conclusion'])
  driveNemesisTurn(zero)
  assertEqual(trackToken(zero)?.regionId, 'b4', 'Zero Jades advance the Tainted Track twice')
  assertEqual(zero.gravehold.hp, 23,
    'Passing space 3 resolves its 7 Gravehold damage between the two advances')

  const increased = gameFor('blight_lord', ['jian', 'brama'], 'increased')
  assertEqual(increased.nemesis.strikeDeck.length, 4,
    'Increased difficulty removes two Tainted Jades from the starting supply')
  forceNemesisTurn(increased, ['dark_conclusion'])
  driveNemesisTurn(increased)
  assertEqual(trackToken(increased)?.regionId, 'b1', 'Four supply Jades do not advance the track')
}

function testBlightSpaceFiveDecisionSurvivesSaveRoundTrip(): void {
  const game = gameFor('blight_lord')
  const [first, second] = game.players
  assert(first && second, 'Two players exist')
  first.hp = 7
  second.hp = 7
  game.nemesis.subBoardTokens![0]!.regionId = 'b4'
  game.nemesis.strikeDeck = []
  game.nemesis.strikeDeckInstanceIds = undefined
  forceNemesisTurn(game, ['dark_conclusion'])
  advanceNemesisTurn(game)
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_player_target',
    'Advancing onto space 5 with tied lowest life asks which player suffers the damage')
  assertEqual(trackToken(game)?.regionId, 'b5', 'The first advance lands on space 5')
  const restored = JSON.parse(JSON.stringify(game)) as GameState
  const restoredDecision = restored.pendingDecision
  assert(restoredDecision?.kind === 'select_player_target',
    'The track damage decision survives a save round-trip')
  const target = restoredDecision.targets.find(candidate => candidate.playerId === second.id)
  assert(target, 'The tied lowest-life player is still a legal choice after loading')
  resolvePendingDecision(restored, restoredDecision.id, { kind: 'select_player_target', target })
  assertEqual(restored.players.find(player => player.id === second.id)!.hp, 3,
    'The restored space 5 decision damages the chosen lowest-life player')
  assertEqual(trackToken(restored)?.regionId, 'b6',
    'The second advance of the same start-of-turn rule resolves after the decision')
  assert(restored.pendingDecision?.kind === 'confirm_nemesis_draw',
    'The restored Nemesis turn continues into the draw phase')
}

function testTaintedJadeDestructionAndSupplyCount(): void {
  const paid = gameFor('blight_lord')
  const destroyer = paid.players[1]!
  const supplyBefore = paid.nemesis.strikeDeck.length
  paid.currentTurn = destroyer.id
  paid.currentPhase = 'main'
  destroyer.hand = ['tainted_jade', 'crystal']
  destroyer.handInstanceIds = undefined
  destroyer.bonusAether = 2
  playCard(paid, destroyer.id, 'tainted_jade')
  const choice = paid.pendingDecision
  assert(choice?.kind === 'choose_one', 'Tainted Jade offers its destroy option with 2 Aether available')
  resolvePendingDecision(paid, choice.id, { kind: 'choose_one', optionId: 'destroy' })
  assertEqual(getSpendableAether(destroyer, 'general'), 0, 'The paid destroy spends 2 Aether')
  assertEqual(destroyer.hp, destroyer.maxHp, 'Destroying the Jade with its own effect deals no damage')
  assertEqual(paid.nemesis.strikeDeck.length, supplyBefore + 1,
    'The destroyed Tainted Jade returns to the Tainted Jade supply pile')
  assert(isNemesisSpecificDeckCardRevealed(paid, paid.nemesis.strikeDeck.length - 1),
    'The returned Tainted Jade is face up in the supply')
  assert(!destroyer.destroyedCards.includes('tainted_jade'),
    'The returned Tainted Jade is not tracked as destroyed')

  const forced = gameFor('blight_lord')
  const owner = forced.players[0]!
  const forcedSupplyBefore = forced.nemesis.strikeDeck.length
  owner.hand = ['tainted_jade']
  owner.handInstanceIds = undefined
  resolveEffects(forced, owner.id, [{ kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1 }],
    undefined, 0, owner.id)
  const select = forced.pendingDecision
  assert(select?.kind === 'select_cards', 'Another effect asks which card to destroy')
  const jade = select.candidates.find(candidate => candidate.cardId === 'tainted_jade')
  assert(jade, 'The Tainted Jade is selectable')
  resolvePendingDecision(forced, select.id, { kind: 'select_cards', choices: [jade] })
  assertEqual(owner.hp, owner.maxHp - 1, 'Destroying a Tainted Jade another way makes the destroyer suffer 1 damage')
  assertEqual(forced.nemesis.strikeDeck.length, forcedSupplyBefore + 1,
    'A Tainted Jade destroyed another way also returns to the supply')
  forceNemesisTurn(forced, ['dark_conclusion'])
  driveNemesisTurn(forced)
  assertEqual(trackToken(forced)?.regionId, 'b1',
    'Returned Jades count for the start-of-turn rule, so seven in the supply do not advance the track')
}

function testSlagHorrorRealPersistentPlacesJadesInDiscard(): void {
  const game = gameFor('blight_lord')
  game.nemesis.playArea = [{
    cardId: 'slag_horror', cardType: 'minion', placedAt: 90, instanceId: 'slag:90',
    lifeTokens: 18, enteredOnNemesisTurn: 0,
  }]
  forceNemesisTurn(game, ['dark_conclusion'])
  driveNemesisTurn(game, decision => {
    if (decision.kind === 'select_player_target') {
      return { kind: 'select_player_target', target: decision.targets[1]! }
    }
    return defaultAnswer(decision)
  })
  const target = game.players[1]!
  assertEqual(target.discard.filter(cardId => cardId === 'tainted_jade').length, 2,
    'Slag Horror gives the chosen player two Tainted Jades; the English card names no hand destination, so they go to the discard pile')
  assertEqual(target.hand.filter(cardId => cardId === 'tainted_jade').length, 0,
    'Slag Horror does not put its Tainted Jades into the hand (the Chinese card text adds that clause)')
  assertEqual(trackToken(game)?.regionId, 'b2', 'Slag Horror advances the Tainted Track')
  assertEqual(game.nemesis.strikeDeck.length, 4, 'Slag Horror consumes two supply Jades')
}

function testEmptySupplyForcedDamageTriggersPreparedImmolate(): void {
  const game = gameFor('blight_lord', ['malastar', 'jian'])
  const malastar = game.players.find(player => player.mageType === 'malastar')
  assert(malastar, 'Malastar is in the game')
  const breach = malastar.breaches.find(candidate => candidate.present !== false)
  assert(breach, 'Malastar has a Breach')
  breach.opened = true
  game.currentTurn = malastar.id
  game.currentPhase = 'main'
  prepFromHand(game, malastar, 'immolate', breach.index)
  game.nemesis.strikeDeck = []
  game.nemesis.strikeDeckInstanceIds = undefined
  forceNemesisTurn(game, ['vitrify'])
  driveNemesisTurn(game, decision => {
    if (decision.kind === 'select_player_target') {
      const target = decision.targets.find(candidate => candidate.playerId === malastar.id)
      assert(target, 'Malastar can be chosen to gain the missing Tainted Jade')
      return { kind: 'select_player_target', target }
    }
    return defaultAnswer(decision)
  })
  assertEqual(malastar.hp, 8, 'Empty-supply Tainted Jade gains make Malastar suffer 1 damage twice instead')
  assertEqual(malastar.charge, 2,
    'Each forced damage instance triggers the prepped Immolate ("when you suffer damage, gain 1 charge")')
}

function testWaywardNetherspawnDestroysBreachForSoleEligiblePlayer(): void {
  const solo = gameFor('wayward_one', ['jian'])
  const soloPlayer = solo.players[0]!
  solo.nemesis.playArea = [{
    cardId: 'netherspawn', cardType: 'minion', placedAt: 100, instanceId: 'netherspawn:100',
    lifeTokens: 15, enteredOnNemesisTurn: 0,
  }]
  forceNemesisTurn(solo, ['dark_conclusion'])
  const messages = driveNemesisTurn(solo)
  assert(messages.some(message => message.includes('destroys Breach I')),
    'Solo Netherspawn destroys the Breach chosen by the only player')
  assert(!messages.some(message => message.includes('can no longer be destroyed')),
    'The solo Breach choice is not rejected')
  assertEqual(soloPlayer.breaches.find(breach => breach.index === 1)?.present, false,
    'The chosen Breach is destroyed')
  assertEqual(solo.gravehold.hp, 26, 'Gravehold suffers 4 damage after the Breach is destroyed')

  const duo = gameFor('wayward_one')
  const [first, second] = duo.players
  assert(first && second, 'Two players exist')
  for (const breach of first.breaches) breach.indestructible = true
  duo.nemesis.playArea = [{
    cardId: 'netherspawn', cardType: 'minion', placedAt: 101, instanceId: 'netherspawn:101',
    lifeTokens: 15, enteredOnNemesisTurn: 0,
  }]
  forceNemesisTurn(duo, ['dark_conclusion'])
  const duoMessages = driveNemesisTurn(duo, decision => {
    if (decision.kind === 'select_breach') {
      assert(decision.candidates.every(candidate => candidate.playerId === second.id),
        'Only the player with a destroyable Breach has Breach choices')
      return { kind: 'select_breach', choice: decision.candidates[1]! }
    }
    return defaultAnswer(decision)
  })
  assert(duoMessages.some(message => message.includes('destroys Breach II')),
    'When only one player is eligible, that player auto-selects their Breach')
  assertEqual(second.breaches.find(breach => breach.index === 2)?.present, false,
    'The sole eligible player’s chosen Breach is destroyed')
  assert(first.breaches.every(breach => breach.present !== false),
    'The ineligible player keeps all of their Breaches')
  assertEqual(duo.gravehold.hp, 26, 'Gravehold suffers 4 damage in the multiplayer case too')
}

function testWaywardAlignmentRealCastsAndPreview(): void {
  const aligned = gameFor('wayward_one')
  const alignedPlayer = aligned.players[0]!
  openBreaches(alignedPlayer)
  aligned.currentTurn = alignedPlayer.id
  aligned.currentPhase = 'main'
  alignedPlayer.hand = ['arcane_nexus']
  prepFromHand(aligned, alignedPlayer, 'arcane_nexus', 1)
  assertEqual(getSpellDamagePreview(aligned, alignedPlayer.id, alignedPlayer.id, 1, 0), 4,
    'An aligned spell previews its full damage')
  castSpell(aligned, alignedPlayer.id, 1, 0)
  assertEqual(aligned.nemesis.hp, 56, 'An aligned Breach I spell deals full damage at Position I')

  const misaligned = gameFor('wayward_one')
  const misalignedPlayer = misaligned.players[0]!
  openBreaches(misalignedPlayer)
  misaligned.currentTurn = misalignedPlayer.id
  misaligned.currentPhase = 'main'
  misalignedPlayer.hand = ['arcane_nexus']
  prepFromHand(misaligned, misalignedPlayer, 'arcane_nexus', 2)
  assertEqual(getSpellDamagePreview(misaligned, misalignedPlayer.id, misalignedPlayer.id, 2, 0), 2,
    'A misaligned spell previews half its damage rounded up')
  assertEqual(getSpellDamagePreviewRange(misaligned, misalignedPlayer.id, misalignedPlayer.id, 2, 0)?.min, 2,
    'The preview range reports the halved value')
  castSpell(misaligned, misalignedPlayer.id, 2, 0)
  assertEqual(misaligned.nemesis.hp, 58, 'A misaligned spell deals half damage rounded up')

  const bonus = gameFor('wayward_one')
  const bonusPlayer = bonus.players[0]!
  openBreaches(bonusPlayer)
  bonus.currentTurn = bonusPlayer.id
  bonus.currentPhase = 'main'
  bonusPlayer.hand = ['arcane_nexus']
  prepFromHand(bonus, bonusPlayer, 'arcane_nexus', 4)
  assertEqual(getSpellDamagePreview(bonus, bonusPlayer.id, bonusPlayer.id, 4, 0), 3,
    'The Breach IV bonus is included before halving the misaligned damage')
  castSpell(bonus, bonusPlayer.id, 4, 0)
  assertEqual(bonus.nemesis.hp, 57, 'The misaligned Breach IV spell deals ceil((4 + 1) / 2) = 3 damage')

  const increased = gameFor('wayward_one', ['jian', 'brama'], 'increased')
  const increasedPlayer = increased.players[0]!
  openBreaches(increasedPlayer)
  increased.currentTurn = increasedPlayer.id
  increased.currentPhase = 'main'
  increasedPlayer.hand = ['arcane_nexus']
  prepFromHand(increased, increasedPlayer, 'arcane_nexus', 2)
  assertEqual(getSpellDamagePreview(increased, increasedPlayer.id, increasedPlayer.id, 2, 0), 1,
    'On increased difficulty a misaligned spell previews 1 damage')
  castSpell(increased, increasedPlayer.id, 2, 0)
  assertEqual(increased.nemesis.hp, 59, 'On increased difficulty a misaligned spell deals 1 damage')

  const positioned = gameFor('wayward_one')
  const positionedPlayer = positioned.players[0]!
  openBreaches(positionedPlayer)
  positioned.nemesis.playArea = [{
    cardId: 'blinking_terror', cardType: 'minion', placedAt: 200, instanceId: 'blinking:200', lifeTokens: 6,
  }]
  positioned.currentTurn = positionedPlayer.id
  positioned.currentPhase = 'main'
  positionedPlayer.hand = ['arcane_nexus']
  prepFromHand(positioned, positionedPlayer, 'arcane_nexus', 3)
  const range = getSpellDamagePreviewRange(positioned, positionedPlayer.id, positionedPlayer.id, 3, 0)
  assert(range && range.min === 3 && range.max === 5,
    'The preview range covers the Nemesis (misaligned, 3) and Blinking Terror III (aligned, 5)')
  castSpell(positioned, positionedPlayer.id, 3, 0)
  const targetDecision = positioned.pendingDecision
  assert(targetDecision?.kind === 'select_damage_target', 'The aligned spell asks for its target')
  const blinking = targetDecision.targets.find(target =>
    target.kind === 'minion' && target.cardId === 'blinking_terror')
  assert(blinking, 'Blinking Terror is a legal target')
  resolvePendingDecision(positioned, targetDecision.id, { kind: 'select_damage_target', target: blinking })
  assertEqual(positioned.nemesis.playArea.find(card => card.cardId === 'blinking_terror')?.lifeTokens, 1,
    'Blinking Terror III takes the full aligned (4 + 1) damage')
  assertEqual(positioned.nemesis.hp, 60, 'The Nemesis takes no damage when the spell hits Blinking Terror')

  const warper = gameFor('wayward_one')
  const warperPlayer = warper.players[0]!
  openBreaches(warperPlayer)
  warper.nemesis.playArea = [{
    cardId: 'warper', cardType: 'minion', placedAt: 201, instanceId: 'warper:201', lifeTokens: 9,
  }]
  warper.currentTurn = warperPlayer.id
  warper.currentPhase = 'main'
  warperPlayer.hand = ['arcane_nexus']
  prepFromHand(warper, warperPlayer, 'arcane_nexus', 2)
  const warperRange = getSpellDamagePreviewRange(warper, warperPlayer.id, warperPlayer.id, 2, 0)
  assert(warperRange && warperRange.min === 2 && warperRange.max === 2,
    'While Warper is in play the preview only reflects damage to Warper (misaligned at Position I)')
  castSpell(warper, warperPlayer.id, 2, 0)
  assertEqual(warper.pendingDecision, null, 'Warper is the only legal target')
  assertEqual(warper.nemesis.playArea.find(card => card.cardId === 'warper')?.lifeTokens, 7,
    'The real cast sends the misaligned spell damage to Warper, halved rounded up')
  assertEqual(warper.nemesis.hp, 60, 'The Nemesis is not damaged while Warper is in play')
}

function testUnderworldTotemForcesTroggTargetInRealCast(): void {
  const game = gameFor('horde_crone')
  const player = game.players[0]!
  openBreaches(player)
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.nemesis.playArea = [
    { cardId: 'underworld_totem', cardType: 'minion', placedAt: 201, instanceId: 'totem', lifeTokens: 12 },
    {
      cardId: 'orp', cardType: 'minion', placedAt: 202, instanceId: 'orp-real',
      lifeTokens: 2, minionTag: 'orp',
    },
    {
      cardId: 'yud', cardType: 'minion', placedAt: 203, instanceId: 'yud-real',
      lifeTokens: 2, minionTag: 'yud',
    },
    { cardId: 'bane_sire', cardType: 'minion', placedAt: 204, instanceId: 'bane', lifeTokens: 6 },
  ]
  player.hand = ['arcane_nexus']
  prepFromHand(game, player, 'arcane_nexus', 1)
  castSpell(game, player.id, 1, 0)
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_damage_target',
    'Underworld Totem makes the caster choose a trogg damage target')
  assert(decision.targets.every(target =>
    target.kind === 'minion' && (target.cardId === 'orp' || target.cardId === 'yud')),
  'Only troggs are legal damage targets while Underworld Totem is in play')
  const yud = decision.targets.find(target => target.kind === 'minion' && target.cardId === 'yud')
  assert(yud, 'Yud is one of the offered troggs')
  resolvePendingDecision(game, decision.id, { kind: 'select_damage_target', target: yud })
  assertEqual(game.nemesis.hp, 60, 'The Nemesis cannot be chosen as a damage target')
  assert(!game.nemesis.playArea.some(card => card.placedAt === 203), 'The chosen Yud is defeated by the damage')
  assert(game.nemesis.strikeDiscard.includes('yud'), 'The defeated trogg goes to the Trogg discard pile')
  assertEqual(game.nemesis.playArea.find(card => card.placedAt === 202)?.lifeTokens, 2,
    'The other trogg is untouched')
  assertEqual(game.nemesis.playArea.find(card => card.placedAt === 204)?.lifeTokens, 6,
    'Non-trogg minions cannot be chosen while troggs are in play')
}

function testSharedGlintingStingerSoloBreachDestruction(): void {
  const game = gameFor('wayward_one', ['jian'])
  const player = game.players[0]!
  game.nemesis.playArea = [{
    cardId: 'glinting_stinger', cardType: 'minion', placedAt: 80, instanceId: 'stinger:80',
    lifeTokens: 6, nemesisTokens: 2, enteredOnNemesisTurn: 0,
  }]
  forceNemesisTurn(game, ['dark_conclusion'])
  const messages = driveNemesisTurn(game)
  assertEqual(player.breaches.find(breach => breach.index === 1)?.present, false,
    'Solo Glinting Stinger destroys the chosen Breach')
  assertEqual(game.nemesis.playArea.find(card => card.cardId === 'glinting_stinger')?.nemesisTokens, 0,
    'Destroying the Breach spends the Stinger tokens')
  assert(!messages.some(message => message.includes('can no longer be destroyed')),
    'The solo Breach choice is accepted')
}

testHordeTroggsEnterPlayInRealNemesisTurn()
testHordeHybridRealDrawResolvesAfterUnleash()
testIncreasedDifficultyRealDrawnTroggHasThreeLife()
testHordeHybridTieDecisionSurvivesSaveRoundTrip()
testBlightTrackAdvancesInRealNemesisTurns()
testBlightSpaceFiveDecisionSurvivesSaveRoundTrip()
testTaintedJadeDestructionAndSupplyCount()
testSlagHorrorRealPersistentPlacesJadesInDiscard()
testEmptySupplyForcedDamageTriggersPreparedImmolate()
testWaywardNetherspawnDestroysBreachForSoleEligiblePlayer()
testWaywardAlignmentRealCastsAndPreview()
testUnderworldTotemForcesTroggTargetInRealCast()
testSharedGlintingStingerSoloBreachDestruction()

console.log('S1 nemesis12 depths tests passed')
