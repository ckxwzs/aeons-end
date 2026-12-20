import { ALL_MARKET_CARDS, createMultiPlayerScenario, createTwoPlayerScenario, getCard } from '../data'
import {
  activatePreppedSpellAction, castSpell, createGame, gainCard, getPreppedCardActions,
  playCard, prepSpell, resolveCardEffects, resolveEffects, resolvePendingDecision,
} from '../engine'
import type { GameState, PreppedSpellChoice } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function gameWithTwoPlayers(): GameState {
  return createGame(createTwoPlayerScenario(['brama', 'phaedraxa']))
}

function setMainPhase(game: GameState, playerId: string): void {
  game.currentTurn = playerId
  game.currentPhase = 'main'
}

function prepareSpell(
  game: GameState, playerId: string, cardId: string, breachIndex?: number,
): PreppedSpellChoice {
  const player = game.players.find(candidate => candidate.id === playerId)!
  const breach = breachIndex === undefined
    ? player.breaches.find(candidate => candidate.present !== false)!
    : player.breaches.find(candidate => candidate.index === breachIndex)!
  breach.opened = true
  breach.damageBonus = 0
  breach.prepSpells.push(cardId)
  breach.preppedThisTurn ??= []
  breach.preppedThisTurn.push(false)
  breach.preppedSpellFaceDown ??= []
  breach.preppedSpellFaceDown.push(false)
  return {
    playerId,
    breachIndex: breach.index,
    spellIndex: breach.prepSpells.length - 1,
    cardId,
    cardName: getCard(cardId).name,
  }
}

function addMinion(game: GameState, placedAt: number, life: number): void {
  game.nemesis.playArea.push({
    cardId: 'needlemaw', cardType: 'minion', placedAt, instanceId: `needlemaw:${placedAt}`,
    lifeTokens: life,
  })
}

function answerDamageTarget(game: GameState, match: (target: { kind: string; id: string }) => boolean): void {
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_damage_target', 'A damage target decision is pending')
  const target = decision.targets.find(candidate => match(candidate))
  assert(target, 'The expected damage target is available')
  resolvePendingDecision(game, decision.id, { kind: 'select_damage_target', target })
}

function answerPreppedSpell(game: GameState, match: (choice: PreppedSpellChoice) => boolean): PreppedSpellChoice {
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_prepped_spell', 'A prepped spell choice is pending')
  const choice = decision.candidates.find(candidate => match(candidate))
  assert(choice, 'The expected prepped spell is a candidate')
  resolvePendingDecision(game, decision.id, { kind: 'select_prepped_spell', choice })
  return choice
}

function testMarketExpansionCardsAreRegisteredWithTheirSets(): void {
  const expected: Array<[string, 'gem' | 'relic' | 'spell', number, string]> = [
    ['banishing_topaz', 'gem', 5, 'wave1_depths'],
    ['transmogrifier', 'relic', 4, 'wave1_depths'],
    ['vim_dynamo', 'relic', 4, 'wave1_depths'],
    ['combustion', 'spell', 5, 'wave1_depths'],
    ['devouring_shadow', 'spell', 6, 'wave1_depths'],
    ['disintegrating_scythe', 'spell', 7, 'wave1_depths'],
    ['monstrous_inferno', 'spell', 8, 'wave1_depths'],
    ['void_bond', 'spell', 4, 'wave1_depths'],
    ['leeching_agate', 'gem', 3, 'wave1_nameless'],
    ['molten_hammer', 'relic', 5, 'wave1_nameless'],
    ['temporal_helix', 'relic', 7, 'wave1_nameless'],
    ['blaze', 'spell', 4, 'wave1_nameless'],
    ['radiance', 'spell', 8, 'wave1_nameless'],
    ['sages_brand', 'spell', 7, 'wave1_nameless'],
    ['scrying_bolt', 'spell', 6, 'wave1_nameless'],
  ]
  for (const [cardId, type, cost, set] of expected) {
    assert(ALL_MARKET_CARDS[cardId], `${cardId} is in the Supply catalog`)
    const card = getCard(cardId)
    assertEqual(card.type, type, `${cardId} has its printed type`)
    assertEqual(card.cost, cost, `${cardId} has its printed cost`)
    assertEqual(card.set, set, `${cardId} belongs to its expansion set`)
  }
  assert(getCard('monstrous_inferno').dualBreach === true, 'Monstrous Inferno is a dual-breach spell')
  assert(getCard('sages_brand').dualBreach === true, "Sage's Brand is a dual-breach spell")
  assertEqual(getCard('sages_brand').drawPhaseExtraDraw, 1, "Sage's Brand draws an extra card while prepped")
  const combustion = getCard('combustion')
  const combustionCast = combustion.effects?.find(block => block.trigger.kind === 'on_cast')
  const secondHit = combustionCast?.effects[1]
  assert(secondHit?.kind === 'deal_damage' && secondHit.excludeLastDamageTarget === true,
    'Combustion declares its second hit as targeting a different enemy')
}

function testBanishingTopazPlacesAHandCardAndGainsBonusAether(): void {
  const game = gameWithTwoPlayers()
  const player = game.players[0]!
  setMainPhase(game, player.id)
  player.hand = ['banishing_topaz', 'crystal', 'spark']
  player.bonusAether = 0

  playCard(game, player.id, 'banishing_topaz')
  assertEqual(player.bonusAether, 2, 'Banishing Topaz grants its base 2 Aether')
  let decision = game.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Banishing Topaz asks whether to place a hand card on top of the deck')
  resolvePendingDecision(game, decision.id, { kind: 'choose_optional', accepted: true })
  decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Banishing Topaz asks for the card to place on top of the deck')
  const crystal = decision.candidates.find(candidate => candidate.cardId === 'crystal')!
  resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [crystal] })
  assertEqual(player.deck[0], 'crystal', 'The selected hand card is placed on top of the deck')
  assertEqual(player.bonusAether, 4, 'Placing a card grants the additional 2 Aether')
  assertEqual(game.pendingDecision, null, 'Banishing Topaz finishes after the placement')

  const emptyHandGame = gameWithTwoPlayers()
  const emptyPlayer = emptyHandGame.players[0]!
  setMainPhase(emptyHandGame, emptyPlayer.id)
  emptyPlayer.hand = ['banishing_topaz']
  emptyPlayer.bonusAether = 0
  playCard(emptyHandGame, emptyPlayer.id, 'banishing_topaz')
  assertEqual(emptyPlayer.bonusAether, 2, 'Banishing Topaz only grants 2 Aether when hand is empty')
  assertEqual(emptyHandGame.pendingDecision, null, 'The optional placement is skipped with no hand card')
}

function testTransmogrifierDestroysAHandCardAndGainsAnAffordableSupplyCard(): void {
  const game = gameWithTwoPlayers()
  const player = game.players[0]!
  setMainPhase(game, player.id)
  player.hand = ['transmogrifier', 'jade', 'crystal']
  player.discard = []

  playCard(game, player.id, 'transmogrifier')
  let decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Transmogrifier asks for a card in hand to destroy')
  const jade = decision.candidates.find(candidate => candidate.cardId === 'jade')!
  resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [jade] })
  assert(player.destroyedCards.includes('jade'), 'The chosen hand card is destroyed')
  assertEqual(player.discard.length, 0, 'Nothing enters the discard pile for this card yet')
  decision = game.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Transmogrifier offers to gain a supply card')
  resolvePendingDecision(game, decision.id, { kind: 'choose_optional', accepted: true })
  decision = game.pendingDecision
  assert(decision?.kind === 'select_market_pile', 'Transmogrifier offers affordable supply piles')
  const affordable = decision.candidates.filter(candidate => getCard(candidate.cardId).cost <= 5)
  assertEqual(decision.candidates.length, affordable.length,
    'Transmogrifier only offers piles costing up to 3 more than the destroyed card')
  const choice = decision.candidates.find(candidate => candidate.cardId === 'diamond_cluster') ?? decision.candidates[0]!
  const pileIndex = choice.pileIndex
  const remaining = game.market.piles[pileIndex]!.remaining
  resolvePendingDecision(game, decision.id, { kind: 'select_market_pile', choice })
  assertEqual(game.market.piles[pileIndex]!.remaining, remaining - 1, 'The gained supply pile loses one card')
  assertEqual(player.discard[0], choice.cardId, 'The gained card enters the discard pile')
}

function testVimDynamoBothModesAndSamePlayerLifeCharge(): void {
  const drawGame = gameWithTwoPlayers()
  const [drawUser, drawAlly] = drawGame.players
  setMainPhase(drawGame, drawUser!.id)
  drawUser!.hand = ['vim_dynamo']
  drawUser!.hp = 10
  drawAlly!.hand = []
  drawAlly!.deck = ['crystal', 'spark', 'jade']
  playCard(drawGame, drawUser!.id, 'vim_dynamo')
  let decision = drawGame.pendingDecision
  assert(decision?.kind === 'choose_one', 'Vim Dynamo offers its two modes')
  resolvePendingDecision(drawGame, decision.id, { kind: 'choose_one', optionId: 'draw' })
  decision = drawGame.pendingDecision
  assert(decision?.kind === 'select_player_target', 'Vim Dynamo lets the players choose who draws')
  resolvePendingDecision(drawGame, decision.id, {
    kind: 'select_player_target', target: { kind: 'player', playerId: drawAlly!.id },
  })
  assertEqual(drawUser!.hp, 9, 'The Vim Dynamo user suffers 1 damage')
  assertEqual(drawAlly!.hand.length, 2, 'The chosen player draws two cards')
  assert(drawUser!.playedThisTurn.includes('vim_dynamo'), 'Vim Dynamo stays in play when its first mode is used')

  const lifeGame = gameWithTwoPlayers()
  const [lifeUser, lifeAlly] = lifeGame.players
  setMainPhase(lifeGame, lifeUser!.id)
  lifeUser!.hand = ['vim_dynamo']
  lifeUser!.hp = 5
  lifeUser!.charge = 1
  lifeAlly!.hp = 8
  lifeAlly!.charge = 0
  playCard(lifeGame, lifeUser!.id, 'vim_dynamo')
  decision = lifeGame.pendingDecision
  assert(decision?.kind === 'choose_one', 'Vim Dynamo offers its two modes')
  resolvePendingDecision(lifeGame, decision.id, { kind: 'choose_one', optionId: 'life_charge' })
  decision = lifeGame.pendingDecision
  assert(decision?.kind === 'select_life_target', 'Vim Dynamo asks which player gains life')
  resolvePendingDecision(lifeGame, decision.id, {
    kind: 'select_life_target', target: { kind: 'player', playerId: lifeAlly!.id },
  })
  assert(lifeUser!.destroyedCards.includes('vim_dynamo'), 'The second mode destroys Vim Dynamo')
  assert(!lifeUser!.playedThisTurn.includes('vim_dynamo'), 'Destroyed Vim Dynamo leaves the played area')
  assertEqual(lifeAlly!.hp, 10, 'The chosen player gains 2 life')
  assertEqual(lifeAlly!.charge, 1, 'The same chosen player gains 1 charge')
  assertEqual(lifeUser!.hp, 5, 'The Vim Dynamo user does not gain the life')
  assertEqual(lifeUser!.charge, 1, 'The Vim Dynamo user does not gain the charge')
}

function testCombustionDealsTwoDamageToAMinionAndDeclaresTheDifferentSecondHit(): void {
  const game = gameWithTwoPlayers()
  const player = game.players[0]!
  setMainPhase(game, player.id)
  addMinion(game, 101, 10)
  addMinion(game, 102, 10)
  const secondBreach = player.breaches.find(breach => breach.present !== false && breach.index === 2)!
  const combat = prepareSpell(game, player.id, 'combustion', secondBreach.index)
  const beforeNemesis = game.nemesis.hp
  castSpell(game, player.id, combat.breachIndex, combat.spellIndex)
  answerDamageTarget(game, target => target.kind === 'minion' && target.id === 'minion:101')
  assertEqual(game.nemesis.playArea.find(card => card.placedAt === 101)?.lifeTokens, 8,
    'Combustion deals 2 damage to the chosen minion')
  answerDamageTarget(game, target => target.kind === 'nemesis')
  assertEqual(game.nemesis.hp, beforeNemesis - 2, 'The second hit deals 2 damage to the Nemesis')
  assertEqual(game.pendingDecision, null, 'Combustion finishes its two damage instances')
}

function testDevouringShadowDestroysInHandOncePerTurnWhilePrepped(): void {
  const game = gameWithTwoPlayers()
  const player = game.players[0]!
  setMainPhase(game, player.id)
  const shadow = prepareSpell(game, player.id, 'devouring_shadow')
  player.hand = []
  assert(!getPreppedCardActions(game, player.id).some(action => action.cardId === 'devouring_shadow'),
    'Devouring Shadow has no main-phase action without a hand card')
  player.hand = ['crystal', 'spark']
  const action = getPreppedCardActions(game, player.id)
    .find(candidate => candidate.cardId === 'devouring_shadow')
  assert(action && action.kind === 'activate_effect', 'Devouring Shadow exposes its main-phase action')
  activatePreppedSpellAction(game, player.id, action.breachIndex, action.spellIndex)
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Devouring Shadow asks for a card in hand to destroy')
  const crystal = decision.candidates.find(candidate => candidate.cardId === 'crystal')!
  resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [crystal] })
  assert(player.destroyedCards.includes('crystal'), 'The chosen hand card is destroyed')
  assertEqual(player.hand.join(','), 'spark', 'The remaining hand card stays in hand')
  assert(!getPreppedCardActions(game, player.id).some(action => action.cardId === 'devouring_shadow'),
    'Devouring Shadow main-phase action is once per turn')

  const beforeNemesis = game.nemesis.hp
  castSpell(game, player.id, shadow.breachIndex, shadow.spellIndex)
  assertEqual(game.nemesis.hp, beforeNemesis - 3, 'Devouring Shadow deals 3 damage when cast')
}

function testDisintegratingScytheDestroysOrPlacesItselfOnAnyDiscardPile(): void {
  const destroyGame = gameWithTwoPlayers()
  const destroyUser = destroyGame.players[0]!
  setMainPhase(destroyGame, destroyUser.id)
  destroyUser.hp = 10
  const scythe = prepareSpell(destroyGame, destroyUser.id, 'disintegrating_scythe')
  const beforeNemesis = destroyGame.nemesis.hp
  castSpell(destroyGame, destroyUser.id, scythe.breachIndex, scythe.spellIndex)
  assertEqual(destroyGame.nemesis.hp, beforeNemesis - 8, 'Disintegrating Scythe deals 8 damage')
  assertEqual(destroyUser.hp, 9, 'Disintegrating Scythe makes its caster suffer 1 damage')
  let decision = destroyGame.pendingDecision
  assert(decision?.kind === 'choose_one' && decision.options.some(option => option.id === 'destroy'),
    'Disintegrating Scythe offers to destroy itself')
  resolvePendingDecision(destroyGame, decision.id, { kind: 'choose_one', optionId: 'destroy' })
  assert(destroyUser.destroyedCards.includes('disintegrating_scythe'), 'Disintegrating Scythe is destroyed')
  assert(!destroyUser.discard.includes('disintegrating_scythe'), 'Destroyed Scythe does not remain in discard')
  assertEqual(destroyGame.pendingDecision, null, 'The chosen destination finishes the cast')

  const placeGame = gameWithTwoPlayers()
  const [placeUser, placeAlly] = placeGame.players
  setMainPhase(placeGame, placeUser!.id)
  placeUser!.discard = []
  placeAlly!.discard = ['crystal']
  const placedScythe = prepareSpell(placeGame, placeUser!.id, 'disintegrating_scythe')
  castSpell(placeGame, placeUser!.id, placedScythe.breachIndex, placedScythe.spellIndex)
  decision = placeGame.pendingDecision
  assert(decision?.kind === 'choose_one' && decision.options.some(option => option.id === 'discard_top'),
    'Disintegrating Scythe offers to return to a discard pile top')
  resolvePendingDecision(placeGame, decision.id, { kind: 'choose_one', optionId: 'discard_top' })
  decision = placeGame.pendingDecision
  assert(decision?.kind === 'select_player_target', 'Disintegrating Scythe asks which player receives the card')
  resolvePendingDecision(placeGame, decision.id, {
    kind: 'select_player_target', target: { kind: 'player', playerId: placeAlly!.id },
  })
  assertEqual(placeAlly!.discard[0], 'disintegrating_scythe', 'The Scythe is placed on top of the chosen discard pile')
  assert(!placeUser!.discard.includes('disintegrating_scythe'), 'The Scythe leaves its owner discard pile')
  assertEqual(placeGame.pendingDecision, null, 'The placement finishes the cast')
}

function testMonstrousInfernoDividesSevenDamageAndIsDualBreach(): void {
  const game = gameWithTwoPlayers()
  const player = game.players[0]!
  setMainPhase(game, player.id)
  addMinion(game, 201, 10)
  resolveCardEffects(game, player.id, 'monstrous_inferno', { kind: 'on_cast' })
  const decision = game.pendingDecision
  assert(decision?.kind === 'allocate_divided_damage' && decision.total === 7,
    'Monstrous Inferno creates one pool of 7 damage')
  resolvePendingDecision(game, decision.id, { kind: 'allocate_divided_damage', action: 'confirm' })
  const minion = game.nemesis.playArea.find(card => card.placedAt === 201)
  const totalApplied = (10 - (minion?.lifeTokens ?? 0)) + (game.nemesis.maxHp - game.nemesis.hp)
  assertEqual(totalApplied, 7, 'Monstrous Inferno divides all 7 damage among the Nemesis and Minions')

  const singleGame = gameWithTwoPlayers()
  const singlePlayer = singleGame.players[0]!
  setMainPhase(singleGame, singlePlayer.id)
  const before = singleGame.nemesis.hp
  resolveCardEffects(singleGame, singlePlayer.id, 'monstrous_inferno', { kind: 'on_cast' })
  assertEqual(singleGame.nemesis.hp, before - 7, 'Monstrous Inferno deals 7 damage to the sole target')
}

function testVoidBondCastsAnAllyPreppedSpellAndSkipsWithoutOne(): void {
  const game = gameWithTwoPlayers()
  const [caster, ally] = game.players
  setMainPhase(game, caster!.id)
  const bond = prepareSpell(game, caster!.id, 'void_bond')
  const allySpark = prepareSpell(game, ally!.id, 'spark')
  const before = game.nemesis.hp
  castSpell(game, caster!.id, bond.breachIndex, bond.spellIndex)
  assertEqual(game.nemesis.hp, before - 3, 'Void Bond deals 3 damage')
  let decision = game.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Void Bond offers to cast a prepped spell')
  resolvePendingDecision(game, decision.id, { kind: 'choose_optional', accepted: true })
  answerPreppedSpell(game, choice => choice.playerId === ally!.id && choice.cardId === 'spark')
  assertEqual(game.nemesis.hp, before - 4, 'Void Bond casts the ally Spell for its damage')
  assert(!ally!.breaches.find(breach => breach.index === allySpark.breachIndex)!.prepSpells.includes('spark'),
    'The normally cast ally Spell is discarded from its Breach')
  assert(ally!.discard.includes('spark'), 'The ally Spell reaches the owner discard pile')

  const skipGame = gameWithTwoPlayers()
  const skipCaster = skipGame.players[0]!
  setMainPhase(skipGame, skipCaster.id)
  const loneBond = prepareSpell(skipGame, skipCaster.id, 'void_bond')
  castSpell(skipGame, skipCaster.id, loneBond.breachIndex, loneBond.spellIndex)
  assertEqual(skipGame.pendingDecision, null, 'Void Bond does not offer an unavailable spell cast')
}

function testLeechingAgateGrantsChargeOnGainAndAetherOnPlay(): void {
  const game = gameWithTwoPlayers()
  const player = game.players[0]!
  setMainPhase(game, player.id)
  player.charge = 0
  player.bonusAether = 0
  gainCard(game, player.id, 'leeching_agate')
  assertEqual(player.charge, 1, 'Gaining Leeching Agate grants 1 charge')
  assert(player.discard.includes('leeching_agate'), 'The gained Agate enters the discard pile')
  player.hand = ['leeching_agate']
  playCard(game, player.id, 'leeching_agate')
  assertEqual(player.bonusAether, 2, 'Playing Leeching Agate grants 2 Aether')
}

function testMoltenHammerDestroysFromHandOrAnyDiscardTop(): void {
  const handGame = gameWithTwoPlayers()
  const [handUser, handAlly] = handGame.players
  setMainPhase(handGame, handUser!.id)
  handUser!.hand = ['molten_hammer', 'crystal', 'spark']
  handUser!.charge = 0
  handUser!.discard = []
  handAlly!.discard = []
  playCard(handGame, handUser!.id, 'molten_hammer')
  assertEqual(handUser!.charge, 1, 'Molten Hammer grants 1 charge')
  let decision = handGame.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Molten Hammer offers its optional destroy')
  resolvePendingDecision(handGame, decision.id, { kind: 'choose_optional', accepted: true })
  decision = handGame.pendingDecision
  assert(decision?.kind === 'choose_one' && decision.options.some(option => option.id === 'hand'),
    'Molten Hammer offers the hand source')
  resolvePendingDecision(handGame, decision.id, { kind: 'choose_one', optionId: 'hand' })
  decision = handGame.pendingDecision
  assert(decision?.kind === 'select_cards', 'Molten Hammer asks for a hand card to destroy')
  const spark = decision.candidates.find(candidate => candidate.cardId === 'spark')!
  resolvePendingDecision(handGame, decision.id, { kind: 'select_cards', choices: [spark] })
  assert(handUser!.destroyedCards.includes('spark'), 'Molten Hammer destroys the chosen hand card')

  const discardGame = gameWithTwoPlayers()
  const [discardUser, discardAlly] = discardGame.players
  setMainPhase(discardGame, discardUser!.id)
  discardUser!.hand = ['molten_hammer']
  discardUser!.discard = ['moonstone_shard']
  discardAlly!.discard = ['jade', 'crystal']
  playCard(discardGame, discardUser!.id, 'molten_hammer')
  decision = discardGame.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Molten Hammer offers its optional destroy')
  resolvePendingDecision(discardGame, decision.id, { kind: 'choose_optional', accepted: true })
  decision = discardGame.pendingDecision
  assert(decision?.kind === 'choose_one', 'Molten Hammer offers the discard-top source')
  resolvePendingDecision(discardGame, decision.id, { kind: 'choose_one', optionId: 'discard_top' })
  decision = discardGame.pendingDecision
  assert(decision?.kind === 'select_player_target', 'Molten Hammer asks whose discard pile to destroy from')
  resolvePendingDecision(discardGame, decision.id, {
    kind: 'select_player_target', target: { kind: 'player', playerId: discardAlly!.id },
  })
  decision = discardGame.pendingDecision
  assert(decision?.kind === 'select_cards' && decision.candidates.length === 1 &&
    decision.candidates[0]!.cardId === 'jade' && decision.candidates[0]!.index === 0,
    'Only the top card of the chosen discard pile is offered')
  resolvePendingDecision(discardGame, decision.id, {
    kind: 'select_cards', choices: [decision.candidates[0]!],
  })
  assert(discardAlly!.destroyedCards.includes('jade'), 'The top card of the chosen discard pile is destroyed')
  assertEqual(discardAlly!.discard.join(','), 'crystal', 'Cards beneath the top card remain in the discard pile')

  const skipGame = gameWithTwoPlayers()
  const [skipUser, skipAlly] = skipGame.players
  setMainPhase(skipGame, skipUser!.id)
  skipUser!.hand = ['molten_hammer']
  skipUser!.discard = []
  skipAlly!.discard = []
  playCard(skipGame, skipUser!.id, 'molten_hammer')
  assertEqual(skipUser!.charge, 1, 'Molten Hammer still grants charge when there is nothing to destroy')
  assertEqual(skipGame.pendingDecision, null, 'Molten Hammer skips its optional destroy when no card is available')
}

function testTemporalHelixCastsAPreppedSpellWithoutDiscardingIt(): void {
  const game = gameWithTwoPlayers()
  const [caster, ally] = game.players
  setMainPhase(game, caster!.id)
  caster!.hand = ['temporal_helix']
  const allySpark = prepareSpell(game, ally!.id, 'spark')
  const before = game.nemesis.hp
  playCard(game, caster!.id, 'temporal_helix')
  answerPreppedSpell(game, choice => choice.playerId === ally!.id && choice.cardId === 'spark')
  assertEqual(game.nemesis.hp, before - 1, 'Temporal Helix casts the chosen prepped Spell')
  assert(ally!.breaches.find(breach => breach.index === allySpark.breachIndex)!.prepSpells.includes('spark'),
    'The spell cast by Temporal Helix remains prepped')
  assert(!ally!.discard.includes('spark'), 'The spell cast by Temporal Helix is not discarded')
}

function testBlazeGainPlacementAndCasterEntityCounting(): void {
  const gainGame = gameWithTwoPlayers()
  const [gainer, ally] = gainGame.players
  gainer!.discard = []
  ally!.discard = ['crystal']
  gainCard(gainGame, gainer!.id, 'blaze')
  let decision = gainGame.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Blaze offers to move itself to a discard pile top when gained')
  resolvePendingDecision(gainGame, decision.id, { kind: 'choose_optional', accepted: true })
  decision = gainGame.pendingDecision
  assert(decision?.kind === 'select_player_target', 'Blaze lets the player choose whose discard pile receives it')
  resolvePendingDecision(gainGame, decision.id, {
    kind: 'select_player_target', target: { kind: 'player', playerId: ally!.id },
  })
  assertEqual(ally!.discard[0], 'blaze', 'The gained Blaze is placed on top of the chosen discard pile')
  assert(!gainer!.discard.includes('blaze'), 'Blaze leaves the gaining player discard pile')

  const castCountGame = gameWithTwoPlayers()
  const counter = castCountGame.players[0]!
  setMainPhase(castCountGame, counter.id)
  const counterBreaches = counter.breaches.filter(breach => breach.present !== false)
  const first = prepareSpell(castCountGame, counter.id, 'blaze', counterBreaches[0]!.index)
  const beforeCasts = castCountGame.nemesis.hp
  castSpell(castCountGame, counter.id, first.breachIndex, first.spellIndex)
  assertEqual(counter.cardCastCountsThisTurn?.blaze, 1, 'The first Blaze cast is counted for the caster')
  assertEqual(castCountGame.nemesis.hp, beforeCasts - 2, 'The first Blaze deals 2 damage')
  const second = prepareSpell(castCountGame, counter.id, 'blaze', counterBreaches[1]!.index)
  castSpell(castCountGame, counter.id, second.breachIndex, second.spellIndex)
  assertEqual(castCountGame.nemesis.hp, beforeCasts - 5,
    'The second Blaze deals 2 plus 1 for the earlier Blaze cast this turn')

  const preppedGame = gameWithTwoPlayers()
  const prepper = preppedGame.players[0]!
  setMainPhase(preppedGame, prepper.id)
  const prepperBreaches = prepper.breaches.filter(breach => breach.present !== false)
  const firstPrepped = prepareSpell(preppedGame, prepper.id, 'blaze', prepperBreaches[0]!.index)
  prepareSpell(preppedGame, prepper.id, 'blaze', prepperBreaches[1]!.index)
  const beforePrepped = preppedGame.nemesis.hp
  castSpell(preppedGame, prepper.id, firstPrepped.breachIndex, firstPrepped.spellIndex)
  assertEqual(preppedGame.nemesis.hp, beforePrepped - 3,
    'Blaze deals 1 additional damage for each other Blaze still prepped')

  const helixGame = gameWithTwoPlayers()
  const [helixUser, blazeOwner] = helixGame.players
  setMainPhase(helixGame, helixUser!.id)
  helixUser!.hand = ['temporal_helix']
  const ownerBreaches = blazeOwner!.breaches.filter(breach => breach.present !== false)
  const ownerBlazeOne = prepareSpell(helixGame, blazeOwner!.id, 'blaze', ownerBreaches[0]!.index)
  prepareSpell(helixGame, blazeOwner!.id, 'blaze', ownerBreaches[1]!.index)
  const beforeHelix = helixGame.nemesis.hp
  playCard(helixGame, helixUser!.id, 'temporal_helix')
  answerPreppedSpell(helixGame, choice => choice.playerId === blazeOwner!.id && choice.breachIndex === ownerBlazeOne.breachIndex)
  assertEqual(helixGame.nemesis.hp, beforeHelix - 2,
    'Blaze counts the actual caster prepped Blazes and earlier casts, not the spell owner')
  assertEqual(helixUser!.cardCastCountsThisTurn?.blaze, 1, 'Blaze cast by Temporal Helix is counted for its actual caster')
  assertEqual(blazeOwner!.cardCastCountsThisTurn?.blaze ?? 0, 0, 'The spell owner is not credited with the cast')
  helixUser!.hand = ['temporal_helix']
  playCard(helixGame, helixUser!.id, 'temporal_helix')
  answerPreppedSpell(helixGame, choice => choice.playerId === blazeOwner!.id)
  assertEqual(helixGame.nemesis.hp, beforeHelix - 5,
    'A later Blaze cast by Temporal Helix counts the earlier cast by the same caster')

  const ownHelixGame = gameWithTwoPlayers()
  const ownUser = ownHelixGame.players[0]!
  setMainPhase(ownHelixGame, ownUser.id)
  ownUser.hand = ['temporal_helix']
  const ownBlaze = prepareSpell(ownHelixGame, ownUser.id, 'blaze', ownUser.breaches.find(breach => breach.present !== false)!.index)
  const beforeOwn = ownHelixGame.nemesis.hp
  playCard(ownHelixGame, ownUser.id, 'temporal_helix')
  answerPreppedSpell(ownHelixGame, choice => choice.breachIndex === ownBlaze.breachIndex && choice.cardId === 'blaze')
  assertEqual(ownHelixGame.nemesis.hp, beforeOwn - 2,
    'A Blaze cast without discarding itself does not count itself as another prepped Blaze')

  const twoOwnGame = gameWithTwoPlayers()
  const twoOwnUser = twoOwnGame.players[0]!
  setMainPhase(twoOwnGame, twoOwnUser.id)
  twoOwnUser.hand = ['temporal_helix']
  const ownPresent = twoOwnUser.breaches.filter(breach => breach.present !== false)
  const ownCastBlaze = prepareSpell(twoOwnGame, twoOwnUser.id, 'blaze', ownPresent[0]!.index)
  prepareSpell(twoOwnGame, twoOwnUser.id, 'blaze', ownPresent[1]!.index)
  const beforeTwoOwn = twoOwnGame.nemesis.hp
  playCard(twoOwnGame, twoOwnUser.id, 'temporal_helix')
  answerPreppedSpell(twoOwnGame, choice => choice.breachIndex === ownCastBlaze.breachIndex && choice.cardId === 'blaze')
  assertEqual(twoOwnGame.nemesis.hp, beforeTwoOwn - 3,
    'The cast Blaze excludes its own physical copy but counts the other prepped Blaze')
}

function testRadianceDealsFiveAndEachAllyDraws(): void {
  const game = gameWithTwoPlayers()
  const [caster, ally] = game.players
  setMainPhase(game, caster!.id)
  caster!.hand = []
  ally!.hand = []
  ally!.deck = ['crystal', 'spark', 'jade']
  const radiance = prepareSpell(game, caster!.id, 'radiance')
  const before = game.nemesis.hp
  castSpell(game, caster!.id, radiance.breachIndex, radiance.spellIndex)
  assertEqual(game.nemesis.hp, before - 5, 'Radiance deals 5 damage')
  assertEqual(ally!.hand.length, 1, 'Each ally draws a card')
  assertEqual(caster!.hand.length, 0, 'The caster does not draw from Radiance')

  const threeGame = createGame(createMultiPlayerScenario(['brama', 'phaedraxa', 'xaxos']))
  const threeCaster = threeGame.players[0]!
  setMainPhase(threeGame, threeCaster.id)
  for (const player of threeGame.players) {
    player.hand = []
    player.deck = ['crystal', 'spark', 'jade']
  }
  const threeRadiance = prepareSpell(threeGame, threeCaster.id, 'radiance')
  castSpell(threeGame, threeCaster.id, threeRadiance.breachIndex, threeRadiance.spellIndex)
  assertEqual(threeGame.players[1]!.hand.length, 1, 'Each ally draws a card in a three-player game')
  assertEqual(threeGame.players[2]!.hand.length, 1, 'Every ally draws a card in a three-player game')
  assertEqual(threeCaster.hand.length, 0, 'The caster still does not draw from Radiance')
}

function testSagesBrandIsDualBreachAndDealsSix(): void {
  const game = gameWithTwoPlayers()
  const player = game.players[0]!
  setMainPhase(game, player.id)
  const brand = getCard('sages_brand')
  assert(brand.dualBreach === true && brand.drawPhaseExtraDraw === 1,
    "Sage's Brand declares dual-breach and an extra draw during the draw phase")
  const before = game.nemesis.hp
  resolveCardEffects(game, player.id, 'sages_brand', { kind: 'on_cast' })
  assertEqual(game.nemesis.hp, before - 6, "Sage's Brand deals 6 damage")
}

function testScryingBoltReordersTheTopTwoNemesisCardsWithChooseOne(): void {
  const game = gameWithTwoPlayers()
  const player = game.players[0]!
  setMainPhase(game, player.id)
  assert(game.nemesis.deck.length >= 2, 'The Nemesis deck has at least two cards')
  const originalTop = game.nemesis.deck.slice(0, 2)
  player.charge = 1
  const bolt = prepareSpell(game, player.id, 'scrying_bolt')
  const before = game.nemesis.hp
  castSpell(game, player.id, bolt.breachIndex, bolt.spellIndex)
  assertEqual(game.nemesis.hp, before - 5, 'Scrying Bolt deals 5 damage')
  let decision = game.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Scrying Bolt offers to lose 1 charge')
  resolvePendingDecision(game, decision.id, { kind: 'choose_optional', accepted: true })
  assertEqual(player.charge, 0, 'Accepting Scrying Bolt loses 1 charge')
  decision = game.pendingDecision
  assert(decision?.kind === 'choose_one' && decision.promptKey === 'engine.wave1.scryingBolt.reorderPrompt',
    'Scrying Bolt asks which revealed card goes on top through choose_one')
  assert(decision.options.some(option => option.cardId === originalTop[0]) &&
    decision.options.some(option => option.cardId === originalTop[1]),
    'Both revealed Nemesis cards are presented as choices')
  const secondOnTop = decision.options.find(option => option.id === 'top-1')!
  resolvePendingDecision(game, decision.id, { kind: 'choose_one', optionId: secondOnTop.id })
  assertEqual(game.nemesis.deck[0], originalTop[1], 'The chosen revealed card is placed on top')
  assertEqual(game.nemesis.deck[1], originalTop[0], 'The other revealed card is placed second')

  const noChargeGame = gameWithTwoPlayers()
  const noChargePlayer = noChargeGame.players[0]!
  setMainPhase(noChargeGame, noChargePlayer.id)
  const noChargeTop = noChargeGame.nemesis.deck.slice(0, 2)
  noChargePlayer.charge = 0
  const noChargeBolt = prepareSpell(noChargeGame, noChargePlayer.id, 'scrying_bolt')
  castSpell(noChargeGame, noChargePlayer.id, noChargeBolt.breachIndex, noChargeBolt.spellIndex)
  assertEqual(noChargeGame.pendingDecision, null, 'Scrying Bolt skips its optional charge loss without charge')
  assertEqual(noChargeGame.nemesis.deck.slice(0, 2).join(','), noChargeTop.join(','),
    'Without charge the Nemesis deck order is unchanged')
}

testMarketExpansionCardsAreRegisteredWithTheirSets()
testBanishingTopazPlacesAHandCardAndGainsBonusAether()
testTransmogrifierDestroysAHandCardAndGainsAnAffordableSupplyCard()
testVimDynamoBothModesAndSamePlayerLifeCharge()
testCombustionDealsTwoDamageToAMinionAndDeclaresTheDifferentSecondHit()
testDevouringShadowDestroysInHandOncePerTurnWhilePrepped()
testDisintegratingScytheDestroysOrPlacesItselfOnAnyDiscardPile()
testMonstrousInfernoDividesSevenDamageAndIsDualBreach()
testVoidBondCastsAnAllyPreppedSpellAndSkipsWithoutOne()
testLeechingAgateGrantsChargeOnGainAndAetherOnPlay()
testMoltenHammerDestroysFromHandOrAnyDiscardTop()
testTemporalHelixCastsAPreppedSpellWithoutDiscardingIt()
testBlazeGainPlacementAndCasterEntityCounting()
testRadianceDealsFiveAndEachAllyDraws()
testSagesBrandIsDualBreachAndDealsSix()
testScryingBoltReordersTheTopTwoNemesisCardsWithChooseOne()

console.log('Market expansion tests passed')
