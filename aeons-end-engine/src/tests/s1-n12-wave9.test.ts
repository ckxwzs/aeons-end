import {
  advanceNemesisTurn,
  buySpecificPileCard,
  canPlaceNemesisSubBoardToken,
  castSpell,
  createGame,
  damageNemesis,
  getNemesisCardInstanceZone,
  getSpendableAether,
  getPlayerCardInstanceZone,
  isNemesisVulnerable,
  placeNemesisSubBoardToken,
  prepSpell,
  resolvePendingDecision,
} from '../engine'
import { addSubBoardToken } from '../engine/sub-board'
import { createMultiPlayerScenario, createTwoPlayerScenario, getCard } from '../data'
import type { GameState, NemesisCardDef, NemesisCardInPlay, PendingDecision, PendingDecisionAnswer } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function answer(game: GameState, value: PendingDecisionAnswer): string[] {
  const decision = game.pendingDecision
  assert(decision, 'A pending decision is required')
  return resolvePendingDecision(game, decision.id, value)
}

function resolveSetupChoices(game: GameState): void {
  let guard = 0
  while (game.pendingDecision && guard++ < 10) {
    const decision = game.pendingDecision
    if (decision.kind === 'select_setup_supply_replacement') {
      answer(game, { kind: 'select_setup_supply_replacement', choice: { ...decision.candidates[0]! } })
    } else if (decision.kind === 'select_setup_exiled_pile') {
      answer(game, { kind: 'select_setup_exiled_pile', choice: { ...decision.candidates[0]! } })
    } else {
      throw new Error(`Unexpected setup decision: ${decision.kind}`)
    }
  }
}

function openMainPhase(game: GameState, playerId: string): void {
  game.currentTurn = playerId
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
}

let fixturePlacedAt = 700
function nemesisFixture(cardId: string, overrides: Partial<NemesisCardInPlay> = {}): NemesisCardInPlay {
  const cardType: NemesisCardInPlay['cardType'] = cardId === 'adjudicate' || cardId === 'withstand'
    ? 'attack'
    : cardId === 'beyond_time_and_space' || cardId === 'foretold_terrors' || cardId === 'dreaded_rebirth'
      || cardId === 'unbroken_reign' || cardId === 'cruel_majesty' || cardId === 'regeneration'
      ? 'power'
      : 'minion'
  fixturePlacedAt += 1
  return {
    cardId,
    cardType,
    placedAt: fixturePlacedAt,
    instanceId: `${cardId}:fixture:${fixturePlacedAt}`,
    enteredOnNemesisTurn: 0,
    ...(cardType === 'power' && cardId !== 'regeneration' ? { powerTokens: 1 } : {}),
    ...overrides,
  }
}

function castFromHand(
  game: GameState,
  playerId: string,
  cardId: string,
  chooseTarget?: (decision: Extract<PendingDecision, { kind: 'select_damage_target' }>) => void,
): void {
  const player = game.players.find(candidate => candidate.id === playerId)!
  const breach = player.breaches.find(candidate => candidate.index === 4)!
  breach.opened = true
  player.turnEffects.prepSpellLimit = 2
  player.hand = [cardId]
  player.handInstanceIds = undefined
  assert(prepSpell(game, playerId, cardId, breach.index, 0)?.includes('Prepped'),
    `${cardId} should be preppable`)
  castSpell(game, playerId, breach.index, 0)
  if (chooseTarget) {
    const decision = game.pendingDecision
    assert(decision?.kind === 'select_damage_target', 'The cast asks for a damage target')
    chooseTarget(decision)
  }
}

function testOracleSetupAndVortexDeckSizeByPlayerCount(): void {
  const twoPlayer = createGame(createTwoPlayerScenario(['jian', 'brama'], 'oracle_of_filth'))
  assert(twoPlayer.pendingDecision?.kind === 'select_setup_supply_replacement',
    'Oracle setup asks for the first replacement supply pile')
  resolveSetupChoices(twoPlayer)
  const replaced = twoPlayer.market.piles.map(pile => pile.cardId)
  assert(replaced.includes('vortex_blast') && replaced.includes('abyssal_vial'),
    'Oracle setup replaces two supply piles with Vortex Blast and Abyssal Vial')
  assertEqual(replaced.length, 9, 'Oracle keeps the nine supply piles')
  assertEqual(new Set(replaced).size, 9, 'Oracle replaces two distinct supply piles')
  assertEqual(twoPlayer.nemesis.strikeDeck.length, 5, 'Two players start with five Crystals in the Vortex')
  const pupil = twoPlayer.nemesis.playArea.find(card => card.cardId === 'pupil_of_oblivion')
  assertEqual(pupil?.lifeTokens, 2, 'Pupil of Oblivion enters play with 2 life')
  assertEqual(pupil?.instanceId, 'oracle-starting-minion:1', 'Oracle setup preserves the starting Pupil instance')

  const onePlayer = createGame(createMultiPlayerScenario(['jian'], 'oracle_of_filth', 'standard', 11))
  resolveSetupChoices(onePlayer)
  assertEqual(onePlayer.nemesis.strikeDeck.length, 4, 'One player uses four Vortex Crystals')
  const threePlayer = createGame(createMultiPlayerScenario(['jian', 'brama', 'xaxos'], 'oracle_of_filth', 'standard', 12))
  resolveSetupChoices(threePlayer)
  assertEqual(threePlayer.nemesis.strikeDeck.length, 6, 'Three players use six Vortex Crystals')
  const fourPlayer = createGame(createMultiPlayerScenario(['jian', 'brama', 'xaxos', 'adelheim'], 'oracle_of_filth', 'standard', 13))
  resolveSetupChoices(fourPlayer)
  assertEqual(fourPlayer.nemesis.strikeDeck.length, 7, 'Four players use seven Vortex Crystals')
}

function testOracleVortexDamageAndPlacementRules(): void {
  const game = createGame(createTwoPlayerScenario(['stake', 'wolf'], 'oracle_of_filth'))
  resolveSetupChoices(game)
  const player = game.players[0]!
  game.nemesis.playArea = []
  game.nemesis.strikeDeck = ['atomized_ash', 'wave9_crystal']
  game.nemesis.strikeDeckInstanceIds = undefined
  openMainPhase(game, player.id)

  castFromHand(game, player.id, 'wave9_spark')
  assertEqual(game.nemesis.hp, 80, 'Damage to Oracle from a source other than Vortex Blast is reduced to 0')

  castFromHand(game, player.id, 'wave9_spark')
  assertEqual(game.nemesis.hp, 80, 'Repeated non-Vortex-Blast damage still reduces to 0')

  const vortexBefore = getNemesisCardInstanceZone(game, 'strike_deck')
  assert(vortexBefore.cards.length === 2, 'Cast spells from hand do not enter the Vortex')
  castFromHand(game, player.id, 'vortex_blast')
  assertEqual(game.nemesis.hp, 76,
    'Vortex Blast deals 1 plus the total cost of all cards in the Vortex')

  game.nemesis.playArea = [nemesisFixture('pupil_of_oblivion', {
    instanceId: 'pupil-vortex-top', placedAt: 900, lifeTokens: 2, displayRow: 'top',
  })]
  game.nemesis.strikeDeck = ['atomized_ash']
  game.nemesis.strikeDeckInstanceIds = undefined
  castFromHand(game, player.id, 'wave9_spark', decision => {
    const target = decision.targets.find(candidate =>
      candidate.kind === 'minion' && candidate.placedAt === 900)
    assert(target, 'Pupil of Oblivion is a valid spell target')
    answer(game, { kind: 'select_damage_target', target })
  })
  const pupilAfter = game.nemesis.playArea.find(card => card.cardId === 'pupil_of_oblivion')!
  assertEqual(pupilAfter.lifeTokens, 1, 'Pupil of Oblivion cannot be reduced below 1 life')
  const vortexAfter = getNemesisCardInstanceZone(game, 'strike_deck')
  assertEqual(vortexAfter.cards[0], 'wave9_spark',
    'A spell that damages Pupil of Oblivion is placed on top of the Vortex')
}

function testOracleExpungeOrderingFallbackAndIncreasedDifficulty(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'oracle_of_filth'))
  resolveSetupChoices(game)
  game.nemesis.playArea = [nemesisFixture('foretold_terrors', {
    placedAt: 1, instanceId: 'foretold:expunge', powerTokens: 1,
  })]
  game.nemesis.strikeDeck = ['atomized_ash', 'chromia_sphere', 'wave9_crystal', 'spark']
  game.nemesis.strikeDeckInstanceIds = undefined
  game.nemesis.deck = ['bubbling_anachro']
  game.nemesis.deckInstanceIds = undefined
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'

  advanceNemesisTurn(game)
  assertEqual(game.pendingDecision?.kind, 'confirm_nemesis_effect',
    'The Power waits for its main-phase confirmation')
  answer(game, { kind: 'confirm_nemesis_effect', accepted: true })
  advanceNemesisTurn(game)
  assertEqual(game.pendingDecision?.kind, 'select_player_target',
    'Expunge lets the players choose who receives the first Vortex card')
  const starter = game.players[0]!
  answer(game, { kind: 'select_player_target', target: { kind: 'player', playerId: starter.id } })
  assertEqual(game.gravehold.hp, 22,
    'Two missing Vortex cards deal 4 damage to Gravehold each')

  let reordered = 0
  while (game.pendingDecision?.kind === 'select_cards' && game.pendingDecision.reorderable) {
    const decision = game.pendingDecision
    const owner = reordered === 0 ? game.players[0]! : game.players[1]!
    const expectedOrder = [...decision.candidates].reverse()
    answer(game, { kind: 'select_cards', choices: [], order: expectedOrder })
    const deck = getPlayerCardInstanceZone(game, owner.id, 'deck')
    assertEqual(deck.cards.slice(0, expectedOrder.length).join(','),
      expectedOrder.map(choice => choice.cardId).join(','),
      'Each player places the dealt Vortex cards on top of their deck in the chosen order')
    reordered++
  }
  assertEqual(reordered, 2, 'Both Mages order their dealt Vortex cards')

  const increased = createGame(createTwoPlayerScenario(['jian', 'brama'], 'oracle_of_filth', 'increased'))
  resolveSetupChoices(increased)
  increased.nemesis.playArea = [nemesisFixture('pupil_of_oblivion', {
    placedAt: 2, instanceId: 'pupil:increased-expunge', lifeTokens: 13, displayRow: 'top',
  })]
  increased.nemesis.strikeDeck = ['atomized_ash', 'chromia_sphere', 'wave9_crystal', 'spark']
  increased.nemesis.strikeDeckInstanceIds = undefined
  increased.nemesis.deck = ['bubbling_anachro']
  increased.nemesis.deckInstanceIds = undefined
  increased.currentTurn = 'nemesis'
  increased.currentPhase = 'nemesis_main'
  advanceNemesisTurn(increased)
  assertEqual(increased.pendingDecision?.kind, 'confirm_nemesis_effect',
    'Pupil of Oblivion confirms its Persistent at 13 life')
  answer(increased, { kind: 'confirm_nemesis_effect', accepted: true })
  advanceNemesisTurn(increased)
  let guard = 0
  while (guard++ < 20 && increased.pendingDecision && !increased.gameOver) {
    const decision = increased.pendingDecision
    if (decision.kind === 'select_player_target') {
      answer(increased, { kind: 'select_player_target', target: decision.targets[0]! })
    } else if (decision.kind === 'select_cards' && decision.reorderable) {
      answer(increased, { kind: 'select_cards', choices: [], order: [...decision.candidates] })
    } else if (decision.kind === 'choose_one') {
      assert(decision.options.some(option => option.id === 'pupil'),
        'Increased difficulty offers Pupil of Oblivion for the 3-life bonus')
      answer(increased, { kind: 'choose_one', optionId: 'pupil' })
    } else {
      break
    }
  }
  const increasedPupil = increased.nemesis.playArea.find(card => card.cardId === 'pupil_of_oblivion')!
  assertEqual(increasedPupil.lifeTokens, 8,
    'Pupil loses 8 life from its 13-life Persistent, Expunges, then gains 3 life on Increased Difficulty')
}

function testTimelessSetupEndTurnRepeatAndBeyondTime(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_timeless'))
  resolveSetupChoices(game)
  for (const player of game.players) {
    assert(player.discard.includes('curse_of_exhaustion'),
      'Each Mage starts with Curse of Exhaustion in their discard pile')
  }
  assertEqual(getNemesisCardInstanceZone(game, 'strike_discard').cards.length, 8,
    'The Finality pile starts with eight Finalities')
  assertEqual(getNemesisCardInstanceZone(game, 'strike_deck').cards.length, 1,
    'The Exiled pile starts with one card from the most expensive supply pile')
  assertEqual(getCard(getNemesisCardInstanceZone(game, 'strike_deck').cards[0]!).cost,
    Math.max(...game.market.piles.map(pile => getCard(pile.cardId).cost)),
    'The starting Exiled card comes from a most expensive supply pile')

  const repeatGame = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_timeless'))
  resolveSetupChoices(repeatGame)
  repeatGame.nemesis.playArea = []
  repeatGame.nemesis.deck = []
  repeatGame.nemesis.deckInstanceIds = undefined
  repeatGame.nemesis.counters.nemesis = 7
  repeatGame.currentTurn = 'nemesis'
  repeatGame.currentPhase = 'nemesis_main'
  advanceNemesisTurn(repeatGame)
  const finalities = repeatGame.nemesis.playArea.filter(card => card.cardId === 'finality')
  assertEqual(finalities.length, 3,
    'The Timeless repeats the end-of-turn Finality placement until it has two or fewer tokens')
  assertEqual(repeatGame.nemesis.counters.nemesis, 1,
    'Each repeat removes three Nemesis tokens')
  assertEqual(getNemesisCardInstanceZone(repeatGame, 'strike_discard').cards.length, 5,
    'Each placed Finality leaves the Finality pile')
  for (const finality of finalities) {
    assertEqual(finality.lifeTokens, 5, 'Finalities enter play with 5 life')
  }

  const emptyPileGame = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_timeless'))
  resolveSetupChoices(emptyPileGame)
  emptyPileGame.nemesis.playArea = []
  emptyPileGame.nemesis.deck = []
  emptyPileGame.nemesis.deckInstanceIds = undefined
  emptyPileGame.nemesis.strikeDiscard = ['finality']
  emptyPileGame.nemesis.strikeDiscardInstanceIds = undefined
  emptyPileGame.nemesis.counters.nemesis = 3
  emptyPileGame.currentTurn = 'nemesis'
  emptyPileGame.currentPhase = 'nemesis_main'
  advanceNemesisTurn(emptyPileGame)
  assertEqual(emptyPileGame.gravehold.hp, 20,
    'A Finality that cannot be placed deals 10 damage to Gravehold instead')
  assertEqual(emptyPileGame.nemesis.playArea.filter(card => card.cardId === 'finality').length, 1,
    'Only the available Finality enters play')

  assertEqual((getCard('beyond_time_and_space') as NemesisCardDef).power, 3, 'Beyond Time and Space prints POWER 3')
  const beyondGame = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_timeless'))
  resolveSetupChoices(beyondGame)
  beyondGame.nemesis.playArea = []
  beyondGame.nemesis.deck = ['beyond_time_and_space']
  beyondGame.nemesis.deckInstanceIds = undefined
  beyondGame.currentTurn = 'nemesis'
  beyondGame.currentPhase = 'nemesis_main'
  advanceNemesisTurn(beyondGame)
  const draw = beyondGame.pendingDecision
  assert(draw?.kind === 'confirm_nemesis_draw' && draw.cardId === 'beyond_time_and_space',
    'The Nemesis reveals Beyond Time and Space from its deck')
  answer(beyondGame, { kind: 'confirm_nemesis_draw', accepted: true })
  advanceNemesisTurn(beyondGame)
  const beyond = beyondGame.nemesis.playArea.find(card => card.cardId === 'beyond_time_and_space')
  assertEqual(beyond?.powerTokens, 3, 'Beyond Time and Space enters play with three Power tokens')
}

function testTimelessExiledPilePurchaseTriggersGainEffects(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_timeless'))
  resolveSetupChoices(game)
  const player = game.players[0]!
  game.nemesis.strikeDeck = ['atomized_ash']
  game.nemesis.strikeDeckInstanceIds = undefined
  openMainPhase(game, player.id)
  player.bonusAether = 4
  player.pulseTokens = 0
  const message = buySpecificPileCard(game, player.id)
  assert(message?.includes('Exiled pile'), 'Buying from the Exiled pile reports the special pile')
  assertEqual(getSpendableAether(player, 'general'), 0, 'Buying from the Exiled pile costs the printed cost plus 1 Aether')
  assert(player.discard.includes('atomized_ash'), 'The bought card goes to the discard pile')
  assertEqual(player.pulseTokens, 1, 'Gaining a card from the Exiled pile triggers its on-gain effect')
  assertEqual(getNemesisCardInstanceZone(game, 'strike_deck').cards.length, 0, 'The Exiled pile is empty after the purchase')
}

function testTwiceDeadProphetPlayerCountSetupAndConditionalCards(): void {
  const one = createGame(createMultiPlayerScenario(['jian'], 'twice_dead_prophet', 'standard', 21))
  assertEqual(one.nemesis.counters.nemesis, 2, 'Solo Twice-Dead Prophet starts with two tokens')
  const two = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet'))
  assertEqual(two.nemesis.counters.nemesis, 2, 'Two-player Twice-Dead Prophet starts with two tokens')
  const three = createGame(createMultiPlayerScenario(['jian', 'brama', 'xaxos'], 'twice_dead_prophet', 'standard', 22))
  assertEqual(three.nemesis.counters.nemesis, 1, 'Three-player Twice-Dead Prophet starts with one token')
  const four = createGame(createMultiPlayerScenario(['jian', 'brama', 'xaxos', 'adelheim'], 'twice_dead_prophet', 'standard', 23))
  assertEqual(four.nemesis.counters.nemesis, 0, 'Four-player Twice-Dead Prophet starts with zero tokens')

  const rebirth = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet'))
  rebirth.nemesis.playArea = [nemesisFixture('dreaded_rebirth', {
    placedAt: 1, instanceId: 'rebirth:test', powerTokens: 1,
  })]
  rebirth.nemesis.deck = ['deathless_return']
  rebirth.nemesis.deckInstanceIds = undefined
  rebirth.nemesis.hp = 45
  rebirth.currentTurn = 'nemesis'
  rebirth.currentPhase = 'nemesis_main'
  const playerHp = rebirth.players.map(player => player.hp)
  advanceNemesisTurn(rebirth)
  assertEqual(rebirth.pendingDecision?.kind, 'confirm_nemesis_effect',
    'Dreaded Rebirth waits for Power confirmation')
  answer(rebirth, { kind: 'confirm_nemesis_effect', accepted: true })
  advanceNemesisTurn(rebirth)
  assertEqual(rebirth.nemesis.hp, 55, 'Dreaded Rebirth gains 10 life at 50 or less')
  assertEqual(rebirth.gravehold.hp, 27, 'Dreaded Rebirth makes Gravehold suffer 3 damage')
  assertEqual(rebirth.players.map(player => player.hp).join(','), playerHp.join(','),
    'Dreaded Rebirth does not also resolve its Otherwise branch after gaining life')
  assertEqual(rebirth.nemesis.counters.nemesis, 2,
    'Dreaded Rebirth does not also add two Nemesis tokens after gaining life')

  const rebirthHigh = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet'))
  rebirthHigh.nemesis.playArea = [nemesisFixture('dreaded_rebirth', {
    placedAt: 1, instanceId: 'rebirth:high', powerTokens: 1,
  })]
  rebirthHigh.nemesis.deck = ['deathless_return']
  rebirthHigh.nemesis.deckInstanceIds = undefined
  rebirthHigh.nemesis.hp = 60
  rebirthHigh.currentTurn = 'nemesis'
  rebirthHigh.currentPhase = 'nemesis_main'
  advanceNemesisTurn(rebirthHigh)
  answer(rebirthHigh, { kind: 'confirm_nemesis_effect', accepted: true })
  advanceNemesisTurn(rebirthHigh)
  assertEqual(rebirthHigh.pendingDecision?.kind, 'select_player_target',
    'Dreaded Rebirth above 50 asks which player suffers 4 damage')
  answer(rebirthHigh, { kind: 'select_player_target', target: { kind: 'player', playerId: rebirthHigh.players[0]!.id } })
  assertEqual(rebirthHigh.players[0]!.hp, 6, 'The chosen Mage suffers 4 damage')
  assertEqual(rebirthHigh.nemesis.counters.nemesis, 4, 'Twice-Dead Prophet gains two Nemesis tokens')
  assertEqual(rebirthHigh.nemesis.hp, 60, 'High-life Dreaded Rebirth does not gain life')

  const withstand = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet'))
  withstand.nemesis.playArea = []
  withstand.nemesis.deck = ['withstand', 'deathless_return']
  withstand.nemesis.deckInstanceIds = undefined
  withstand.nemesis.hp = 25
  withstand.currentTurn = 'nemesis'
  withstand.currentPhase = 'nemesis_main'
  advanceNemesisTurn(withstand)
  assertEqual(withstand.pendingDecision?.kind, 'confirm_nemesis_draw', 'Withstand is drawn as an Attack')
  answer(withstand, { kind: 'confirm_nemesis_draw', accepted: true })
  advanceNemesisTurn(withstand)
  assertEqual(withstand.nemesis.hp, 40, 'Withstand gains 15 life at 30 or less')
  assertEqual(withstand.gravehold.hp, 30,
    'Withstand does not also deal 8 damage after its life gain raises it above 30')

  const withstandHigh = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet'))
  withstandHigh.nemesis.playArea = []
  withstandHigh.nemesis.deck = ['withstand', 'deathless_return']
  withstandHigh.nemesis.deckInstanceIds = undefined
  withstandHigh.nemesis.hp = 45
  withstandHigh.currentTurn = 'nemesis'
  withstandHigh.currentPhase = 'nemesis_main'
  advanceNemesisTurn(withstandHigh)
  answer(withstandHigh, { kind: 'confirm_nemesis_draw', accepted: true })
  advanceNemesisTurn(withstandHigh)
  assertEqual(withstandHigh.gravehold.hp, 22, 'High-life Withstand makes Gravehold suffer 8 damage')
  assertEqual(withstandHigh.nemesis.hp, 45, 'High-life Withstand does not gain life')
}

function armorTokenCount(game: GameState): number {
  return (game.nemesis.subBoardTokens ?? []).filter(token => token.tokenId === 'nemesis').length
}

function terrorTokenRegion(game: GameState): string | undefined {
  return game.nemesis.subBoardTokens?.find(token => token.tokenId === 'terror')?.regionId
}

function testTerrorIncreasedArmorA3ForcesDestroyInHand(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_terror_in_brass', 'increased'))
  const player = game.players[0]!
  openMainPhase(game, player.id)
  player.hand = ['crystal', 'spark']
  player.handInstanceIds = undefined
  player.bonusAether = 3
  assert(placeNemesisSubBoardToken(game, player.id, 'nemesis', 'a3').length > 0,
    'Increased A3 can be covered for 3 Aether')
  let decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'Increased A3 asks which card in hand to destroy')
  assertEqual(decision.min, 1, 'Increased A3 must destroy a card when the hand is non-empty')
  assertEqual(decision.max, 1, 'Increased A3 destroys exactly one card')
  assertEqual(decision.candidates.length, 2, 'Both hand cards are candidates')
  const rejected = answer(game, { kind: 'select_cards', choices: [] })
  assert(rejected.some(message => message.includes('Choose between 1 and 1')),
    'Increased A3 rejects skipping the destruction')
  decision = game.pendingDecision
  assert(decision?.kind === 'select_cards', 'The increased A3 decision remains pending')
  const chosen = decision.candidates.find(candidate => candidate.cardId === 'spark')
  assert(chosen, 'The Spark is selectable for destruction')
  answer(game, { kind: 'select_cards', choices: [chosen] })
  assertEqual(player.hand.filter(cardId => cardId === 'spark').length, 0, 'The chosen card is destroyed')
  assertEqual(player.hand.length, 1, 'Only the other hand card remains')
  assert(player.destroyedCards.includes('spark'), 'The destroyed card is recorded')
  assertEqual(game.pendingDecision, null, 'Increased A3 finishes after destroying a card')

  const empty = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_terror_in_brass', 'increased'))
  const emptyPlayer = empty.players[0]!
  openMainPhase(empty, emptyPlayer.id)
  emptyPlayer.hand = []
  emptyPlayer.handInstanceIds = []
  emptyPlayer.bonusAether = 3
  placeNemesisSubBoardToken(empty, emptyPlayer.id, 'nemesis', 'a3')
  assertEqual(empty.pendingDecision, null, 'Increased A3 skips cleanly when the hand is empty')
  assert(empty.nemesis.subBoardTokens?.some(token => token.tokenId === 'nemesis' && token.regionId === 'a3'),
    'The Armor token still covers A3 with an empty hand')
}

function testTerrorArmorTrackConditionalCardsAndRegeneration(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_terror_in_brass'))
  assertEqual(armorTokenCount(game), 1, 'The Terror in Brass starts with one Armor Chart token')
  assert(game.nemesis.subBoardTokens?.some(token => token.tokenId === 'nemesis' && token.regionId === 'a1'),
    'The starting token covers Cast any player\'s prepped spell')
  assertEqual(terrorTokenRegion(game), 'w1', 'The Terror in Brass token starts on the Start space')
  assert(game.nemesis.strikeDeck.includes('regeneration'), 'Regeneration starts in the revealed specific deck')

  const player = game.players[0]!
  openMainPhase(game, player.id)
  damageNemesis(game, 5)
  assertEqual(game.nemesis.hp, 98, 'While not vulnerable, damage to The Terror in Brass is reduced to 1')
  player.bonusAether = 12
  assert(placeNemesisSubBoardToken(game, player.id, 'nemesis', 'a2').length > 0, 'A2 can be covered for 3 Aether')
  assertEqual(game.players[1]!.aetherTokens, 1, 'Normal A2 gives an ally 1 Aether token')
  placeNemesisSubBoardToken(game, player.id, 'nemesis', 'a4')
  placeNemesisSubBoardToken(game, player.id, 'nemesis', 'a5')
  placeNemesisSubBoardToken(game, player.id, 'nemesis', 'a3')
  const discardDecision = game.pendingDecision
  assert(discardDecision?.kind === 'select_cards' && discardDecision.candidates[0],
    'Normal A3 makes an ally draw and choose a card to discard')
  answer(game, { kind: 'select_cards', choices: [discardDecision.candidates[0]] })
  assertEqual(armorTokenCount(game), 5, 'Covering all five Armor spaces completes the chart')
  assert(isNemesisVulnerable(game), 'The Terror in Brass is vulnerable with every Armor space covered')
  const regeneration = game.nemesis.playArea.find(card => card.cardId === 'regeneration')
  assert(regeneration, 'Covering the Armor Chart places Regeneration into play')
  assertEqual(regeneration.powerTokens, 3, 'Regeneration enters play with three Power tokens in a two-player game')
  damageNemesis(game, 5)
  assertEqual(game.nemesis.hp, 88, 'While vulnerable, damage to The Terror in Brass is doubled')

  const regenerationInstance = regeneration.instanceId
  game.nemesis.setAsideCards = [nemesisFixture('cruel_majesty', {
    placedAt: 800, instanceId: 'cruel:aside', powerTokens: 0,
  })]
  const track = game.nemesis.subBoardTokens!.find(token => token.tokenId === 'terror')!
  track.regionId = 'w2'
  game.nemesis.hp = 50
  regeneration.powerTokens = 1
  game.nemesis.deck = ['besieging_blade', 'adjudicate']
  game.nemesis.deckInstanceIds = undefined
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.pendingDecision = null
  game.pendingEffect = null
  advanceNemesisTurn(game)
  assertEqual((game.pendingDecision as PendingDecision | null)?.kind, 'confirm_nemesis_effect',
    'Depleting Regeneration waits for Power confirmation')
  answer(game, { kind: 'confirm_nemesis_effect', accepted: true })
  advanceNemesisTurn(game)
  assertEqual(armorTokenCount(game), 0, 'Regeneration removes every Nemesis token from the Armor Chart')
  assert(game.nemesis.setAsideCards?.some(card => card.cardId === 'regeneration'), 'Resolved Regeneration is set aside')
  assert(!game.nemesis.playArea.some(card => card.cardId === 'regeneration'), 'Regeneration leaves the play area')
  assertEqual(game.nemesis.setAsideCards?.find(card => card.cardId === 'regeneration')?.instanceId,
    regenerationInstance, 'Set-aside Regeneration keeps its physical instance')
  assertEqual(terrorTokenRegion(game), 'w3',
    'Cruel Majesty advances the Worldsplitter Track when Regeneration loses its last Power token')
  assertEqual(game.nemesis.hp, 60, 'Advancing onto W3 gains 10 life at 89 or less without also damaging a player')

  game.pendingDecision = null
  game.pendingEffect = null
  game.nemesisResolution = null
  openMainPhase(game, player.id)
  for (const regionId of ['a1', 'a2', 'a3', 'a4']) addSubBoardToken(game, 'nemesis', regionId)
  player.regularAetherSpent = 0
  player.bonusAether = 3
  assert(placeNemesisSubBoardToken(game, player.id, 'nemesis', 'a5').length > 0,
    'The fifth Armor space can be covered again')
  const returnedRegeneration = game.nemesis.playArea.find(card => card.cardId === 'regeneration')
  assert(returnedRegeneration, 'Covering the Armor Chart again returns Regeneration from beside the mat')
  assertEqual(returnedRegeneration.instanceId, regenerationInstance,
    'Returned Regeneration is the same physical card')
  assert(!game.nemesis.setAsideCards?.some(card => card.cardId === 'regeneration'),
    'Returned Regeneration leaves the set-aside row')
  assertEqual(returnedRegeneration.powerTokens, 3, 'Returned Regeneration resets to its printed Power tokens')
  assertEqual(terrorTokenRegion(game), 'w1', 'Regeneration\'s immediate effect moves the Terror token to Start')
}

function testTerrorWorldsplitterTrackAndAdjudicate(): void {
  const normal = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_terror_in_brass'))
  normal.nemesis.playArea = []
  normal.nemesis.deck = ['adjudicate', 'besieging_blade']
  normal.nemesis.deckInstanceIds = undefined
  normal.nemesis.hp = 40
  normal.currentTurn = 'nemesis'
  normal.currentPhase = 'nemesis_main'
  advanceNemesisTurn(normal)
  assertEqual(normal.pendingDecision?.kind, 'confirm_nemesis_draw', 'Adjudicate is drawn as an Attack')
  answer(normal, { kind: 'confirm_nemesis_draw', accepted: true })
  advanceNemesisTurn(normal)
  assertEqual(normal.nemesis.hp, 65, 'Adjudicate gains 25 life at 40 or less')
  assertEqual(terrorTokenRegion(normal), 'w1',
    'Adjudicate does not also Unleash three times after its life gain raises it above 40')

  const w3 = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_terror_in_brass'))
  w3.nemesis.playArea = []
  w3.nemesis.deck = ['adjudicate', 'besieging_blade']
  w3.nemesis.deckInstanceIds = undefined
  w3.nemesis.hp = 85
  const playerHp = w3.players.map(player => player.hp)
  w3.currentTurn = 'nemesis'
  w3.currentPhase = 'nemesis_main'
  advanceNemesisTurn(w3)
  answer(w3, { kind: 'confirm_nemesis_draw', accepted: true })
  advanceNemesisTurn(w3)
  assertEqual(w3.nemesis.hp, 95, 'The 89-or-less life space gains 10 life')
  assertEqual(w3.players.map(player => player.hp).join(','), playerHp.join(','),
    'The 89-or-less life space does not also make a player suffer 2 damage')
  assertEqual(terrorTokenRegion(w3), 'w4', 'Adjudicate above 40 Unleashes three times along the track')
  assertEqual(w3.gravehold.hp, 28, 'W4 makes Gravehold suffer 2 damage on Normal')

  const increased = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_terror_in_brass', 'increased'))
  increased.nemesis.playArea = []
  increased.nemesis.deck = ['adjudicate', 'besieging_blade']
  increased.nemesis.deckInstanceIds = undefined
  increased.nemesis.hp = 85
  increased.currentTurn = 'nemesis'
  increased.currentPhase = 'nemesis_main'
  advanceNemesisTurn(increased)
  answer(increased, { kind: 'confirm_nemesis_draw', accepted: true })
  advanceNemesisTurn(increased)
  assertEqual(increased.nemesis.hp, 95, 'Increased W2 gains 10 life at 89 or less')
  assertEqual(increased.pendingDecision?.kind, 'select_player_target',
    'Increased W3 makes a player suffer 2 damage when the Terror has more than 89 life')
  const targetPlayer = increased.players[0]!
  const targetHp = targetPlayer.hp
  answer(increased, { kind: 'select_player_target', target: { kind: 'player', playerId: targetPlayer.id } })
  assertEqual(targetPlayer.hp, targetHp - 2, 'The chosen player suffers 2 damage')
  assertEqual(increased.gravehold.hp, 27, 'Increased W4 makes Gravehold suffer 3 damage')
  assertEqual(terrorTokenRegion(increased), 'w4', 'The token resolves both conditional spaces on Increased')
}

function testTerrorRegenerationAdditionalPowerTokenAndRestrictions(): void {
  const three = createGame(createMultiPlayerScenario(['jian', 'brama', 'xaxos'], 'the_terror_in_brass', 'standard', 31))
  for (const regionId of ['a2', 'a3', 'a4']) addSubBoardToken(three, 'nemesis', regionId)
  const player = three.players[0]!
  openMainPhase(three, player.id)
  player.bonusAether = 3
  placeNemesisSubBoardToken(three, player.id, 'nemesis', 'a5')
  const regeneration = three.nemesis.playArea.find(card => card.cardId === 'regeneration')
  assert(regeneration, 'Three-player Terror places Regeneration when the chart is covered')
  assertEqual(regeneration.powerTokens, 4,
    'With more than two players, Regeneration enters play with an additional Power token')

  const restricted = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_terror_in_brass'))
  const restrictedPlayer = restricted.players[0]!
  openMainPhase(restricted, restrictedPlayer.id)
  restrictedPlayer.bonusAether = 6
  restricted.nemesis.playArea = [nemesisFixture('fang_of_the_first', {
    placedAt: 10, instanceId: 'fang:test', lifeTokens: 12, cardType: 'minion',
  })]
  assert(!canPlaceNemesisSubBoardToken(restricted, restrictedPlayer.id, 'nemesis', 'a2'),
    'Fang of the First blocks players from placing tokens on the Armor Chart')
  restricted.nemesis.playArea = [nemesisFixture('havoc_smith', {
    placedAt: 11, instanceId: 'havoc:test', lifeTokens: 10, cardType: 'minion',
  })]
  assert(canPlaceNemesisSubBoardToken(restricted, restrictedPlayer.id, 'nemesis', 'a2'),
    'Havoc Smith still allows placing tokens on the Armor Chart')
  placeNemesisSubBoardToken(restricted, restrictedPlayer.id, 'nemesis', 'a2')
  assert(restricted.nemesis.subBoardTokens?.some(token => token.tokenId === 'nemesis' && token.regionId === 'a2'),
    'The token is placed while Havoc Smith is in play')
  assertEqual(restricted.players[1]!.aetherTokens, 0, 'Havoc Smith suppresses the Armor Chart space effect')
}

testOracleSetupAndVortexDeckSizeByPlayerCount()
testOracleVortexDamageAndPlacementRules()
testOracleExpungeOrderingFallbackAndIncreasedDifficulty()
testTimelessSetupEndTurnRepeatAndBeyondTime()
testTimelessExiledPilePurchaseTriggersGainEffects()
testTwiceDeadProphetPlayerCountSetupAndConditionalCards()
testTerrorIncreasedArmorA3ForcesDestroyInHand()
testTerrorArmorTrackConditionalCardsAndRegeneration()
testTerrorWorldsplitterTrackAndAdjudicate()
testTerrorRegenerationAdditionalPowerTokenAndRestrictions()

console.log('Wave 9 nemesis group tests passed')
