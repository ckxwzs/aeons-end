import {
  advanceNemesisTurn,
  buySpecificPileCard,
  createGame,
  getSpendableAether,
  isNemesisSpecificDeckCardRevealed,
  resolvePendingDecision,
} from '../engine'
import {
  MAGES,
  createMultiPlayerScenario,
  createTwoPlayerScenario,
} from '../data'
import type { GameState, PendingDecisionAnswer } from '../types'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function replaceNemesisDeck(game: GameState, cardIds: string[]): void {
  game.nemesis.deck = [...cardIds]
  game.nemesis.deckInstanceIds = undefined
}

function replaceStrikeDeck(game: GameState, cardIds: string[]): void {
  game.nemesis.strikeDeck = [...cardIds]
  game.nemesis.strikeDeckInstanceIds = undefined
}

function pileIndex(game: GameState, cardId: string): number {
  const index = game.market.piles.findIndex(pile => pile.cardId === cardId)
  assert(index >= 0, `Supply pile ${cardId} exists`)
  return index
}

function answerDecision(game: GameState, answer: PendingDecisionAnswer): string[] {
  const decision = game.pendingDecision
  assert(decision, 'A pending decision is required')
  return resolvePendingDecision(game, decision.id, answer)
}

function confirmNemesisDraw(game: GameState): string[] {
  const decision = game.pendingDecision
  assert(decision?.kind === 'confirm_nemesis_draw', 'Nemesis draw confirmation is pending')
  return resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_draw', accepted: true })
}

function startNemesisTurn(game: GameState, deck: string[]): void {
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.nemesis.playArea = []
  replaceNemesisDeck(game, deck)
}

function rageborneEndTurnGame(difficulty: 'standard' | 'increased', fury: number): GameState {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne', difficulty))
  startNemesisTurn(game, ['needlemaw'])
  replaceStrikeDeck(game, ['devastate'])
  game.nemesis.counters.fury = fury
  return game
}

function testRageborneEndOfTurnStrikeAndFuryRules(): void {
  const game = rageborneEndTurnGame('standard', 4)
  advanceNemesisTurn(game)
  const drawDecision = game.pendingDecision
  assert(drawDecision?.kind === 'confirm_nemesis_draw' && drawDecision.cardId === 'needlemaw',
    'The Nemesis draw pauses for the drawn Minion')
  confirmNemesisDraw(game)
  const beforeStrike = advanceNemesisTurn(game)
  const strikeDecision = game.pendingDecision
  assert(strikeDecision?.kind === 'confirm_nemesis_draw' && strikeDecision.source === 'specific_deck' &&
    strikeDecision.cardId === 'devastate', 'Four Fury triggers one end-of-turn Strike')
  assert(beforeStrike.some(message => message.includes('Rageborne strikes at the end of the Nemesis turn')),
    'The end-of-turn Strike is announced')
  const strikeMessages = resolvePendingDecision(game, strikeDecision.id, {
    kind: 'confirm_nemesis_draw', accepted: true,
  })
  assertEqual(game.gravehold.hp, 25, 'Devastate deals five damage to Gravehold')
  assertEqual(game.nemesis.counters.fury, 1, 'A standard Strike loses three Fury')
  assertEqual(game.nemesis.strikeDeck.length, 1, 'The resolved Strike returns to the Strike deck')
  assertEqual(game.nemesis.strikeDeck[0], 'devastate', 'The returned Strike card is Devastate')
  assertEqual(game.pendingDecision, null, 'The end-of-turn Strike leaves no pending decision')
  const resolvedIndex = strikeMessages.findIndex(message => message.includes('Resolve Strike: Devastate'))
  const returnedIndex = strikeMessages.findIndex(message => message.includes('Returned Strike Devastate'))
  const furyIndex = strikeMessages.findIndex(message => message.includes('loses 3 fury'))
  assert(resolvedIndex >= 0 && returnedIndex > resolvedIndex && furyIndex > resolvedIndex,
    'Strike resolution applies the card, then both returns it and removes Fury')

  const belowThreshold = rageborneEndTurnGame('standard', 3)
  advanceNemesisTurn(belowThreshold)
  confirmNemesisDraw(belowThreshold)
  advanceNemesisTurn(belowThreshold)
  assertEqual(belowThreshold.gravehold.hp, 30, 'Three Fury does not trigger an end-of-turn Strike')
  assertEqual(belowThreshold.nemesis.counters.fury, 3, 'Below the threshold Fury is unchanged')
  assertEqual(belowThreshold.pendingDecision, null, 'The turn completes without a Strike prompt')

  const increased = rageborneEndTurnGame('increased', 6)
  advanceNemesisTurn(increased)
  confirmNemesisDraw(increased)
  advanceNemesisTurn(increased)
  const increasedStrike = increased.pendingDecision
  assert(increasedStrike?.kind === 'confirm_nemesis_draw' && increasedStrike.source === 'specific_deck',
    'Increased difficulty still Strikes at the end-of-turn threshold')
  const increasedMessages = resolvePendingDecision(increased, increasedStrike.id, {
    kind: 'confirm_nemesis_draw', accepted: true,
  })
  assertEqual(increased.gravehold.hp, 25, 'Increased difficulty Strikes once even when Fury remains at four or more')
  assertEqual(increased.nemesis.counters.fury, 5, 'Increased difficulty loses one Fury after a Strike')
  assertEqual(increasedMessages.filter(message => message.includes('Resolve Strike:')).length, 1,
    'Only one Strike resolves at the end of the Nemesis turn')
}

function testCardTriggeredStrikeSurvivesSaveBoundary(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne', 'standard'))
  startNemesisTurn(game, ['cleave'])
  replaceStrikeDeck(game, ['devastate'])
  game.nemesis.counters.fury = 5
  advanceNemesisTurn(game)
  confirmNemesisDraw(game)
  advanceNemesisTurn(game)
  const strikeDecision = game.pendingDecision
  assert(strikeDecision?.kind === 'confirm_nemesis_draw' && strikeDecision.source === 'specific_deck' &&
    strikeDecision.cardId === 'devastate', 'Cleave triggers a Strike through the shared Strike deck')

  const restored = JSON.parse(JSON.stringify(game)) as GameState
  const restoredDecision = restored.pendingDecision
  assert(restoredDecision?.id === strikeDecision.id, 'The Strike decision survives a save round-trip')
  resolvePendingDecision(restored, restoredDecision.id, { kind: 'confirm_nemesis_draw', accepted: true })
  assertEqual(restored.gravehold.hp, 25, 'The restored Strike still resolves Devastate')
  assertEqual(restored.nemesis.counters.fury, 2, 'The card-triggered Strike loses three Fury')
  assertEqual(restored.nemesis.strikeDeck[0], 'devastate', 'The Strike returns to the Strike deck after reload')
  assert(restored.nemesis.discard.includes('cleave'), 'Cleave is discarded after its Strike resolves')
  assertEqual(restored.pendingDecision, null, 'The restored Nemesis turn finishes normally')
}

const GEM_TEST_MARKET = ['vriswood_amber', 'diamond_cluster', 'burning_opal'] as const
const RELIC_TEST_MARKET = ['blasting_staff', 'mages_talisman'] as const
const SPELL_TEST_MARKET = ['planar_insight', 'arcane_nexus', 'chaos_arc', 'wildfire_whip'] as const

function princeMarket(gems: readonly string[], relics: readonly string[] = RELIC_TEST_MARKET) {
  return {
    mode: 'manual' as const,
    slots: [...gems, ...relics, ...SPELL_TEST_MARKET],
  }
}

function princeGame(
  mages: string[],
  difficulty: 'standard' | 'increased' | 'extinction',
  seed: number,
  gems: readonly string[] = GEM_TEST_MARKET,
  relics: readonly string[] = RELIC_TEST_MARKET,
): GameState {
  return createGame(createMultiPlayerScenario(
    mages, 'prince_of_gluttons', difficulty, seed, princeMarket(gems, relics),
  ))
}

function testPrinceUnleashScalesWithPlayerCount(): void {
  const mages = ['jian', 'brama', 'mist', 'xaxos']
  for (const count of [1, 2, 3, 4]) {
    const game = princeGame(mages.slice(0, count), 'standard', 700 + count)
    assertEqual(game.nemesis.strikeDeck.length, 3,
      `${count}-player standard setup creates the three-card Devoured pile`)
    startNemesisTurn(game, ['slaughter'])
    advanceNemesisTurn(game)
    confirmNemesisDraw(game)
    const messages = advanceNemesisTurn(game)
    const expected = count <= 2 ? 3 : 2
    const pile = game.market.piles[pileIndex(game, 'vriswood_amber')]!
    assert(messages.some(message => message.includes(`Devoured ${expected} V'riswood Amber`)),
      `${count}-player Unleash Devours ${expected} cards from the least expensive supply pile`)
    assertEqual(pile.remaining, 6 - expected, `${count}-player supply decreases by the Devoured amount`)
    assertEqual(game.nemesis.strikeDeck.length, 3 + expected,
      `${count}-player Devoured cards are added to the Devoured pile`)
    assertEqual(game.nemesis.strikeDeck[0], 'vriswood_amber',
      `${count}-player Devoured cards are placed on top of the Devoured pile`)
    assertEqual(game.gravehold.hp, 27, `${count}-player Slaughter still deals three Gravehold damage`)
    assertEqual(game.pendingDecision, null, `${count}-player Nemesis turn completes`)
    for (let index = 0; index < game.nemesis.strikeDeck.length; index++) {
      assert(isNemesisSpecificDeckCardRevealed(game, index),
        `${count}-player Devoured pile card ${index} is face-up`)
    }
  }
}

function testPrinceIncreasedDifficultySetupAndMultiplayerRules(): void {
  const game = princeGame(['jian', 'brama', 'mist'], 'increased', 811)
  assertEqual(game.nemesis.hp, 70, 'Increased difficulty keeps Prince of Gluttons at printed life')
  let decision = game.pendingDecision
  assert(decision?.kind === 'select_setup_devour_pile' && decision.remainingChoices === 9,
    'Increased difficulty setup asks for nine additional Devours')
  assertEqual(game.nemesis.strikeDeck.length, 3, 'Standard setup still creates the three-card Devoured pile')
  const supplyBefore = game.market.piles.reduce((sum, pile) => sum + pile.remaining, 0)
  let lastChosen = ''
  for (let remaining = 9; remaining > 0; remaining--) {
    decision = game.pendingDecision
    assert(decision?.kind === 'select_setup_devour_pile' && decision.remainingChoices === remaining,
      `Setup reports ${remaining} remaining Devours`)
    const choice = decision.candidates.find(candidate => candidate.cardId === 'burning_opal')
      ?? decision.candidates[0]!
    lastChosen = choice.cardId
    resolvePendingDecision(game, decision.id, { kind: 'select_setup_devour_pile', choice })
  }
  assertEqual(game.pendingDecision, null, 'Nine setup Devours finish setup')
  assertEqual(game.nemesis.strikeDeck.length, 12, 'Increased difficulty adds nine cards to the Devoured pile')
  assertEqual(game.nemesis.strikeDeck[0], lastChosen, 'The last setup choice is placed on top of the Devoured pile')
  const supplyAfter = game.market.piles.reduce((sum, pile) => sum + pile.remaining, 0)
  assertEqual(supplyBefore - supplyAfter, 9, 'The nine setup Devours remove nine supply cards')
  for (let index = 0; index < game.nemesis.strikeDeck.length; index++) {
    assert(isNemesisSpecificDeckCardRevealed(game, index), `Setup Devoured card ${index} is face-up`)
  }

  const extinction = princeGame(
    ['jian', 'brama', 'mist', 'xaxos'], 'extinction', 913,
    GEM_TEST_MARKET, RELIC_TEST_MARKET,
  )
  assertEqual(extinction.nemesis.hp, 80, 'Extinction adds ten life to Prince of Gluttons')
  assertEqual(extinction.gravehold.hp, 25, 'Extinction lowers Gravehold to 25 life')
  for (const player of extinction.players) {
    assertEqual(player.hp, MAGES[player.mageType]!.hp - 2,
      `Extinction lowers ${player.mageType} to printed life minus two`)
  }
  const extinctionDecision = extinction.pendingDecision
  assert(extinctionDecision?.kind === 'select_setup_devour_pile' &&
    extinctionDecision.remainingChoices === 9,
    'Extinction combines with the nine-card increased-difficulty setup in a four-player game')
}

function testPrinceDevourTieChoicesAndSaveBoundary(): void {
  const gorgeGame = princeGame(
    ['jian', 'brama'], 'standard', 551,
    ['burning_opal', 'searing_ruby', 'diamond_cluster'],
  )
  startNemesisTurn(gorgeGame, ['gorge'])
  advanceNemesisTurn(gorgeGame)
  confirmNemesisDraw(gorgeGame)
  advanceNemesisTurn(gorgeGame)
  const gorgeTie = gorgeGame.pendingDecision
  assert(gorgeTie?.kind === 'select_market_pile', 'Gorge pauses when the second most expensive gem pile is tied')
  assertEqual(gorgeTie.candidates.map(candidate => candidate.cardId).sort().join(','),
    'diamond_cluster,searing_ruby', 'Both tied second-most-expensive gem piles are offered')

  const restored = JSON.parse(JSON.stringify(gorgeGame)) as GameState
  const restoredTie = restored.pendingDecision
  assert(restoredTie?.kind === 'select_market_pile' && restoredTie.candidates.length === 2,
    'The Gorge tie decision survives a save round-trip')
  const searingChoice = restoredTie.candidates.find(candidate => candidate.cardId === 'searing_ruby')!
  const messages = resolvePendingDecision(restored, restoredTie.id, {
    kind: 'select_market_pile', choice: searingChoice,
  })
  assert(messages.some(message => message.includes('Devoured 2 Searing Ruby')),
    'The chosen tied gem pile is Devoured')
  assertEqual(restored.market.piles[pileIndex(restored, 'searing_ruby')]!.remaining, 4,
    'Gorge Devours two cards from the chosen second-most-expensive pile')
  assertEqual(restored.market.piles[pileIndex(restored, 'diamond_cluster')]!.remaining, 6,
    'The other tied second-most-expensive pile is untouched')
  assertEqual(restored.nemesis.strikeDeck[0], 'searing_ruby', 'Gorge puts the Devoured cards on top')
  const damageTarget = restored.pendingDecision
  assert(damageTarget?.kind === 'select_player_target', 'Gorge then asks which player suffers two damage')
  const target = damageTarget.targets[0]!
  resolvePendingDecision(restored, damageTarget.id, { kind: 'select_player_target', target })
  assertEqual(restored.players.find(player => player.id === target.playerId)!.hp,
    restored.players.find(player => player.id === target.playerId)!.maxHp - 2,
    'The chosen player suffers Gorge damage')
  assert(restored.nemesis.discard.includes('gorge'), 'Gorge is discarded after resolving')
  assertEqual(restored.pendingDecision, null, 'The Gorge turn completes after the damage target')

  const godfeedersGame = princeGame(
    ['jian', 'brama'], 'standard', 552,
    ['jade', 'diamond_cluster', 'searing_ruby'],
  )
  godfeedersGame.currentTurn = 'nemesis'
  godfeedersGame.currentPhase = 'nemesis_main'
  godfeedersGame.nemesis.playArea = [{
    cardId: 'godfeeders', cardType: 'minion', placedAt: 1,
    instanceId: 'godfeeders:1', enteredOnNemesisTurn: 0, lifeTokens: 8,
  }]
  replaceNemesisDeck(godfeedersGame, ['needlemaw'])
  advanceNemesisTurn(godfeedersGame)
  const confirmPersistent = godfeedersGame.pendingDecision
  assert(confirmPersistent?.kind === 'confirm_nemesis_effect',
    'Godfeeders pauses for its Main Phase confirmation')
  resolvePendingDecision(godfeedersGame, confirmPersistent.id, {
    kind: 'confirm_nemesis_effect', accepted: true,
  })
  advanceNemesisTurn(godfeedersGame)
  assertEqual(godfeedersGame.gravehold.hp, 27, 'Godfeeders deals three Gravehold damage before Devouring')
  const godfeedersTie = godfeedersGame.pendingDecision
  assert(godfeedersTie?.kind === 'select_market_pile',
    'Godfeeders pauses when the most expensive gem pile is tied')
  assertEqual(godfeedersTie.candidates.map(candidate => candidate.cardId).sort().join(','),
    'diamond_cluster,searing_ruby', 'Both tied most-expensive gem piles are offered')
  const diamondChoice = godfeedersTie.candidates.find(candidate => candidate.cardId === 'diamond_cluster')!
  const godfeedersMessages = resolvePendingDecision(godfeedersGame, godfeedersTie.id, {
    kind: 'select_market_pile', choice: diamondChoice,
  })
  assert(godfeedersMessages.some(message => message.includes('Devoured 1 Diamond Cluster')),
    'Godfeeders Devours from the chosen tied pile')
  assertEqual(godfeedersGame.market.piles[pileIndex(godfeedersGame, 'diamond_cluster')]!.remaining, 5,
    'Godfeeders removes one card from the chosen pile')
  assertEqual(godfeedersGame.market.piles[pileIndex(godfeedersGame, 'searing_ruby')]!.remaining, 6,
    'The other tied most-expensive pile is untouched')
  assertEqual(godfeedersGame.nemesis.strikeDeck[0], 'diamond_cluster',
    'The Godfeeders Devour is placed on top of the Devoured pile')
  assert(isNemesisSpecificDeckCardRevealed(godfeedersGame, 0), 'The Godfeeders Devour is face-up')
  assertEqual(godfeedersGame.nemesis.playArea[0]!.lifeTokens, 8, 'Godfeeders remains at full life')
  const drawAfterGodfeeders = godfeedersGame.pendingDecision
  assert(drawAfterGodfeeders?.kind === 'confirm_nemesis_draw', 'The Nemesis turn continues into the Draw Phase')
  resolvePendingDecision(godfeedersGame, drawAfterGodfeeders.id, {
    kind: 'confirm_nemesis_draw', accepted: true,
  })
  advanceNemesisTurn(godfeedersGame)
  assertEqual(godfeedersGame.pendingDecision, null, 'The Godfeeders turn completes')
}

function testThoughtBiterTieOffersLeastExpensiveRelicPile(): void {
  const game = princeGame(
    ['jian', 'brama'], 'standard', 553,
    GEM_TEST_MARKET, ['bottled_vortex', 'unstable_prism'],
  )
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.nemesis.playArea = [{
    cardId: 'thought_biter', cardType: 'minion', placedAt: 1,
    instanceId: 'thought-biter:1', enteredOnNemesisTurn: 0, lifeTokens: 6,
  }]
  replaceNemesisDeck(game, ['needlemaw'])
  advanceNemesisTurn(game)
  const confirmPersistent = game.pendingDecision
  assert(confirmPersistent?.kind === 'confirm_nemesis_effect',
    'Thought Biter pauses for its Main Phase confirmation')
  resolvePendingDecision(game, confirmPersistent.id, { kind: 'confirm_nemesis_effect', accepted: true })
  advanceNemesisTurn(game)
  const effectChoice = game.pendingDecision
  assert(effectChoice?.kind === 'choose_one', 'Thought Biter offers its two persistent options')
  resolvePendingDecision(game, effectChoice.id, { kind: 'choose_one', optionId: 'devour' })
  const relicTie = game.pendingDecision
  assert(relicTie?.kind === 'select_market_pile', 'Thought Biter pauses on a least-expensive relic tie')
  assertEqual(relicTie.candidates.map(candidate => candidate.cardId).sort().join(','),
    'bottled_vortex,unstable_prism', 'Both tied least-expensive relic piles are offered')
  const choice = relicTie.candidates.find(candidate => candidate.cardId === 'unstable_prism')!
  const messages = resolvePendingDecision(game, relicTie.id, { kind: 'select_market_pile', choice })
  assert(messages.some(message => message.includes('Devoured 2 Unstable Prism')),
    'Thought Biter Devours two cards from the chosen relic pile')
  assertEqual(game.market.piles[pileIndex(game, 'unstable_prism')]!.remaining, 3,
    'The chosen relic supply loses two cards')
  assertEqual(game.market.piles[pileIndex(game, 'bottled_vortex')]!.remaining, 5,
    'The other tied relic supply is untouched')
  assertEqual(game.nemesis.strikeDeck[0], 'unstable_prism',
    'The Devoured relic cards are placed on top of the Devoured pile')
  assertEqual(game.nemesis.playArea[0]!.lifeTokens, 6, 'Thought Biter takes no damage for the Devour option')
}

function testPrinceDevouredPileBuyingAndSupplyDepletion(): void {
  const game = princeGame(['jian', 'brama'], 'standard', 661)
  assertEqual(game.nemesis.strikeDeck.join(','), 'vriswood_amber,diamond_cluster,burning_opal',
    'Standard setup places the gem cards starting with the most expensive')
  for (let index = 0; index < 3; index++) {
    assert(isNemesisSpecificDeckCardRevealed(game, index), `Standard setup Devoured card ${index} is face-up`)
  }

  const [first, second] = game.players
  assert(first && second, 'The scenario has two players')
  game.currentTurn = first.id
  game.currentPhase = 'casting'
  const beforeCasting = JSON.stringify(game)
  const wrongPhase = buySpecificPileCard(game, first.id)
  assert(wrongPhase?.includes('Main Phase'), 'The Devoured pile cannot be bought during the Casting Phase')
  assertEqual(JSON.stringify(game), beforeCasting, 'A rejected purchase leaves the game unchanged')
  game.currentPhase = 'main'
  game.currentTurn = second.id
  const beforeWrongPlayer = JSON.stringify(game)
  const wrongPlayer = buySpecificPileCard(game, first.id)
  assert(wrongPlayer?.includes('Main Phase'), 'Only the active player can buy from the Devoured pile')
  assertEqual(JSON.stringify(game), beforeWrongPlayer, 'A purchase outside the active turn leaves the game unchanged')

  game.currentTurn = first.id
  first.bonusAether = 12
  const restored = JSON.parse(JSON.stringify(game)) as GameState
  const restoredPlayer = restored.players[0]!
  const firstPurchase = buySpecificPileCard(restored, restoredPlayer.id)
  assert(firstPurchase?.includes('Devoured pile'), 'The top Devoured card can be bought back')
  assertEqual(restored.nemesis.strikeDeck[0], 'diamond_cluster', 'Buying exposes the next Devoured card')
  assertEqual(restoredPlayer.discard[0], 'vriswood_amber', 'The purchased card enters the player discard pile')
  assertEqual(getSpendableAether(restoredPlayer, 'gem'), 9, 'Buying from the Devoured pile spends its printed cost')
  const onGainDecision = restored.pendingDecision
  assert(onGainDecision?.kind === 'choose_optional', 'The bought gem resolves its on-gain choice')
  resolvePendingDecision(restored, onGainDecision.id, { kind: 'choose_optional', accepted: false })
  assert(buySpecificPileCard(restored, restoredPlayer.id)?.includes('Devoured pile'),
    'The next Devoured card is also buyable')
  assert(buySpecificPileCard(restored, restoredPlayer.id)?.includes('Devoured pile'),
    'The final Devoured card is also buyable')
  assertEqual(restored.nemesis.strikeDeck.length, 0, 'All three setup Devoured cards were bought')
  assertEqual(getSpendableAether(restoredPlayer, 'gem'), 0, 'Buying all three cards spends twelve Aether')
  const snapshot = JSON.stringify(restored)
  const emptyPurchase = buySpecificPileCard(restored, restoredPlayer.id)
  assert(emptyPurchase?.includes('empty'), 'An empty Devoured pile cannot be bought from')
  assertEqual(JSON.stringify(restored), snapshot, 'Buying from an empty Devoured pile leaves the game unchanged')

  const partialGame = princeGame(['jian', 'brama'], 'standard', 662)
  for (const pile of partialGame.market.piles) pile.remaining = 0
  const lastPile = partialGame.market.piles[pileIndex(partialGame, 'vriswood_amber')]!
  lastPile.remaining = 1
  startNemesisTurn(partialGame, ['slaughter'])
  advanceNemesisTurn(partialGame)
  confirmNemesisDraw(partialGame)
  const partialMessages = advanceNemesisTurn(partialGame)
  assertEqual(lastPile.remaining, 0, 'Unleash Devours the remaining card from the pile')
  assertEqual(partialGame.gravehold.hp, 26,
    'Two missing cards from the started Devour deal four Gravehold damage before the game ends')
  assert(partialGame.gameOver && partialGame.winner === 'nemesis',
    'Emptying every regular supply pile loses the game for the players')
  assert(partialMessages.some(message => message.includes('All supply piles have been Devoured')),
    'The defeat is reported through the ordinary game log')
  assertEqual(partialGame.nemesis.strikeDeck.length, 4, 'The partial Devour still adds the remaining card')
  assertEqual(partialGame.nemesis.strikeDeck[0], 'vriswood_amber',
    'The partial Devour card is on top of the Devoured pile')
  assert(isNemesisSpecificDeckCardRevealed(partialGame, 0), 'A Devoured card added mid-game is face-up')

  const skipGame = princeGame(['jian', 'brama'], 'standard', 663)
  for (const pile of skipGame.market.piles) pile.remaining = 0
  const availableGem = skipGame.market.piles[pileIndex(skipGame, 'diamond_cluster')]!
  availableGem.remaining = 5
  startNemesisTurn(skipGame, ['slaughter'])
  advanceNemesisTurn(skipGame)
  confirmNemesisDraw(skipGame)
  const skipMessages = advanceNemesisTurn(skipGame)
  assert(skipMessages.some(message => message.includes('Devoured 3 Diamond Cluster')),
    'An empty cheaper supply pile is skipped before ranking Devour targets')
  assertEqual(availableGem.remaining, 2, 'The Devour uses the least expensive non-empty supply pile')
  assertEqual(skipGame.gravehold.hp, 27, 'Skipping an empty pile adds no missing-card Gravehold damage')
  assertEqual(skipGame.nemesis.strikeDeck.length, 6, 'All three Devoured cards were added to the pile')
  assertEqual(skipGame.nemesis.strikeDeck[0], 'diamond_cluster', 'The skipped-pile Devour enters on top')
}

function main(): void {
  testRageborneEndOfTurnStrikeAndFuryRules()
  testCardTriggeredStrikeSurvivesSaveBoundary()
  testPrinceUnleashScalesWithPlayerCount()
  testPrinceIncreasedDifficultySetupAndMultiplayerRules()
  testPrinceDevourTieChoicesAndSaveBoundary()
  testThoughtBiterTieOffersLeastExpensiveRelicPile()
  testPrinceDevouredPileBuyingAndSupplyDepletion()
  console.log('Season 1 core Nemesis (Rageborne and Prince of Gluttons) tests passed')
}

main()
