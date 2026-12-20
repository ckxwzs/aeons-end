import {
  advanceNemesisTurn, castSpell, createGame, dealDamage, discardNemesisPower,
  getNemesisDiscardActions, prepSpell, resolveDrawPhase, resolveEffects, resolvePendingDecision,
} from '../engine'
import { addSubBoardToken } from '../engine/sub-board'
import {
  carapaceQueenSwarmEffects, createTwoPlayerScenario, getCard, getNemesisDefinition,
} from '../data'
import type { DamageTargetRef, GameState, NemesisCardDef, PendingDecisionAnswer } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function queenGame(difficulty: 'standard' | 'increased' = 'standard'): GameState {
  return createGame(createTwoPlayerScenario(['jian', 'brama'], 'carapace_queen', difficulty))
}

function setHusks(game: GameState, count: number, life = 1): void {
  game.nemesis.subBoardTokens = []
  game.nemesis.subBoardTokenCounter = 0
  for (let index = 1; index <= count; index++) {
    addSubBoardToken(game, 'husk', `h${index}`, `test-husk-${index}`, life)
  }
}

function husks(game: GameState) {
  return (game.nemesis.subBoardTokens ?? []).filter(token => token.tokenId === 'husk')
}

function nemesisEffects(cardId: string, trigger: 'immediately' | 'persistent' | 'power_resolved') {
  const card = getCard(cardId) as NemesisCardDef
  return (card.nemesisEffects ?? [])
    .filter(block => block.trigger === trigger)
    .flatMap(block => block.effects)
}

function pendingOf(game: GameState) {
  return game.pendingDecision
}

function answerNext(game: GameState, answer: PendingDecisionAnswer): string[] {
  const decision = game.pendingDecision
  assert(decision, 'A pending decision is required')
  return resolvePendingDecision(game, decision.id, answer)
}

function chooseOne(game: GameState, optionId: string): string[] {
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', `Expected choose_one, got ${decision?.kind}`)
  return answerNext(game, { kind: 'choose_one', optionId })
}

function testSetupAndDefinition(): void {
  const definition = getNemesisDefinition('carapace_queen')
  assertEqual(definition.hp, 60, 'Carapace Queen has 60 life')
  assertEqual(definition.difficultyLevel, 3, 'Carapace Queen has difficulty 3')
  const game = queenGame()
  assertEqual(game.nemesis.hp, 60, 'The game starts with Carapace Queen at 60 life')
  const tokens = husks(game)
  assertEqual(tokens.length, 2, 'Setup places two husks')
  assertEqual(tokens[0]!.regionId, 'h1', 'The first husk starts on h1')
  assertEqual(tokens[1]!.regionId, 'h2', 'The second husk starts on h2')
  assertEqual(tokens[0]!.lifeTokens, 1, 'Each husk has 1 life')
  assertEqual(tokens[0]!.maxLifeTokens, 1, 'Each husk has a maximum of 1 life')
  assertEqual(game.nemesis.deck.length, 24, 'The two-player deck has 3 tiers of 3 unique plus basic cards')
  for (const id of ['broodwomb', 'endless_throng', 'hatch', 'blot_the_sun', 'foul_multitudes', 'infest', 'legion_beacon', 'maggot_engine', 'spawn']) {
    assert(getCard(id).id === id, `${id} is registered`)
  }
}

function testUnleashAndHuskTrackOverflow(): void {
  const standard = queenGame()
  resolveEffects(standard, undefined, [{ kind: 'unleash' }])
  assertEqual(husks(standard).length, 4, 'Standard Unleash places two husks')
  assertEqual(husks(standard).map(token => token.regionId).join(','), 'h1,h2,h3,h4',
    'New husks use the next available spaces in order')

  const increased = queenGame('increased')
  resolveEffects(increased, undefined, [{ kind: 'unleash' }])
  assertEqual(husks(increased).length, 5, 'Increased difficulty Unleash places three husks')

  const full = queenGame()
  setHusks(full, 15)
  const graveholdBefore = full.gravehold.hp
  resolveEffects(full, undefined, [{ kind: 'unleash' }])
  assertEqual(husks(full).length, 15, 'The track never holds more than fifteen husks')
  assertEqual(full.gravehold.hp, graveholdBefore - 2, 'Each husk that cannot be placed deals 1 damage to Gravehold')
}

function testHusksAreMinionsAndDamageSpreading(): void {
  const game = queenGame()
  const player = game.players[0]!
  setHusks(game, 3)
  resolveEffects(game, player.id, [{ kind: 'deal_damage', amount: 2, target: 'sub_board_token' }])
  const targetDecision = game.pendingDecision
  assert(targetDecision?.kind === 'select_damage_target', 'Choosing a husk uses the normal damage target decision')
  const huskTarget = targetDecision.targets.find(target => target.kind === 'sub_board_token') as DamageTargetRef
  resolvePendingDecision(game, targetDecision.id, { kind: 'select_damage_target', target: huskTarget })
  assert(game.pendingDecision?.kind === 'choose_optional', 'Damage of 2 or more offers the damage-spread choice')
  const hpBefore = player.hp
  answerNext(game, { kind: 'choose_optional', accepted: false })
  assertEqual(player.hp, hpBefore, 'Declining the spread does not damage the player')
  assertEqual(husks(game).length, 2, 'Declining the spread deals the damage to the chosen husk only')

  const spreadGame = queenGame()
  const spreadPlayer = spreadGame.players[0]!
  setHusks(spreadGame, 3)
  resolveEffects(spreadGame, spreadPlayer.id, [{ kind: 'deal_damage', amount: 3, target: 'sub_board_token' }])
  const spreadTargetDecision = spreadGame.pendingDecision
  assert(spreadTargetDecision?.kind === 'select_damage_target', 'Spread test selects a husk')
  const spreadTarget = spreadTargetDecision.targets.find(target => target.kind === 'sub_board_token') as DamageTargetRef
  resolvePendingDecision(spreadGame, spreadTargetDecision.id, { kind: 'select_damage_target', target: spreadTarget })
  const spreadHp = spreadPlayer.hp
  answerNext(spreadGame, { kind: 'choose_optional', accepted: true })
  const allocation = spreadGame.pendingDecision
  assert(allocation?.kind === 'allocate_divided_damage', 'The player distributes the damage with the divided-damage decision')
  resolvePendingDecision(spreadGame, allocation.id, { kind: 'allocate_divided_damage', action: 'confirm' })
  assertEqual(spreadPlayer.hp, spreadHp - 1, 'Distributing costs the player 1 damage')
  assertEqual(husks(spreadGame).length, 0, 'Three distributed damage removes three one-life husks')

  const wide = queenGame()
  const widePlayer = wide.players[0]!
  setHusks(wide, 2)
  resolveEffects(wide, widePlayer.id, [{ kind: 'deal_damage', amount: 4, target: 'sub_board_token' }])
  const wideTargetDecision = wide.pendingDecision
  assert(wideTargetDecision?.kind === 'select_damage_target', 'Wide spread test selects a husk')
  const wideTarget = wideTargetDecision.targets.find(target => target.kind === 'sub_board_token') as DamageTargetRef
  resolvePendingDecision(wide, wideTargetDecision.id, { kind: 'select_damage_target', target: wideTarget })
  answerNext(wide, { kind: 'choose_optional', accepted: true })
  const wideAllocation = wide.pendingDecision
  assert(wideAllocation?.kind === 'allocate_divided_damage', 'Wide spread allocates the damage')
  resolvePendingDecision(wide, wideAllocation.id, { kind: 'allocate_divided_damage', action: 'confirm' })
  assertEqual(wide.pendingDecision, null, 'Spreading does not offer the spread choice again while resolving')
  assertEqual(husks(wide).length, 0, 'The distributed damage removes the remaining husks')
}

function testSwarmTiers(): void {
  const low = queenGame()
  setHusks(low, 2)
  resolveEffects(low, undefined, carapaceQueenSwarmEffects())
  assertEqual(husks(low).length, 6, 'Swarm 0-3 places four husks')

  const mid = queenGame()
  const midPlayer = mid.players[0]!
  setHusks(mid, 4)
  midPlayer.breaches[0]!.prepSpells = ['spark']
  midPlayer.breaches[0]!.preppedSpellInstanceIds = undefined
  resolveEffects(mid, undefined, carapaceQueenSwarmEffects())
  assertEqual(husks(mid).length, 6, 'Swarm 4-6 places two husks')
  assertEqual(midPlayer.breaches[0]!.prepSpells.length, 0, 'Swarm 4-6 discards a prepped spell')

  const high = queenGame()
  setHusks(high, 7)
  const gravehold = high.gravehold.hp
  resolveEffects(high, undefined, carapaceQueenSwarmEffects())
  assertEqual(high.gravehold.hp, gravehold - 5, 'Swarm 7-10 deals 5 damage to Gravehold')

  const lowest = queenGame()
  const first = lowest.players[0]!
  const second = lowest.players[1]!
  first.hp = 5
  second.hp = 10
  setHusks(lowest, 11)
  resolveEffects(lowest, undefined, carapaceQueenSwarmEffects())
  assertEqual(first.hp, 2, 'Swarm 11-12 deals 3 damage to the lowest-life player')
  const removeDecision = lowest.pendingDecision
  assert(removeDecision?.kind === 'choose_one', 'Discarding a husk pauses for the husk choice')
  const option = removeDecision.options.find(candidate => !candidate.disabled)!
  resolvePendingDecision(lowest, removeDecision.id, { kind: 'choose_one', optionId: option.id })
  assertEqual(husks(lowest).length, 10, 'Swarm 11-12 discards one husk')

  const lethal = queenGame()
  setHusks(lethal, 13)
  resolveEffects(lethal, undefined, carapaceQueenSwarmEffects())
  assert(lethal.gameOver, 'Swarm 13+ ends the game')
  assertEqual(lethal.winner, 'nemesis', 'Swarm 13+ makes the Nemesis win')
  assert(lethal.playersLostByRule === true, 'Swarm 13+ is recorded as a rule loss')
}

function testBroodwombAndHatch(): void {
  const game = queenGame()
  game.nemesis.playArea = [{
    cardId: 'broodwomb', cardType: 'minion', placedAt: 1, instanceId: 'broodwomb:1', lifeTokens: 5,
  }]
  setHusks(game, 2)
  const target: DamageTargetRef = {
    kind: 'minion', id: 'minion:1', placedAt: 1, cardId: 'broodwomb', label: 'Broodwomb',
  }
  dealDamage(game, target, 3)
  assertEqual(game.nemesis.playArea[0]!.lifeTokens, 5, 'Broodwomb prevents all damage while a husk is in play')
  setHusks(game, 0)
  dealDamage(game, target, 3)
  assertEqual(game.nemesis.playArea[0]!.lifeTokens, 2, 'Broodwomb takes damage once no husks remain')

  const hatch = queenGame()
  setHusks(hatch, 2)
  hatch.turnOrderDiscard = ['jian', 'brama', 'nemesis']
  resolveEffects(hatch, undefined, nemesisEffects('hatch', 'immediately'), 'hatch')
  assertEqual(husks(hatch).length, 5, 'Hatch places one husk per turn order card in the turn order discard pile')

  const broodwomb = queenGame()
  setHusks(broodwomb, 2)
  resolveEffects(broodwomb, undefined, nemesisEffects('broodwomb', 'persistent'), 'broodwomb')
  assertEqual(husks(broodwomb).length, 3, 'Broodwomb Persistent places a husk')
}

function testFoulMultitudesLifeAndEndOfTurnHealing(): void {
  const game = queenGame()
  game.nemesis.playArea = [{
    cardId: 'foul_multitudes', cardType: 'power', placedAt: 1, instanceId: 'foul_multitudes:1', powerTokens: 3,
  }]
  setHusks(game, 2)
  const freshTarget: DamageTargetRef = {
    kind: 'sub_board_token', id: 'sub-board:sub-board-token:1',
    instanceId: game.nemesis.subBoardTokens![0]!.instanceId, tokenId: 'husk', regionId: 'h1', label: 'husk h1',
  }
  resolveEffects(game, game.players[0]!.id, [{
    kind: 'place_sub_board_token', tokenId: 'husk', regionId: 'next_available', amount: 1,
  }])
  const third = husks(game).find(token => token.regionId === 'h3')!
  assertEqual(third.lifeTokens, 2, 'Husks enter play with 2 life while Foul Multitudes is in play')

  dealDamage(game, freshTarget, 1)
  const h1 = husks(game).find(token => token.regionId === 'h1')!
  assertEqual(h1.lifeTokens, 1, 'A husk can be damaged down to 1 life')
  resolveDrawPhase(game, game.players[0]!.id)
  assertEqual(h1.lifeTokens, 2, 'Damaged husks heal to full life at the end of a player turn')

  dealDamage(game, freshTarget, 1)
  assertEqual(h1.lifeTokens, 1, 'The husk is damaged again before the Nemesis turn')
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_draw'
  game.nemesisResolution = { step: 'complete', mainQueue: [], mainIndex: 0 }
  advanceNemesisTurn(game)
  assertEqual(h1.lifeTokens, 2, 'Damaged husks heal to full life at the end of a Nemesis turn')

  game.nemesis.playArea = []
  setHusks(game, 2, 2)
  const h1Target: DamageTargetRef = {
    kind: 'sub_board_token', id: 'sub-board:test-husk-1',
    instanceId: 'test-husk-1', tokenId: 'husk', regionId: 'h1', label: 'husk h1',
  }
  dealDamage(game, h1Target, 1)
  assertEqual(husks(game).length, 1, 'Husks return to 1 life as soon as Foul Multitudes leaves play')
}

function testInfestAndLegionBeacon(): void {
  const infest = queenGame()
  const victim = infest.players[0]!
  setHusks(infest, 2)
  resolveEffects(infest, undefined, nemesisEffects('infest', 'immediately'), 'infest')
  assert(infest.pendingDecision?.kind === 'choose_one', 'Infest asks the players to choose a mode')
  chooseOne(infest, 'damage')
  const targetDecision = pendingOf(infest)
  assert(targetDecision?.kind === 'select_player_target', 'Infest asks which player suffers 4 damage')
  resolvePendingDecision(infest, targetDecision.id, {
    kind: 'select_player_target', target: { kind: 'player', playerId: victim.id },
  })
  assertEqual(victim.hp, victim.maxHp - 4, 'The damage mode makes a chosen player suffer 4 damage')

  const beacon = queenGame()
  setHusks(beacon, 5)
  const gravehold = beacon.gravehold.hp
  resolveEffects(beacon, undefined, nemesisEffects('legion_beacon', 'power_resolved'), 'legion_beacon')
  assertEqual(beacon.gravehold.hp, gravehold - 6, 'Legion Beacon deals 2 damage per husk discarded')
  assertEqual(husks(beacon).length, 6, 'After discarding half (3), Swarm 0-3 places 4 husks')
}

function testMaggotEngineBlotTheSunAndSpawn(): void {
  const maggot = queenGame()
  setHusks(maggot, 2)
  maggot.nemesis.playArea = [{
    cardId: 'maggot_engine', cardType: 'minion', placedAt: 1,
    instanceId: 'maggot_engine:1', lifeTokens: 0,
  }]
  resolveEffects(maggot, undefined, nemesisEffects('maggot_engine', 'immediately'), 'maggot_engine')
  assertEqual(husks(maggot).length, 8, 'Maggot Engine Unleashes three times (six new husks)')
  assertEqual(maggot.nemesis.playArea[0]!.lifeTokens, 16, 'Maggot Engine life becomes twice the husks in play')

  const blot = queenGame()
  const player = blot.players[0]!
  blot.currentTurn = player.id
  blot.currentPhase = 'main'
  player.charge = 4
  blot.nemesis.playArea = [{
    cardId: 'blot_the_sun', cardType: 'power', placedAt: 1,
    instanceId: 'blot_the_sun:1', powerTokens: 2,
  }]
  const action = getNemesisDiscardActions(blot, player.id)[0]
  assert(action, 'Blot the Sun exposes a To Discard action when the player has 4 charges')
  discardNemesisPower(blot, player.id, action.instanceId)
  assertEqual(player.charge, 0, 'Discarding Blot the Sun costs 4 charges')
  assertEqual(blot.nemesis.playArea.length, 0, 'Paid Blot the Sun leaves play')

  const spawn = queenGame()
  const spawnPlayer = spawn.players[0]!
  setHusks(spawn, 4)
  spawnPlayer.breaches[0]!.prepSpells = ['spark']
  spawnPlayer.breaches[0]!.preppedSpellInstanceIds = undefined
  resolveEffects(spawn, undefined, nemesisEffects('spawn', 'immediately'), 'spawn')
  assertEqual(husks(spawn).length, 8, 'Spawn resolves Swarm, Unleash, then Swarm again')
}

function testEmptyDeckVictoryConsidersHusks(): void {
  const game = queenGame()
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.nemesis.deck = []
  game.nemesis.deckInstanceIds = undefined
  game.nemesis.playArea = []
  resolveDrawPhase(game, player.id)
  assert(!game.gameOver, 'Husks count as Minions and prevent empty-deck victory')

  setHusks(game, 0)
  game.currentTurn = player.id
  game.currentPhase = 'main'
  resolveDrawPhase(game, player.id)
  assert(game.gameOver && game.winner === 'players', 'Empty Nemesis deck wins once no husks remain')
}

function testSpellCastAgainstHusksThroughNormalFlow(): void {
  const game = queenGame()
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  const breach = player.breaches[0]!
  breach.opened = true
  setHusks(game, 2)
  player.hand = ['spark', 'crystal']
  assert(prepSpell(game, player.id, 'spark', breach.index, 0)?.includes('Prepped'), 'Spark can be prepped')
  castSpell(game, player.id, breach.index, 0)
  const targetDecision = game.pendingDecision
  assert(targetDecision?.kind === 'select_damage_target', 'Spark asks for a damage target among enemies')
  const huskTarget = targetDecision.targets.find(target => target.kind === 'sub_board_token') as DamageTargetRef
  assert(huskTarget, 'Husks are valid spell damage targets')
  resolvePendingDecision(game, targetDecision.id, { kind: 'select_damage_target', target: huskTarget })
  assertEqual(husks(game).length, 1, 'One damage removes one 1-life husk without an extra prompt')
}

testSetupAndDefinition()
testUnleashAndHuskTrackOverflow()
testHusksAreMinionsAndDamageSpreading()
testSwarmTiers()
testBroodwombAndHatch()
testFoulMultitudesLifeAndEndOfTurnHealing()
testInfestAndLegionBeacon()
testMaggotEngineBlotTheSunAndSpawn()
testEmptyDeckVictoryConsidersHusks()
testSpellCastAgainstHusksThroughNormalFlow()

console.log('Season 1 Carapace Queen tests passed')
