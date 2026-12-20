import {
  advanceNemesisTurn,
  checkGameOver,
  createGame,
  isNemesisDeckCardRevealed,
  resolveDrawPhase,
  resolvePendingDecision,
  returnNemesisDiscardCardToDeck,
  startTurn,
} from '../engine'
import { isCardInstanceRevealed } from '../engine/card-instances'
import { compareNemesisCardsInRow } from '../engine/nemesis-card-order'
import { createTwoPlayerScenario, getCard } from '../data'
import type { GameState, NemesisCardDef } from '../types'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function nemesisGame(): GameState {
  const game = createGame('jian', 'brama')
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  return game
}

function confirmNemesisDraw(game: GameState): string[] {
  const decision = game.pendingDecision
  assert(decision?.kind === 'confirm_nemesis_draw', 'Nemesis draw pauses for confirmation')
  return resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_draw', accepted: true })
}

function advanceNemesisMain(game: GameState): string[] {
  const messages: string[] = []
  for (let attempt = 0; attempt < 10; attempt++) {
    messages.push(...advanceNemesisTurn(game))
    const decision = game.pendingDecision
    if (decision?.kind !== 'confirm_nemesis_effect') break
    messages.push(...resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_effect', accepted: true }))
  }
  return messages
}

function testNemesisMainAndDrawOrder(): void {
  const game = nemesisGame()
  const agony = getCard('agony_field') as NemesisCardDef
  const awaken = getCard('awaken') as NemesisCardDef
  const savedEffects = agony.nemesisEffects
  const savedAwakenEffects = awaken.nemesisEffects
  // This lifecycle fixture isolates token removal from the card's Stage 4 choice effects.
  agony.nemesisEffects = []
  awaken.nemesisEffects = []
  game.nemesis.nemesisTurnNumber = 0
  game.nemesis.playArea = [
    {
      cardId: 'provoker', cardType: 'minion', placedAt: 1,
      instanceId: 'provoker:1', enteredOnNemesisTurn: 0, lifeTokens: 5,
    },
    {
      cardId: 'agony_field', cardType: 'power', placedAt: 2,
      instanceId: 'agony_field:2', enteredOnNemesisTurn: 0, powerTokens: 1,
    },
  ]
  game.nemesis.deck = ['awaken']

  const messages = advanceNemesisMain(game)
  assert(messages.some(message => message.includes('Persistent for Provoker')), 'Main phase visits old Minions')
  assert(messages.some(message => message.includes('Power depleted for Agony Field')), 'Main phase resolves depleted Power')
  assert(game.pendingDecision?.kind === 'confirm_nemesis_draw', 'Draw phase pauses after revealing an Attack')
  const afterReveal = [...confirmNemesisDraw(game), ...advanceNemesisTurn(game)]
  assert(afterReveal.some(message => message.includes('Drew Attack: Awaken')), 'Draw phase draws one Attack')
  assertEqual(game.nemesis.playArea.length, 1, 'Resolved Power leaves play while Minion remains')
  assertEqual(game.nemesis.playArea[0]!.cardId, 'provoker', 'Older cards are processed before the draw')
  assert(game.nemesis.discard.includes('agony_field'), 'Resolved Power enters the Nemesis discard pile')
  assert(game.nemesis.discard.includes('awaken'), 'Resolved Attack enters the Nemesis discard pile')
  const awakenDiscardIndex = game.nemesis.discard.indexOf('awaken')
  const awakenInstanceId = game.nemesis.discardInstanceIds?.[awakenDiscardIndex]
  assert(isCardInstanceRevealed(game, awakenInstanceId ?? ''), 'A Nemesis card entering discard is remembered as revealed')
  assertEqual(returnNemesisDiscardCardToDeck(game, awakenDiscardIndex), 'awaken',
    'A known Nemesis card can return from discard to its deck')
  assertEqual(game.nemesis.deck[0], 'awaken', 'The returned card is placed on top of the Nemesis deck')
  assert(isNemesisDeckCardRevealed(game, 0), 'The Nemesis deck viewer shows a previously seen returned card face-up')
  assertEqual(game.currentPhase, 'nemesis_draw', 'Nemesis turn ends in the Draw phase state')
  assertEqual(game.nemesisResolution, null, 'Completed Nemesis turns clear their continuation state')
  agony.nemesisEffects = savedEffects
  awaken.nemesisEffects = savedAwakenEffects
}

function testDrawnCardsEnterWithFreshCounters(): void {
  const minionGame = nemesisGame()
  minionGame.nemesis.deck = ['cauterizer']
  advanceNemesisTurn(minionGame)
  confirmNemesisDraw(minionGame)
  advanceNemesisTurn(minionGame)
  const minion = minionGame.nemesis.playArea[0]!
  assertEqual(minion.lifeTokens, 3, 'Drawn Minion receives its printed Life tokens')
  assertEqual(minion.enteredOnNemesisTurn, 1, 'Drawn Minion records the turn it entered play')

  const powerGame = nemesisGame()
  powerGame.nemesis.deck = ['agony_field']
  advanceNemesisTurn(powerGame)
  confirmNemesisDraw(powerGame)
  advanceNemesisTurn(powerGame)
  const power = powerGame.nemesis.playArea[0]!
  assertEqual(power.powerTokens, 2, 'Drawn Power receives its printed Power tokens')
  powerGame.currentTurn = 'nemesis'
  powerGame.currentPhase = 'nemesis_main'
  advanceNemesisMain(powerGame)
  assertEqual(powerGame.nemesis.playArea[0]!.powerTokens, 1, 'Power decreases on the next Nemesis turn')
}

function testNemesisResolutionIsSerializable(): void {
  const game = createGame('jian', 'brama')
  game.turnOrderDeck = ['nemesis']
  game.currentTurn = ''
  startTurn(game)
  assertEqual(game.currentTurn, 'nemesis', 'Turn order starts the Nemesis turn')
  assertEqual(game.currentPhase, 'nemesis_main', 'Nemesis turns start in Main Phase')
  assertEqual(game.nemesisResolution?.step, 'main', 'Nemesis Main continuation is initialized')
  assertEqual(game.nemesisResolution?.mainQueue.length, 0, 'Main queue snapshots the current play area')

  const restored = JSON.parse(JSON.stringify(game)) as GameState
  assertEqual(restored.nemesisResolution?.step, 'main', 'Nemesis continuation survives JSON round-trip')
  assertEqual(restored.nemesis.strikeDeck.length, 6, 'Strike deck survives JSON round-trip')
  assertEqual(restored.nemesis.counters.fury, 1, 'Nemesis counters survive JSON round-trip')
}

function testLethalGraveholdDamageStopsNemesisTurn(): void {
  const game = nemesisGame()
  game.gravehold.hp = 2
  game.nemesis.deck = ['cauterizer']
  game.nemesis.playArea = [{
    cardId: 'needlemaw', cardType: 'minion', placedAt: 1,
    instanceId: 'needlemaw:1', enteredOnNemesisTurn: -1, lifeTokens: 11,
  }]

  const messages = advanceNemesisMain(game)
  assert(game.gameOver, 'Lethal Gravehold damage ends the game immediately')
  assertEqual(game.winner, 'nemesis', 'Gravehold destruction awards the game to the Nemesis')
  assertEqual(game.gravehold.hp, 0, 'Lethal persistent damage clamps Gravehold HP at zero')
  assert(game.nemesis.deck.includes('cauterizer'), 'Nemesis does not draw another card after game over')
  assert(!game.nemesis.playArea.some(card => card.cardId === 'cauterizer'),
    'Nemesis does not place a later card after game over')
  assert(!messages.some(message => message.includes('Drew Minion: Cauterizer')),
    'Nemesis Main Phase does not continue into the Draw Phase after game over')
}

function testDarkConclusionWaitsBesideTurnOrderDeckUntilReset(): void {
  const game = nemesisGame()
  game.nemesis.playArea = [{
    cardId: 'dark_conclusion', cardType: 'power', placedAt: 1,
    instanceId: 'dark-conclusion:instance-1', enteredOnNemesisTurn: 0, powerTokens: 1,
  }]
  game.nemesis.deck = ['cauterizer']
  game.nemesis.deckInstanceIds = undefined

  advanceNemesisMain(game)
  const drawDecision = game.pendingDecision
  if (drawDecision?.kind === 'confirm_nemesis_draw') {
    resolvePendingDecision(game, drawDecision.id, { kind: 'confirm_nemesis_draw', accepted: true })
  }
  while (game.nemesisResolution) advanceNemesisTurn(game)
  assertEqual(game.nemesis.setAsideCards?.length, 1, 'Resolved Dark Conclusion moves into the Nemesis set-aside row')
  assertEqual(game.nemesis.setAsideCards?.[0]?.cardId, 'dark_conclusion', 'The set-aside row preserves Dark Conclusion')
  assert(!game.nemesis.playArea.some(card => card.cardId === 'dark_conclusion'),
    'A set-aside card leaves the active Nemesis play row')
  assert(!game.nemesis.discard.includes('dark_conclusion'),
    'Dark Conclusion is not discarded while waiting beside the Turn Order deck')

  game.turnOrderDeck = []
  game.turnOrderDiscard = [game.players[0]!.id, game.players[1]!.id, 'nemesis']
  startTurn(game)
  assertEqual(game.nemesis.setAsideCards?.length, 0, 'Turn Order reset removes Dark Conclusion from the set-aside row')
  assert(game.nemesis.discard.includes('dark_conclusion'), 'Dark Conclusion enters Nemesis discard when the deck resets')
  assertEqual(game.nemesis.turnOrderDeckResetCardId, undefined, 'The reset marker clears after use')
}

function testResolvedPowerArrivesAtTheRightEndOfTheUpperRow(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'the_terror_in_brass'))
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.nemesis.playArea = [
    {
      cardId: 'unbroken_reign', cardType: 'power', placedAt: 1,
      instanceId: 'unbroken-reign:ordering-test', enteredOnNemesisTurn: 0, powerTokens: 1,
    },
    {
      cardId: 'regeneration', cardType: 'power', placedAt: 2, displayRow: 'top',
      instanceId: 'regeneration:ordering-test', enteredOnNemesisTurn: 0, powerTokens: 3,
    },
  ]
  game.nemesis.deck = []
  game.nemesis.setAsideCards = []

  advanceNemesisMain(game)
  const unbroken = game.nemesis.setAsideCards?.[0]
  assert(unbroken?.cardId === 'unbroken_reign', 'Depleted Unbroken Reign is set aside in the upper row')
  assertEqual(unbroken.placedAt, 1, 'Moving rows preserves the card identity used for targeting')
  assertEqual(unbroken.instanceId, 'unbroken-reign:ordering-test', 'Moving rows preserves the physical instance')
  const upperRow = [
    ...(game.nemesis.setAsideCards ?? []),
    ...game.nemesis.playArea.filter(card => card.displayRow === 'top'),
  ].sort(compareNemesisCardsInRow)
  assertEqual(upperRow.map(card => card.cardId).join(','), 'regeneration,unbroken_reign',
    'The newly set-aside card appends after the Regeneration already in the upper row')

  const restored = JSON.parse(JSON.stringify(game)) as GameState
  restored.nemesis.playArea.push({
    cardId: 'cruel_majesty', cardType: 'power', placedAt: 4,
    instanceId: 'cruel-majesty:ordering-test', enteredOnNemesisTurn: 0, powerTokens: 1,
  })
  advanceNemesisMain(restored)
  const restoredUpperRow = [
    ...(restored.nemesis.setAsideCards ?? []),
    ...restored.nemesis.playArea.filter(card => card.displayRow === 'top'),
  ].sort(compareNemesisCardsInRow)
  assertEqual(restoredUpperRow.map(card => card.cardId).join(','), 'regeneration,unbroken_reign,cruel_majesty',
    'A later resolved Power still appends right after a save and restore')
}

function testNemesisMainUsesTheVisibleRowOrder(): void {
  const game = nemesisGame()
  game.nemesis.playArea = [
    { cardId: 'provoker', cardType: 'minion', placedAt: 1, instanceId: 'bottom-left', lifeTokens: 5 },
    { cardId: 'agony_field', cardType: 'power', placedAt: 2, displayOrder: 9, displayRow: 'top', instanceId: 'top-right', powerTokens: 2 },
    { cardId: 'dark_conclusion', cardType: 'power', placedAt: 3, displayOrder: 7, displayRow: 'top', instanceId: 'top-left', powerTokens: 3 },
    { cardId: 'needlemaw', cardType: 'minion', placedAt: 4, instanceId: 'bottom-right', lifeTokens: 11 },
  ]

  advanceNemesisTurn(game)
  assertEqual(game.nemesisResolution?.mainQueue.join(','), 'top-left,top-right,bottom-left,bottom-right',
    'Main Phase queues active cards from left to right within the top row, then the lower row')
  const decision = game.pendingDecision
  assert(decision?.kind === 'confirm_nemesis_effect', 'The first active card waits for confirmation')
  assertEqual(decision.instanceId, 'top-left', 'The first required confirmation belongs to the visible top-left card')
}

function testTurnEndDeckDepletionVictory(): void {
  const playerWin = createGame('jian', 'brama')
  const caster = playerWin.players[0]!
  playerWin.currentTurn = caster.id
  playerWin.currentPhase = 'main'
  playerWin.nemesis.deck = []
  playerWin.nemesis.deckInstanceIds = undefined
  playerWin.nemesis.playArea = []
  assertEqual(checkGameOver(playerWin), null,
    'An empty deck with no Minions or Powers is not checked before the end of a turn')
  const playerMessages = resolveDrawPhase(playerWin, caster.id)
  assert(playerWin.gameOver, 'An empty Nemesis deck with no Minions or Powers wins at the end of a player turn')
  assertEqual(playerWin.winner, 'players', 'Deck depletion awards the game to the players')
  assert(playerMessages.some(message => message.includes('no Minions or Powers remain')),
    'The end-of-turn deck-depletion victory is reported')

  const minionGame = createGame('jian', 'brama')
  const minionPlayer = minionGame.players[0]!
  minionGame.currentTurn = minionPlayer.id
  minionGame.currentPhase = 'main'
  minionGame.nemesis.deck = []
  minionGame.nemesis.deckInstanceIds = undefined
  minionGame.nemesis.playArea = [{
    cardId: 'ferrous_brute', cardType: 'minion', placedAt: 1,
    instanceId: 'ferrous-brute:victory-test', lifeTokens: 4,
  }]
  resolveDrawPhase(minionGame, minionPlayer.id)
  assert(!minionGame.gameOver, 'A Minion in play prevents end-of-turn deck-depletion victory')

  const powerGame = createGame('jian', 'brama')
  const powerPlayer = powerGame.players[0]!
  powerGame.currentTurn = powerPlayer.id
  powerGame.currentPhase = 'main'
  powerGame.nemesis.deck = []
  powerGame.nemesis.deckInstanceIds = undefined
  powerGame.nemesis.playArea = [{
    cardId: 'eye_of_nothing', cardType: 'power', placedAt: 1,
    instanceId: 'eye-of-nothing:victory-test', powerTokens: 2,
  }]
  resolveDrawPhase(powerGame, powerPlayer.id)
  assert(!powerGame.gameOver, 'A Power in play prevents end-of-turn deck-depletion victory')

  const nonEmptyGame = createGame('jian', 'brama')
  const nonEmptyPlayer = nonEmptyGame.players[0]!
  nonEmptyGame.currentTurn = nonEmptyPlayer.id
  nonEmptyGame.currentPhase = 'main'
  resolveDrawPhase(nonEmptyGame, nonEmptyPlayer.id)
  assert(!nonEmptyGame.gameOver, 'A non-empty Nemesis deck does not award deck-depletion victory')

  const nemesisTurnGame = createGame('jian', 'brama')
  nemesisTurnGame.currentTurn = 'nemesis'
  nemesisTurnGame.currentPhase = 'nemesis_main'
  nemesisTurnGame.nemesis.deck = []
  nemesisTurnGame.nemesis.deckInstanceIds = undefined
  nemesisTurnGame.nemesis.playArea = []
  nemesisTurnGame.nemesis.counters.fury = 0
  const nemesisMessages = advanceNemesisTurn(nemesisTurnGame)
  assert(nemesisTurnGame.gameOver, 'Deck depletion also wins at the end of the Nemesis turn')
  assertEqual(nemesisTurnGame.winner, 'players', 'The Nemesis turn ends in a player victory')
  assert(nemesisMessages.some(message => message.includes('no Minions or Powers remain')),
    'The Nemesis-turn victory is reported')

  const prophetGame = createGame(createTwoPlayerScenario(['jian', 'brama'], 'twice_dead_prophet'))
  const prophetPlayer = prophetGame.players[0]!
  prophetGame.currentTurn = prophetPlayer.id
  prophetGame.currentPhase = 'main'
  prophetGame.nemesis.deck = []
  prophetGame.nemesis.deckInstanceIds = undefined
  prophetGame.nemesis.playArea = []
  resolveDrawPhase(prophetGame, prophetPlayer.id)
  assert(prophetGame.gameOver && prophetGame.winner === 'nemesis',
    'A Nemesis with deckEmptyLoses still loses the players when its deck is empty')
}

function testEmptyNemesisDeckUnleashesThreeTimes(): void {
  const game = createGame('jian', 'brama')
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.nemesis.deck = []
  game.nemesis.deckInstanceIds = undefined
  game.nemesis.playArea = []
  game.nemesis.counters.fury = 0
  const messages = advanceNemesisTurn(game)
  assertEqual(game.nemesis.counters.fury, 3,
    'Drawing from an empty Nemesis deck performs Unleash three times instead')
  assertEqual(messages.filter(message => message.includes('gains 1 fury')).length, 3,
    'The Nemesis Unleash effect resolves exactly three times')
  assert(messages.some(message => message.includes('unleash three times')),
    'The empty-deck draw is logged as Unleash three times')

  const maskGame = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask'))
  const maskPlayer = maskGame.players[0]!
  maskGame.currentTurn = 'nemesis'
  maskGame.currentPhase = 'nemesis_main'
  maskGame.nemesis.deck = []
  maskGame.nemesis.deckInstanceIds = undefined
  maskGame.nemesis.playArea = []
  const initialCorruptions = maskGame.nemesis.corruptionDeck!.length
  const maskMessages = advanceNemesisTurn(maskGame)
  let resolutions = 0
  while (maskGame.pendingDecision) {
    const decision = maskGame.pendingDecision
    if (decision.kind !== 'select_player_target') throw new Error('Expected a player choice for Crooked Mask Unleash')
    maskMessages.push(...resolvePendingDecision(maskGame, decision.id, {
      kind: 'select_player_target', target: { kind: 'player', playerId: maskPlayer.id },
    }))
    resolutions++
  }
  assertEqual(resolutions, 3, 'Crooked Mask resolves its complete Unleash effect three times')
  assertEqual(maskGame.nemesis.corruptionDeck!.length, initialCorruptions - 3,
    'Each empty-deck Unleash grants one Corruption')
  assert(maskMessages.some(message => message.includes('unleash three times')),
    'Crooked Mask logs the empty-deck replacement draw')
}

testNemesisMainAndDrawOrder()
testDrawnCardsEnterWithFreshCounters()
testTurnEndDeckDepletionVictory()
testEmptyNemesisDeckUnleashesThreeTimes()
testNemesisResolutionIsSerializable()
testLethalGraveholdDamageStopsNemesisTurn()
testDarkConclusionWaitsBesideTurnOrderDeckUntilReset()
testResolvedPowerArrivesAtTheRightEndOfTheUpperRow()
testNemesisMainUsesTheVisibleRowOrder()
console.log('Stage 2 Nemesis phase and lifecycle tests passed.')
