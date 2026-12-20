import {
  ALL_MARKET_CARDS, ALL_NEMESIS_CARDS, NEMESES, createMultiPlayerScenario,
  createTwoPlayerScenario, getCard,
} from '../data'
import {
  advanceNemesisTurn, createGame, getSpendableAether,
  isNemesisSpecificDeckCardRevealed, playCard, resolveEffects, resolvePendingDecision,
} from '../engine'
import type { GameState, PendingDecision, PendingDecisionAnswer } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

const BLIGHT = 'blight_lord'

function freshGame(): GameState {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], BLIGHT))
  assert(!game.pendingDecision, 'Blight Lord setup requires no decision')
  return game
}

function setSupply(game: GameState, count: number): void {
  game.nemesis.strikeDeck = Array.from({ length: count }, () => 'tainted_jade')
  game.nemesis.strikeDeckInstanceIds = undefined
}

function trackToken(game: GameState) {
  return game.nemesis.subBoardTokens?.find(token => token.tokenId === 'blight')
}

function setTrackRegion(game: GameState, regionId: string): void {
  const token = trackToken(game)
  assert(token, 'The Blight token exists on the Tainted Track')
  token.regionId = regionId
}

function startNemesisTurn(game: GameState, deckCardId = 'agony_field'): void {
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.nemesisResolution = null
  game.nemesis.deck = [deckCardId]
  game.nemesis.deckInstanceIds = undefined
}

function choosePlayer(playerId: string): PendingDecisionAnswer {
  return { kind: 'select_player_target', target: { kind: 'player', playerId } }
}

function chooseOne(optionId: string): PendingDecisionAnswer {
  return { kind: 'choose_one', optionId }
}

function driveNemesisTurn(
  game: GameState,
  answer: (decision: PendingDecision) => PendingDecisionAnswer,
): string[] {
  const messages: string[] = []
  let started = false
  for (let step = 0; step < 200; step += 1) {
    const decision = game.pendingDecision
    if (decision) {
      if (decision.kind === 'confirm_nemesis_effect') {
        messages.push(...resolvePendingDecision(game, decision.id, {
          kind: 'confirm_nemesis_effect', accepted: true,
        }))
      } else if (decision.kind === 'confirm_nemesis_draw') {
        messages.push(...resolvePendingDecision(game, decision.id, {
          kind: 'confirm_nemesis_draw', accepted: true,
        }))
      } else {
        messages.push(...resolvePendingDecision(game, decision.id, answer(decision)))
      }
      continue
    }
    if (started && !game.nemesisResolution) break
    if (game.gameOver) break
    const batch = advanceNemesisTurn(game)
    messages.push(...batch)
    started = true
    if (!game.pendingDecision && !game.nemesisResolution) break
    if (batch.length === 0 && !game.pendingDecision) break
  }
  return messages
}

function playAreaCard(
  cardId: string,
  cardType: 'attack' | 'minion' | 'power',
  extra: Record<string, unknown> = {},
) {
  return {
    cardId, cardType, placedAt: 1, instanceId: `${cardId}:1`,
    enteredOnNemesisTurn: 0, ...extra,
  }
}

function testRegistrationAndSetup(): void {
  const definition = NEMESES[BLIGHT]
  assert(definition, 'Blight Lord is registered in NEMESES')
  assertEqual(definition.hp, 70, 'Blight Lord starts with 70 life')
  assertEqual(definition.difficultyLevel, 4, 'Blight Lord difficulty is 4')
  assertEqual(definition.noLifeMaximum, true, 'Blight Lord life gain is not capped at 70')
  assertEqual(definition.specificDeckName, 'Tainted Jade supply', 'The specific pile is the Tainted Jade supply')
  assertEqual(definition.specificDeckVisibility, 'revealed', 'The Tainted Jade supply is face up')
  assertEqual(JSON.stringify(definition.uniqueCardIdsByTier), JSON.stringify({
    1: ['creeping_viridian', 'shard_spitter', 'vitrify'],
    2: ['dread_plinth', 'ossify', 'verdigra'],
    3: ['glittering_doom', 'petrify', 'slag_horror'],
  }), 'The nine unique cards are assigned to their printed tiers')

  const taintedJade = getCard('tainted_jade')
  assertEqual(taintedJade.type, 'gem', 'Tainted Jade is a Gem')
  assertEqual(taintedJade.cost, 0, 'Tainted Jade costs 0')
  assert(ALL_NEMESIS_CARDS.tainted_jade === taintedJade, 'Tainted Jade is in the Nemesis card catalog')
  assert(!Object.prototype.hasOwnProperty.call(ALL_MARKET_CARDS, 'tainted_jade'),
    'Tainted Jade is not a market card')
  assertEqual((getCard('creeping_viridian') as { power?: number }).power, 3, 'Creeping Viridian has POWER 3')
  assertEqual((getCard('shard_spitter') as { life?: number }).life, 5, 'Shard Spitter has 5 life')
  assertEqual((getCard('dread_plinth') as { power?: number }).power, 2, 'Dread Plinth has POWER 2')
  assertEqual((getCard('verdigra') as { life?: number }).life, 9, 'Verdigra has 9 life')
  assertEqual((getCard('glittering_doom') as { power?: number }).power, 2, 'Glittering Doom has POWER 2')
  assertEqual((getCard('slag_horror') as { life?: number }).life, 18, 'Slag Horror has 18 life')
  assertEqual(JSON.stringify((getCard('creeping_viridian') as {
    toDiscard?: { costs: unknown[] }
  }).toDiscard?.costs), JSON.stringify([{ kind: 'spend_aether', amount: 7 }]),
  'Creeping Viridian TO DISCARD costs 7')
  assertEqual(JSON.stringify((getCard('dread_plinth') as {
    toDiscard?: { costs: unknown[] }
  }).toDiscard?.costs), JSON.stringify([{ kind: 'spend_aether', amount: 8 }]),
  'Dread Plinth TO DISCARD costs 8')

  const game = freshGame()
  assertEqual(game.nemesis.strikeDeck.length, 6, 'Two players start with 6 Tainted Jades (2 + 4)')
  assert(game.nemesis.strikeDeck.every(cardId => cardId === 'tainted_jade'), 'The supply pile holds Tainted Jades')
  assert(isNemesisSpecificDeckCardRevealed(game, 0), 'The supply pile is revealed')
  assertEqual(trackToken(game)?.regionId, 'b1', 'The Blight token starts on the first track space')
  assertEqual(game.nemesis.subBoardTokens?.length, 1, 'Only the Blight token starts on the track')

  const solo = createGame(createMultiPlayerScenario(['jian'], BLIGHT))
  assertEqual(solo.nemesis.strikeDeck.length, 5, 'Solo starts with 5 Tainted Jades (1 + 4)')
  const three = createGame(createMultiPlayerScenario(['jian', 'brama', 'xaxos'], BLIGHT))
  assertEqual(three.nemesis.strikeDeck.length, 7, 'Three players start with 7 Tainted Jades')
  const four = createGame(createMultiPlayerScenario(['jian', 'brama', 'xaxos', 'adelheim'], BLIGHT))
  assertEqual(four.nemesis.strikeDeck.length, 8, 'Four players start with 8 Tainted Jades')
  const increased = createGame(createTwoPlayerScenario(['jian', 'brama'], BLIGHT, 'increased'))
  assertEqual(increased.nemesis.strikeDeck.length, 4, 'Increased Difficulty removes two starting Tainted Jades')
}

function testTrackStartOfTurn(): void {
  const waiting = freshGame()
  startNemesisTurn(waiting)
  advanceNemesisTurn(waiting)
  assertEqual(trackToken(waiting)?.regionId, 'b1', 'Two or more supply Jades do not advance the track')
  assertEqual(waiting.nemesisResolution?.turnStartResolved, true, 'The start-of-turn rule runs once per Nemesis turn')

  const oneJade = freshGame()
  setSupply(oneJade, 1)
  startNemesisTurn(oneJade)
  advanceNemesisTurn(oneJade)
  assertEqual(trackToken(oneJade)?.regionId, 'b2', 'One remaining supply Jade advances the track once')

  const empty = freshGame()
  setSupply(empty, 0)
  startNemesisTurn(empty)
  driveNemesisTurn(empty, decision => {
    throw new Error(`Unexpected decision ${decision.kind}`)
  })
  assertEqual(trackToken(empty)?.regionId, 'b3', 'Zero remaining supply Jades advance the track twice')
  assertEqual(empty.gravehold.hp, 23, 'Advancing through space 3 deals 7 damage to Gravehold once')
  assert(!empty.gameOver, 'The game continues before space 9')
}

function testTrackSpaceEffects(): void {
  const spaceThree = freshGame()
  setTrackRegion(spaceThree, 'b2')
  resolveEffects(spaceThree, undefined, [{ kind: 'advance_sub_board_token', tokenId: 'blight' }])
  assertEqual(trackToken(spaceThree)?.regionId, 'b3', 'The token advances to space 3')
  assertEqual(spaceThree.gravehold.hp, 23, 'Space 3 deals 7 damage to Gravehold')

  const spaceFive = freshGame()
  const [first, second] = spaceFive.players
  first!.hp = 7
  second!.hp = 9
  setTrackRegion(spaceFive, 'b4')
  resolveEffects(spaceFive, undefined, [{ kind: 'advance_sub_board_token', tokenId: 'blight' }])
  assertEqual(trackToken(spaceFive)?.regionId, 'b5', 'The token advances to space 5')
  assertEqual(first!.hp, 3, 'Space 5 damages the player with the lowest life')
  assertEqual(second!.hp, 9, 'Other players are not damaged by space 5')

  const spaceSeven = freshGame()
  setTrackRegion(spaceSeven, 'b6')
  resolveEffects(spaceSeven, undefined, [{ kind: 'advance_sub_board_token', tokenId: 'blight' }])
  assertEqual(trackToken(spaceSeven)?.regionId, 'b7', 'The token advances to space 7')
  assertEqual(spaceSeven.nemesis.hp, 80, 'Space 7 grants Blight Lord 10 life above its printed maximum')
  assertEqual(spaceSeven.nemesis.maxHp, 70, 'The printed maximum life stays 70')

  const spaceNine = freshGame()
  setTrackRegion(spaceNine, 'b8')
  resolveEffects(spaceNine, undefined, [{ kind: 'advance_sub_board_token', tokenId: 'blight' }])
  assertEqual(trackToken(spaceNine)?.regionId, 'b9', 'The token reaches space 9')
  assertEqual(spaceNine.gameOver, true, 'Reaching space 9 ends the game')
  assertEqual(spaceNine.winner, 'nemesis', 'The Nemesis wins when the track reaches space 9')
  assertEqual(spaceNine.playersLostByRule, true, 'The defeat is recorded as a special-rule loss')
}

function testUnleash(): void {
  const game = freshGame()
  resolveEffects(game, undefined, [{ kind: 'unleash' }])
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_player_target', 'Unleash asks which player gains a Tainted Jade')
  const target = game.players[1]!
  resolvePendingDecision(game, decision.id, choosePlayer(target.id))
  assertEqual(game.nemesis.strikeDeck.length, 5, 'Unleash removes one Tainted Jade from the supply')
  assertEqual(target.discard[0], 'tainted_jade', 'The chosen player gains the Tainted Jade into their discard pile')
  assertEqual(target.hand.filter(cardId => cardId === 'tainted_jade').length, 0,
    'Unleash does not place the Tainted Jade into hand')

  const empty = freshGame()
  setSupply(empty, 0)
  resolveEffects(empty, undefined, [{ kind: 'unleash' }])
  const emptyDecision = empty.pendingDecision
  assert(emptyDecision?.kind === 'select_player_target', 'Empty-supply Unleash still chooses a player')
  const emptyTarget = empty.players[0]!
  const hpBefore = emptyTarget.hp
  resolvePendingDecision(empty, emptyDecision.id, choosePlayer(emptyTarget.id))
  assertEqual(emptyTarget.hp, hpBefore - 1, 'With an empty supply the chosen player suffers 1 damage instead')
  assertEqual(empty.nemesis.strikeDeck.length, 0, 'No Tainted Jade is created')
}

function testTaintedJadeCard(): void {
  const useGame = freshGame()
  const user = useGame.players[0]!
  user.hand = ['tainted_jade']
  user.handInstanceIds = undefined
  user.bonusAether = 0
  const hpBefore = user.hp
  playCard(useGame, user.id, 'tainted_jade')
  assertEqual(useGame.pendingDecision, null, 'Without 2 Aether the use option is auto-selected')
  assertEqual(user.bonusAether, 2, 'Using Tainted Jade grants 2 Aether')
  assertEqual(user.hp, hpBefore - 1, 'Using Tainted Jade suffers 1 damage')
  assert(!user.destroyedCards.includes('tainted_jade'), 'Using Tainted Jade does not destroy it')

  const destroyGame = freshGame()
  const destroyer = destroyGame.players[0]!
  destroyer.hand = ['tainted_jade']
  destroyer.handInstanceIds = undefined
  destroyer.bonusAether = 2
  destroyer.regularAetherSpent = 0
  const destroyHpBefore = destroyer.hp
  playCard(destroyGame, destroyer.id, 'tainted_jade')
  const choice = destroyGame.pendingDecision
  assert(choice?.kind === 'choose_one', 'With 2 Aether Tainted Jade offers its destroy option')
  resolvePendingDecision(destroyGame, choice.id, chooseOne('destroy'))
  assertEqual(getSpendableAether(destroyer, 'general'), 0, 'Destroying Tainted Jade spends 2 Aether')
  assertEqual(destroyer.hp, destroyHpBefore, 'Destroying Tainted Jade with its own effect does not deal damage')
  assertEqual(destroyGame.nemesis.strikeDeck.length, 7, 'Destroyed Tainted Jade returns to the supply pile')
  assert(isNemesisSpecificDeckCardRevealed(destroyGame, 6), 'The returned Tainted Jade is face up in the supply')
  assert(!destroyer.destroyedCards.includes('tainted_jade'), 'The returned Tainted Jade is not in destroyed cards')
  assert(!destroyer.hand.includes('tainted_jade'), 'The destroyed Tainted Jade has left hand')

  const explicitUse = freshGame()
  const chooser = explicitUse.players[0]!
  chooser.hand = ['tainted_jade']
  chooser.handInstanceIds = undefined
  chooser.bonusAether = 2
  const explicitHp = chooser.hp
  playCard(explicitUse, chooser.id, 'tainted_jade')
  const explicitChoice = explicitUse.pendingDecision
  assert(explicitChoice?.kind === 'choose_one', 'Two available options ask the player to choose')
  resolvePendingDecision(explicitUse, explicitChoice.id, chooseOne('use'))
  assertEqual(chooser.bonusAether, 4, 'Choosing the use option grants 2 more Aether')
  assertEqual(chooser.hp, explicitHp - 1, 'Choosing the use option suffers 1 damage')

  const otherGame = freshGame()
  const other = otherGame.players[0]!
  other.hand = ['tainted_jade']
  other.handInstanceIds = undefined
  const otherHpBefore = other.hp
  resolveEffects(otherGame, other.id, [{ kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1 }], undefined, 0, other.id)
  const select = otherGame.pendingDecision
  assert(select?.kind === 'select_cards', 'Another effect asks for the Tainted Jade to destroy')
  const candidate = select.candidates.find(item => item.cardId === 'tainted_jade')
  assert(candidate, 'Tainted Jade is selectable for destruction')
  resolvePendingDecision(otherGame, select.id, { kind: 'select_cards', choices: [candidate] })
  assertEqual(other.hp, otherHpBefore - 1, 'Destroying Tainted Jade another way makes its destroyer suffer 1 damage')
  assertEqual(otherGame.nemesis.strikeDeck.length, 7, 'A Tainted Jade destroyed another way returns to the supply')
  assert(!other.destroyedCards.includes('tainted_jade'), 'A returned Tainted Jade is not tracked as destroyed')

  const allyGame = freshGame()
  const actor = allyGame.players[0]!
  const owner = allyGame.players[1]!
  owner.hand = ['tainted_jade']
  owner.handInstanceIds = undefined
  const actorHp = actor.hp
  const ownerHp = owner.hp
  resolveEffects(allyGame, actor.id, [{
    kind: 'destroy_cards', source: 'hand', target: 'any_player', minAmount: 1, maxAmount: 1,
  }], undefined, 0, actor.id)
  const target = allyGame.pendingDecision
  assert(target?.kind === 'select_player_target', 'Cross-player destruction chooses the card owner')
  resolvePendingDecision(allyGame, target.id, choosePlayer(owner.id))
  const ownerSelect = allyGame.pendingDecision
  assert(ownerSelect?.kind === 'select_cards', 'The owner’s hand is offered')
  const ownedJade = ownerSelect.candidates.find(item => item.cardId === 'tainted_jade')
  assert(ownedJade, 'The other player’s Tainted Jade is selectable')
  resolvePendingDecision(allyGame, ownerSelect.id, { kind: 'select_cards', choices: [ownedJade] })
  assertEqual(actor.hp, actorHp - 1, 'The player who destroys another player’s Tainted Jade suffers 1 damage')
  assertEqual(owner.hp, ownerHp, 'The Tainted Jade’s owner suffers no damage when another player destroys it')
  assertEqual(allyGame.nemesis.strikeDeck.length, 7, 'The Tainted Jade returns to the supply pile')
}

function testNemesisCards(): void {
  const creeping = freshGame()
  creeping.nemesis.playArea = [playAreaCard('creeping_viridian', 'power', { powerTokens: 1 })]
  startNemesisTurn(creeping)
  const creepingTarget = creeping.players[1]!
  driveNemesisTurn(creeping, decision => {
    assert(decision.kind === 'select_player_target', 'Creeping Viridian chooses any player')
    return choosePlayer(creepingTarget.id)
  })
  assert(creepingTarget.hand.includes('tainted_jade'), 'Creeping Viridian gives the chosen player a Tainted Jade in hand')
  assertEqual(creeping.nemesis.strikeDeck.length, 5, 'Creeping Viridian consumes one supply Jade')
  assertEqual(trackToken(creeping)?.regionId, 'b2', 'Creeping Viridian advances the Tainted Track')

  const spitter = freshGame()
  spitter.nemesis.playArea = [playAreaCard('shard_spitter', 'minion', { lifeTokens: 5 })]
  startNemesisTurn(spitter)
  const spitterTarget = spitter.players[0]!
  driveNemesisTurn(spitter, decision => {
    assert(decision.kind === 'select_player_target', 'Shard Spitter chooses any player')
    return choosePlayer(spitterTarget.id)
  })
  assertEqual(spitter.gravehold.hp, 28, 'Shard Spitter deals 2 damage to Gravehold')
  assertEqual(spitterTarget.deck[0], 'tainted_jade', 'Shard Spitter places the Tainted Jade on top of the chosen deck')
  assertEqual(spitter.nemesis.strikeDeck.length, 5, 'Shard Spitter consumes one supply Jade')
  assertEqual(trackToken(spitter)?.regionId, 'b1', 'Shard Spitter does not advance the track')

  const vitrify = freshGame()
  startNemesisTurn(vitrify, 'vitrify')
  const vitrifyPlayers = vitrify.players
  const vitrifyOrder = [vitrifyPlayers[1]!.id, vitrifyPlayers[0]!.id]
  let vitrifyIndex = 0
  driveNemesisTurn(vitrify, decision => {
    assert(decision.kind === 'select_player_target', 'Vitrify assigns each Jade to a chosen player')
    return choosePlayer(vitrifyOrder[vitrifyIndex++]!)
  })
  assertEqual(vitrify.nemesis.strikeDeck.length, 4, 'Vitrify consumes two supply Jades')
  assert(vitrifyPlayers[1]!.hand.includes('tainted_jade'), 'The first Vitrify Jade goes to the first chosen hand')
  assert(vitrifyPlayers[0]!.hand.includes('tainted_jade'), 'The second Vitrify Jade goes to the second chosen hand')

  const emptyVitrify = freshGame()
  setSupply(emptyVitrify, 0)
  startNemesisTurn(emptyVitrify, 'vitrify')
  const [emptyFirst, emptySecond] = emptyVitrify.players
  const emptyOrder = [emptyFirst!.id, emptySecond!.id]
  let emptyIndex = 0
  driveNemesisTurn(emptyVitrify, decision => {
    assert(decision.kind === 'select_player_target', 'Empty Vitrify still assigns its Jades')
    return choosePlayer(emptyOrder[emptyIndex++]!)
  })
  assertEqual(emptyFirst!.hp, 9, 'An empty supply makes the first player suffer 1 damage instead')
  assertEqual(emptySecond!.hp, 9, 'An empty supply makes the second player suffer 1 damage instead')

  const dread = freshGame()
  setTrackRegion(dread, 'b5')
  dread.nemesis.playArea = [playAreaCard('dread_plinth', 'power', { powerTokens: 1 })]
  startNemesisTurn(dread)
  driveNemesisTurn(dread, decision => {
    throw new Error(`Unexpected decision ${decision.kind}`)
  })
  assertEqual(trackToken(dread)?.regionId, 'b7', 'Dread Plinth advances the track twice')
  assertEqual(dread.nemesis.hp, 80, 'Dread Plinth resolves the space 7 life gain between advances')

  const ossify = freshGame()
  startNemesisTurn(ossify, 'ossify')
  const ossifyPlayers = ossify.players
  const ossifyOrder = [ossifyPlayers[0]!.id, ossifyPlayers[1]!.id, ossifyPlayers[0]!.id]
  let ossifyIndex = 0
  driveNemesisTurn(ossify, decision => {
    assert(decision.kind === 'select_player_target', 'Ossify assigns each Jade to a chosen player')
    return choosePlayer(ossifyOrder[ossifyIndex++]!)
  })
  assertEqual(ossifyPlayers[0]!.deck.filter(cardId => cardId === 'tainted_jade').length, 2,
    'Ossify places two Tainted Jades on the first chosen deck top')
  assertEqual(ossifyPlayers[1]!.deck.filter(cardId => cardId === 'tainted_jade').length, 1,
    'Ossify places one Tainted Jade on the second chosen deck top')
  assertEqual(ossify.nemesis.strikeDeck.length, 3, 'Ossify consumes three supply Jades')

  const verdigraLow = freshGame()
  verdigraLow.nemesis.playArea = [playAreaCard('verdigra', 'minion', { lifeTokens: 8 })]
  startNemesisTurn(verdigraLow)
  const verdigraTarget = verdigraLow.players[0]!
  driveNemesisTurn(verdigraLow, decision => {
    assert(decision.kind === 'select_player_target', 'Verdigra chooses a player to damage')
    return choosePlayer(verdigraTarget.id)
  })
  assertEqual(verdigraTarget.hp, 7, 'Verdigra deals 3 damage to the chosen player')
  assertEqual(trackToken(verdigraLow)?.regionId, 'b2', 'Verdigra with 8 life advances the track')

  const verdigraHigh = freshGame()
  verdigraHigh.nemesis.playArea = [playAreaCard('verdigra', 'minion', { lifeTokens: 9 })]
  startNemesisTurn(verdigraHigh)
  driveNemesisTurn(verdigraHigh, decision => {
    assert(decision.kind === 'select_player_target', 'Verdigra chooses a player to damage')
    return choosePlayer(verdigraHigh.players[0]!.id)
  })
  assertEqual(trackToken(verdigraHigh)?.regionId, 'b1', 'Verdigra with 9 life does not advance the track')

  const glittering = freshGame()
  const glitteringPlayer = glittering.players[0]!
  glitteringPlayer.hand = ['crystal', 'crystal', 'crystal', 'crystal', 'crystal']
  glitteringPlayer.handInstanceIds = undefined
  glittering.nemesis.playArea = [playAreaCard('glittering_doom', 'power', { powerTokens: 1 })]
  startNemesisTurn(glittering)
  driveNemesisTurn(glittering, decision => {
    if (decision.kind === 'select_player_target') return choosePlayer(glitteringPlayer.id)
    assert(decision.kind === 'select_cards', `Unexpected Glittering Doom decision ${decision.kind}`)
    return { kind: 'select_cards', choices: decision.candidates.slice(0, 3) }
  })
  assertEqual(glitteringPlayer.hand.filter(cardId => cardId === 'crystal').length, 2,
    'Glittering Doom makes the chosen player discard three cards from hand')
  assertEqual(glitteringPlayer.hand.filter(cardId => cardId === 'tainted_jade').length, 3,
    'Glittering Doom puts three Tainted Jades into that player’s hand')
  assertEqual(glittering.nemesis.strikeDeck.length, 3, 'Glittering Doom consumes three supply Jades')

  const petrifyGravehold = freshGame()
  startNemesisTurn(petrifyGravehold, 'petrify')
  driveNemesisTurn(petrifyGravehold, decision => {
    assert(decision.kind === 'choose_one', 'Petrify asks the players to choose an effect')
    return chooseOne('gravehold_damage')
  })
  assertEqual(petrifyGravehold.gravehold.hp, 22, 'Petrify can deal 8 damage to Gravehold')
  assertEqual(trackToken(petrifyGravehold)?.regionId, 'b1', 'The Gravehold branch does not advance the track')

  const petrifyTrack = freshGame()
  startNemesisTurn(petrifyTrack, 'petrify')
  driveNemesisTurn(petrifyTrack, decision => {
    assert(decision.kind === 'choose_one', 'Petrify asks the players to choose an effect')
    return chooseOne('advance_track')
  })
  assertEqual(trackToken(petrifyTrack)?.regionId, 'b3', 'Petrify can advance the track twice')
  assertEqual(petrifyTrack.gravehold.hp, 23, 'The space 3 effect resolves during Petrify’s advances')

  const slag = freshGame()
  slag.nemesis.playArea = [playAreaCard('slag_horror', 'minion', { lifeTokens: 18 })]
  startNemesisTurn(slag)
  const slagTarget = slag.players[1]!
  driveNemesisTurn(slag, decision => {
    assert(decision.kind === 'select_player_target', 'Slag Horror chooses any player')
    return choosePlayer(slagTarget.id)
  })
  assertEqual(slagTarget.discard.filter(cardId => cardId === 'tainted_jade').length, 2,
    'Slag Horror gives the chosen player two Tainted Jades')
  assertEqual(slag.nemesis.strikeDeck.length, 4, 'Slag Horror consumes two supply Jades')
  assertEqual(trackToken(slag)?.regionId, 'b2', 'Slag Horror advances the Tainted Track')
}

testRegistrationAndSetup()
testTrackStartOfTurn()
testTrackSpaceEffects()
testUnleash()
testTaintedJadeCard()
testNemesisCards()

console.log('S1 Blight Lord tests passed')
