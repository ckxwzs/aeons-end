import {
  advanceNemesisTurn, castSpell, createGame, damageNemesis, dealDamage, discardNemesisPower,
  getNemesisDiscardActions, prepSpell, resolveDrawPhase, resolveEffects, resolvePendingDecision,
} from '../engine'
import { addSubBoardToken } from '../engine/sub-board'
import { createTwoPlayerScenario } from '../data'
import type { DamageTargetRef, GameState, NemesisCardInPlay, PendingDecision, PendingDecisionAnswer } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function queenGame(
  mages: [string, string] = ['jian', 'brama'],
  difficulty: 'standard' | 'increased' = 'standard',
): GameState {
  return createGame(createTwoPlayerScenario(mages, 'carapace_queen', difficulty))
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

function prepareNemesisTurn(game: GameState, deck: string[]): void {
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.nemesisResolution = null
  game.nemesis.deck = [...deck]
  game.nemesis.deckInstanceIds = undefined
  game.turnOrderDiscard = []
}

function unexpectedDecision(decision: PendingDecision): PendingDecisionAnswer {
  throw new Error(`Unexpected decision: ${decision.kind} ${decision.prompt}`)
}

function driveNemesisTurn(
  game: GameState,
  answer: (decision: PendingDecision) => PendingDecisionAnswer = unexpectedDecision,
): string[] {
  const messages: string[] = []
  let started = false
  for (let step = 0; step < 400; step++) {
    if (game.gameOver) break
    const decision = game.pendingDecision
    if (decision) {
      if (decision.kind === 'confirm_nemesis_draw') {
        messages.push(...resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_draw', accepted: true }))
      } else if (decision.kind === 'confirm_nemesis_effect') {
        messages.push(...resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_effect', accepted: true }))
      } else {
        messages.push(...resolvePendingDecision(game, decision.id, answer(decision)))
      }
      continue
    }
    if (started && !game.nemesisResolution) break
    assert(!game.pendingEffect, 'A pending effect without a decision must not exist')
    const batch = advanceNemesisTurn(game)
    messages.push(...batch)
    started = true
    if (!game.pendingDecision && !game.nemesisResolution) break
    if (batch.length === 0 && !game.pendingDecision) break
  }
  return messages
}

function prepForTest(game: GameState, playerIndex = 0, cardId = 'spark', breachIndex?: number): void {
  const player = game.players[playerIndex]!
  const breach = breachIndex === undefined
    ? player.breaches.find(candidate => candidate.present !== false)!
    : player.breaches.find(candidate => candidate.index === breachIndex)!
  breach.opened = true
  breach.prepSpells = [cardId]
  breach.preppedSpellInstanceIds = undefined
}

function huskTarget(token: NonNullable<ReturnType<typeof husks>[number]>): DamageTargetRef {
  return {
    kind: 'sub_board_token',
    id: `sub-board:${token.instanceId}`,
    instanceId: token.instanceId,
    tokenId: 'husk',
    regionId: token.regionId,
    label: `husk ${token.regionId}`,
  }
}

function openPlayCard(game: GameState, cardId: string, index: number, extra: Partial<NemesisCardInPlay> = {}): NemesisCardInPlay {
  const card: NemesisCardInPlay = {
    cardId,
    cardType: cardId === 'endless_throng' || cardId === 'hatch' || cardId === 'infest' || cardId === 'spawn'
      ? 'attack'
      : cardId === 'broodwomb' || cardId === 'maggot_engine' ? 'minion' : 'power',
    placedAt: index,
    instanceId: `${cardId}:${index}`,
    enteredOnNemesisTurn: 0,
    ...extra,
  }
  game.nemesis.playArea.push(card)
  return card
}

function beginDrawStep(game: GameState, cardId: string): void {
  prepareNemesisTurn(game, [cardId, 'hatch'])
  advanceNemesisTurn(game)
  const drawDecision = game.pendingDecision
  assert(drawDecision?.kind === 'confirm_nemesis_draw', 'Nemesis draw must be confirmed first')
  resolvePendingDecision(game, drawDecision.id, { kind: 'confirm_nemesis_draw', accepted: true })
  advanceNemesisTurn(game)
}

function testRealDrawsEndlessThrongAndHatch(): void {
  const endless = queenGame()
  setHusks(endless, 7)
  prepareNemesisTurn(endless, ['endless_throng', 'hatch'])
  const gravehold = endless.gravehold.hp
  driveNemesisTurn(endless)
  assertEqual(husks(endless).length, 7, 'Drawn Endless Throng resolves Swarm against the current husks')
  assertEqual(gravehold - endless.gravehold.hp, 5, 'Swarm 7-10 damages Gravehold for 5')
  assert(endless.nemesis.discard.includes('endless_throng'), 'Resolved Endless Throng is discarded')
  assertEqual(endless.nemesis.playArea.length, 0, 'Attack leaves play after resolving')
  assertEqual(endless.nemesis.deck[0], 'hatch', 'Only the top Nemesis card is drawn')

  const hatch = queenGame()
  setHusks(hatch, 2)
  prepareNemesisTurn(hatch, ['hatch', 'endless_throng'])
  hatch.turnOrderDiscard = ['wave1_JIAN', 'wave1_BRAMA', 'nemesis', 'wave1_JIAN']
  driveNemesisTurn(hatch)
  assertEqual(husks(hatch).length, 6, 'Drawn Hatch places one husk per turn order card in the discard pile')
  assert(hatch.nemesis.discard.includes('hatch'), 'Resolved Hatch is discarded')
  assertEqual(hatch.nemesis.playArea.length, 0, 'Hatch leaves play after resolving')
}

function testInfestRealDrawPauseRecalculationAndSaveBoundary(): void {
  const game = queenGame()
  setHusks(game, 11)
  game.players[0]!.hp = 8
  game.players[1]!.hp = 10
  beginDrawStep(game, 'infest')
  assert(game.pendingDecision?.kind === 'choose_one', 'Infest asks for its mode before resolving')
  const modeDecision = game.pendingDecision
  assert(modeDecision.options.some(option => option.id === 'swarm_twice'), 'Infest exposes Swarms twice')

  let active = JSON.parse(JSON.stringify(game)) as GameState
  resolvePendingDecision(active, active.pendingDecision!.id, { kind: 'choose_one', optionId: 'swarm_twice' })
  const huskDecision = active.pendingDecision
  assert(huskDecision?.kind === 'choose_one', 'Swarm 11-12 pauses for the husk discard choice')
  assert(!huskDecision.options.some(option => option.id === 'swarm_twice'), 'Husk removal is a separate decision')
  assertEqual(husks(active).length, 11, 'First Swarm removes its husk only after the choice')
  assertEqual(active.players[0]!.hp, 5, 'Lowest-life player suffers 3 from Swarm 11-12')

  active = JSON.parse(JSON.stringify(active)) as GameState
  const removeOption = active.pendingDecision!.kind === 'choose_one'
    ? active.pendingDecision!.options.find(option => !option.disabled)!
    : undefined
  assert(removeOption, 'A husk removal option is available')
  const gravehold = active.gravehold.hp
  resolvePendingDecision(active, active.pendingDecision!.id, { kind: 'choose_one', optionId: removeOption.id })
  assertEqual(husks(active).length, 10, 'First Swarm discards one husk before the second Swarm')
  assertEqual(gravehold - active.gravehold.hp, 5, 'Second Swarm recounts to 10 husks and uses 7-10')
  assertEqual(active.pendingDecision, null, 'Infest finishes resolving after the second Swarm')
  assert(active.nemesis.discard.includes('infest'), 'Resolved Infest is discarded')
  assertEqual(active.nemesis.playArea.length, 0, 'Infest leaves play')

  const damageGame = queenGame()
  setHusks(damageGame, 2)
  beginDrawStep(damageGame, 'infest')
  const damageMode = damageGame.pendingDecision
  assert(damageMode?.kind === 'choose_one', 'Infest mode choice is pending')
  resolvePendingDecision(damageGame, damageMode.id, { kind: 'choose_one', optionId: 'damage' })
  const playerDecision = damageGame.pendingDecision
  assert(playerDecision?.kind === 'select_player_target', 'Any-player damage asks which player suffers 4')
  const victim = damageGame.players[1]!
  resolvePendingDecision(damageGame, playerDecision.id, {
    kind: 'select_player_target', target: { kind: 'player', playerId: victim.id },
  })
  assertEqual(victim.hp, victim.maxHp - 4, 'Infest damage mode deals 4 to the chosen player')
  assertEqual(damageGame.players[0]!.hp, damageGame.players[0]!.maxHp, 'Other player is unharmed')
  assert(damageGame.nemesis.discard.includes('infest'), 'Infest damage mode still discards the attack')
}

function testSpawnRealDrawRecalculationLossAndIncreasedDifficulty(): void {
  const lethal = queenGame()
  setHusks(lethal, 12)
  prepareNemesisTurn(lethal, ['spawn', 'hatch'])
  const messages = driveNemesisTurn(lethal, decision => {
    if (decision.kind === 'select_player_target') {
      return { kind: 'select_player_target', target: { kind: 'player', playerId: lethal.players[1]!.id } }
    }
    if (decision.kind === 'choose_one') {
      return { kind: 'choose_one', optionId: decision.options.find(option => !option.disabled)!.id }
    }
    return unexpectedDecision(decision)
  })
  assert(lethal.gameOver, 'Spawn second Swarm can end the game')
  assertEqual(lethal.winner, 'nemesis', 'Swarm 13+ makes the Nemesis win')
  assert(lethal.playersLostByRule === true, 'Swarm 13+ is recorded as a rule loss')
  assertEqual(husks(lethal).length, 13, 'Spawn leaves thirteen husks when the loss triggers')
  assertEqual(lethal.players[0]!.hp, 10, 'Unchosen tied player is not damaged')
  assertEqual(lethal.players[1]!.hp, 7, 'Chosen tied player suffers Swarm 11-12 damage')
  assert(lethal.nemesis.discard.includes('spawn'), 'Lethal Spawn is discarded')
  assertEqual(lethal.nemesis.playArea.length, 0, 'Lethal Spawn leaves play')
  assert(messages.length > 0, 'Spawn resolution emits logs')

  const increased = queenGame(['jian', 'brama'], 'increased')
  setHusks(increased, 9)
  increased.players[0]!.hp = 8
  increased.players[1]!.hp = 10
  prepareNemesisTurn(increased, ['spawn', 'hatch'])
  const gravehold = increased.gravehold.hp
  driveNemesisTurn(increased, decision => {
    if (decision.kind === 'choose_one') {
      return { kind: 'choose_one', optionId: decision.options.find(option => !option.disabled)!.id }
    }
    if (decision.kind === 'select_player_target') {
      return { kind: 'select_player_target', target: { kind: 'player', playerId: increased.players[0]!.id } }
    }
    return unexpectedDecision(decision)
  })
  assertEqual(gravehold - increased.gravehold.hp, 5, 'Increased Spawn first Swarm uses the original 9 husks')
  assertEqual(husks(increased).length, 11, 'Increased Unleash adds three husks (12) before Swarm discards one')
  assertEqual(increased.players[0]!.hp, 5, 'Increased Spawn second Swarm reaches 11-12 and damages the lowest-life player')
  assert(increased.nemesis.discard.includes('spawn'), 'Increased Spawn is discarded')
}

function testBlotTheSunPowerLifecycleAndToDiscard(): void {
  const game = queenGame()
  setHusks(game, 2)
  prepareNemesisTurn(game, ['blot_the_sun', 'hatch'])
  driveNemesisTurn(game)
  const entered = game.nemesis.playArea.find(card => card.cardId === 'blot_the_sun')
  assert(entered, 'Blot the Sun enters play when drawn')
  assertEqual(entered.powerTokens, 2, 'Blot the Sun enters with two power tokens')
  assertEqual(husks(game).length, 2, 'Blot the Sun has no immediate husk effect')

  prepareNemesisTurn(game, ['hatch', 'hatch'])
  driveNemesisTurn(game)
  const waiting = game.nemesis.playArea.find(card => card.cardId === 'blot_the_sun')
  assert(waiting, 'Blot the Sun remains in play after one main phase')
  assertEqual(waiting.powerTokens, 1, 'Blot the Sun loses one power token on the next Nemesis turn')

  setHusks(game, 4)
  prepForTest(game, 0, 'spark')
  prepForTest(game, 1, 'spark')
  prepareNemesisTurn(game, ['hatch', 'hatch'])
  const gravehold = game.gravehold.hp
  let discardChoices = 0
  driveNemesisTurn(game, decision => {
    if (decision.kind === 'select_prepped_spells') {
      discardChoices++
      return { kind: 'select_prepped_spells', choices: [decision.candidates[0]!] }
    }
    return unexpectedDecision(decision)
  })
  assertEqual(discardChoices, 1, 'Blot the Sun power resolution pauses when Swarm 4-6 must discard a prepped spell')
  assertEqual(gravehold - game.gravehold.hp, 5, 'Blot the Sun second Swarm recounts to 8 husks and uses 7-10')
  assertEqual(husks(game).length, 8, 'Blot the Sun resolves Swarm (4->6), Unleash (8), then Swarm again')
  assert(!game.nemesis.playArea.some(card => card.cardId === 'blot_the_sun'), 'Depleted Blot the Sun leaves play')
  assert(game.nemesis.discard.includes('blot_the_sun'), 'Depleted Blot the Sun is discarded')

  const discardGame = queenGame()
  const discardPlayer = discardGame.players[0]!
  discardGame.currentTurn = discardPlayer.id
  discardGame.currentPhase = 'main'
  openPlayCard(discardGame, 'blot_the_sun', 1, { powerTokens: 2 })
  discardPlayer.charge = 3
  assertEqual(getNemesisDiscardActions(discardGame, discardPlayer.id).length, 0,
    'Blot the Sun To Discard requires four charges')
  discardPlayer.charge = 4
  const actions = getNemesisDiscardActions(discardGame, discardPlayer.id)
  assertEqual(actions.length, 1, 'Blot the Sun can be discarded with four charges')
  discardNemesisPower(discardGame, discardPlayer.id, actions[0]!.instanceId)
  assertEqual(discardPlayer.charge, 0, 'Discarding Blot the Sun loses four charges')
  assertEqual(discardGame.nemesis.playArea.length, 0, 'Discarded Blot the Sun leaves play without resolving')
  assert(discardGame.nemesis.discard.includes('blot_the_sun'), 'To Discard sends Blot the Sun to the Nemesis discard')
}

function testFoulMultitudesTwoLifeRecoveryAndDeparture(): void {
  const game = queenGame()
  setHusks(game, 2)
  prepareNemesisTurn(game, ['foul_multitudes', 'hatch'])
  driveNemesisTurn(game)
  const entered = game.nemesis.playArea.find(card => card.cardId === 'foul_multitudes')
  assert(entered, 'Foul Multitudes enters play')
  assertEqual(entered.powerTokens, 3, 'Foul Multitudes enters with three power tokens')
  assertEqual(husks(game).length, 4, 'Foul Multitudes immediate Unleash places two husks')
  assert(husks(game).every(token => token.lifeTokens === 2 && token.maxLifeTokens === 2),
    'All husks in play, including pre-existing husks, have two life while Foul Multitudes is in play')

  const firstHusk = husks(game)[0]!
  dealDamage(game, huskTarget(firstHusk), 1)
  assertEqual(husks(game).find(token => token.instanceId === firstHusk.instanceId)!.lifeTokens, 1,
    'One damage leaves a two-life husk at one life')
  resolveDrawPhase(game, game.players[0]!.id)
  assertEqual(husks(game).find(token => token.instanceId === firstHusk.instanceId)!.lifeTokens, 2,
    'Damaged husks heal to full life at the end of a player turn')

  dealDamage(game, huskTarget(husks(game)[0]!), 1)
  prepareNemesisTurn(game, ['hatch', 'hatch'])
  driveNemesisTurn(game)
  const afterTurn2 = game.nemesis.playArea.find(card => card.cardId === 'foul_multitudes')
  assert(afterTurn2, 'Foul Multitudes remains in play')
  assertEqual(afterTurn2.powerTokens, 2, 'Foul Multitudes loses one power token on the next Nemesis turn')
  assert(husks(game).every(token => token.lifeTokens === 2),
    'Damaged husks heal to full life at the end of a Nemesis turn')

  prepareNemesisTurn(game, ['hatch', 'hatch'])
  driveNemesisTurn(game)
  assertEqual(game.nemesis.playArea.find(card => card.cardId === 'foul_multitudes')!.powerTokens, 1,
    'Foul Multitudes power countdown reaches one token')

  dealDamage(game, huskTarget(husks(game)[0]!), 1)
  prepareNemesisTurn(game, ['hatch', 'hatch'])
  driveNemesisTurn(game)
  assert(!game.nemesis.playArea.some(card => card.cardId === 'foul_multitudes'),
    'Depleted Foul Multitudes leaves play after its power effect')
  assert(game.nemesis.discard.includes('foul_multitudes'), 'Foul Multitudes enters the Nemesis discard')
  assertEqual(husks(game).length, 6, 'Foul Multitudes power Swarm at 4 husks discards none available and places two')
  assert(husks(game).every(token => token.lifeTokens === 1 && token.maxLifeTokens === 1),
    'As soon as Foul Multitudes leaves play husks return to one life, including previously damaged husks')
}

function testLegionBeaconAndMaggotEngine(): void {
  const beacon = queenGame()
  setHusks(beacon, 2)
  prepareNemesisTurn(beacon, ['legion_beacon', 'hatch'])
  driveNemesisTurn(beacon)
  const beaconInPlay = beacon.nemesis.playArea.find(card => card.cardId === 'legion_beacon')
  assert(beaconInPlay, 'Legion Beacon enters play')
  assertEqual(beaconInPlay.powerTokens, 2, 'Legion Beacon enters with two power tokens')
  assertEqual(husks(beacon).length, 6, 'Legion Beacon immediate Unleash twice places four husks')

  prepareNemesisTurn(beacon, ['hatch', 'hatch'])
  driveNemesisTurn(beacon)
  assertEqual(beacon.nemesis.playArea.find(card => card.cardId === 'legion_beacon')!.powerTokens, 1,
    'Legion Beacon loses one power token on the next Nemesis turn')

  prepareNemesisTurn(beacon, ['hatch', 'hatch'])
  const gravehold = beacon.gravehold.hp
  driveNemesisTurn(beacon)
  assertEqual(gravehold - beacon.gravehold.hp, 6, 'Legion Beacon discards half (3) and deals 2 damage each to Gravehold')
  assertEqual(husks(beacon).length, 7, 'Legion Beacon Swarm then recounts three remaining husks and places four')
  assert(!beacon.nemesis.playArea.some(card => card.cardId === 'legion_beacon'), 'Legion Beacon leaves play after resolving')
  assert(beacon.nemesis.discard.includes('legion_beacon'), 'Legion Beacon is discarded')

  const beaconIncreased = queenGame(['jian', 'brama'], 'increased')
  setHusks(beaconIncreased, 2)
  prepareNemesisTurn(beaconIncreased, ['legion_beacon', 'hatch'])
  driveNemesisTurn(beaconIncreased)
  assertEqual(husks(beaconIncreased).length, 8, 'Increased Legion Beacon Unleash twice places six husks')

  const maggot = queenGame()
  setHusks(maggot, 2)
  prepareNemesisTurn(maggot, ['maggot_engine', 'hatch'])
  const maggotGravehold = maggot.gravehold.hp
  driveNemesisTurn(maggot)
  const engine = maggot.nemesis.playArea.find(card => card.cardId === 'maggot_engine')
  assert(engine, 'Maggot Engine enters play')
  assertEqual(husks(maggot).length, 8, 'Maggot Engine immediate Unleash three times places six husks')
  assertEqual(engine.lifeTokens, 16, 'Maggot Engine life equals twice the eight husks in play')
  assertEqual(maggotGravehold - maggot.gravehold.hp, 0, 'Maggot Engine does not resolve its persistent on the turn it enters')

  prepareNemesisTurn(maggot, ['hatch', 'hatch'])
  driveNemesisTurn(maggot)
  assertEqual(maggotGravehold - maggot.gravehold.hp, 5, 'Maggot Engine persistent Swarm resolves on the next Nemesis turn')
  assertEqual(husks(maggot).length, 8, 'Persistent Swarm at 8 husks leaves the count unchanged')

  setHusks(maggot, 11)
  maggot.players[0]!.hp = 8
  maggot.players[1]!.hp = 10
  prepareNemesisTurn(maggot, ['hatch', 'hatch'])
  driveNemesisTurn(maggot, decision => {
    if (decision.kind === 'select_player_target') {
      return { kind: 'select_player_target', target: { kind: 'player', playerId: maggot.players[0]!.id } }
    }
    if (decision.kind === 'choose_one') {
      return { kind: 'choose_one', optionId: decision.options.find(option => !option.disabled)!.id }
    }
    return unexpectedDecision(decision)
  })
  assertEqual(maggot.players[0]!.hp, 5, 'Maggot Engine persistent Swarm 11-12 damages the lowest-life player')
  assertEqual(husks(maggot).length, 10, 'Maggot Engine persistent Swarm discards one husk')

  const loss = queenGame()
  setHusks(loss, 13)
  openPlayCard(loss, 'maggot_engine', 1, { lifeTokens: 26 })
  const blot = openPlayCard(loss, 'blot_the_sun', 2, { powerTokens: 1 })
  prepareNemesisTurn(loss, ['hatch', 'hatch'])
  driveNemesisTurn(loss)
  assert(loss.gameOver, 'Maggot Engine persistent Swarm 13+ ends the game')
  assertEqual(loss.winner, 'nemesis', 'Maggot Engine Swarm 13+ makes the Nemesis win')
  assert(loss.playersLostByRule === true, 'Maggot Engine Swarm 13+ is a rule loss')
  assertEqual(loss.nemesis.playArea.find(card => card.instanceId === blot.instanceId)!.powerTokens, 1,
    'Main phase stops after Swarm 13+ loss before later powers resolve')
  assert(!loss.nemesis.discard.includes('blot_the_sun'), 'Later powers are not discarded after the loss')
}

function testBroodwombImmunityPersistentAndRealSpell(): void {
  const game = queenGame()
  setHusks(game, 2)
  prepareNemesisTurn(game, ['broodwomb', 'hatch'])
  driveNemesisTurn(game)
  const broodwomb = game.nemesis.playArea.find(card => card.cardId === 'broodwomb')
  assert(broodwomb, 'Broodwomb enters play')
  assertEqual(broodwomb.lifeTokens, 5, 'Broodwomb enters with five life')
  assertEqual(husks(game).length, 2, 'Broodwomb does not resolve persistent on the turn it enters')

  prepareNemesisTurn(game, ['hatch', 'hatch'])
  driveNemesisTurn(game)
  assertEqual(husks(game).length, 3, 'Broodwomb persistent places one husk on the next Nemesis turn')

  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  const breach = player.breaches.find(candidate => candidate.present !== false && candidate.index === 1)!
  breach.opened = true
  player.hand = ['spark', 'crystal']
  assert(prepSpell(game, player.id, 'spark', breach.index, 0)?.includes('Prepped'), 'Spark is prepped for the real cast')
  castSpell(game, player.id, breach.index, 0)
  const targetDecision = game.pendingDecision
  assert(targetDecision?.kind === 'select_damage_target', 'Spell asks for a damage target')
  const broodwombTarget = targetDecision.targets.find(target =>
    target.kind === 'minion' && target.cardId === 'broodwomb')
  assert(broodwombTarget, 'Broodwomb is a valid minion target')
  resolvePendingDecision(game, targetDecision.id, { kind: 'select_damage_target', target: broodwombTarget })
  assertEqual(game.nemesis.playArea.find(card => card.cardId === 'broodwomb')!.lifeTokens, 5,
    'Broodwomb prevents all spell damage while a husk is in play')

  setHusks(game, 0)
  dealDamage(game, broodwombTarget, 2)
  assertEqual(game.nemesis.playArea.find(card => card.cardId === 'broodwomb')!.lifeTokens, 3,
    'Broodwomb takes damage once no husks remain')
  resolveEffects(game, undefined, [{
    kind: 'place_sub_board_token', tokenId: 'husk', regionId: 'next_available', amount: 1,
  }])
  dealDamage(game, broodwombTarget, 1)
  assertEqual(game.nemesis.playArea.find(card => card.cardId === 'broodwomb')!.lifeTokens, 3,
    'Broodwomb immunity returns when a new husk enters play')
}

function testHuskActualDamageSpreadAndTriggers(): void {
  let game = queenGame(['malastar', 'brama'])
  const malastar = game.players[0]!
  game.currentTurn = malastar.id
  game.currentPhase = 'main'
  const breach2 = malastar.breaches.find(breach => breach.index === 2)!
  const breach3 = malastar.breaches.find(breach => breach.index === 3)!
  breach2.opened = true
  breach3.opened = true
  malastar.hand = ['immolate', 'spectral_echo', 'crystal']
  assert(prepSpell(game, malastar.id, 'immolate', 2, 0)?.includes('Prepped'), 'Immolate is prepped on Breach II')
  assert(prepSpell(game, malastar.id, 'spectral_echo', 3, 0)?.includes('Prepped'), 'Spectral Echo is prepped on Breach III')
  setHusks(game, 3)
  castSpell(game, malastar.id, 3, 0)
  const targetDecision = game.pendingDecision
  assert(targetDecision?.kind === 'select_damage_target', 'Spectral Echo asks for a damage target')
  const huskChoice = targetDecision.targets.find(target => target.kind === 'sub_board_token')
  assert(huskChoice, 'A husk can be targeted by a spell')
  resolvePendingDecision(game, targetDecision.id, { kind: 'select_damage_target', target: huskChoice })
  const spreadChoice = game.pendingDecision
  assert(spreadChoice?.kind === 'choose_optional', 'Dealing 3 damage to a husk offers the spread choice')
  assertEqual(spreadChoice.promptKey, 'engine.queen.distributeHuskDamage.prompt', 'Spread uses the Queen prompt key')
  resolvePendingDecision(game, spreadChoice.id, { kind: 'choose_optional', accepted: true })
  assertEqual(malastar.hp, 9, 'Spreading costs the damaging player 1 damage')
  assertEqual(malastar.charge, 1, 'Suffering the spread cost triggers Malastar prepped Immolate')
  assertEqual(malastar.breaches.find(breach => breach.index === 2)!.prepSpells[0], 'immolate',
    'Immolate remains prepped after its suffer trigger')
  assertEqual(game.pendingDecision?.kind, 'allocate_divided_damage', 'Spread continues to divided damage allocation')
  assertEqual(game.pendingEffect?.dividedDamageAllocation?.total, 3, 'Breach III bonus is included in distributed damage')
  game = JSON.parse(JSON.stringify(game)) as GameState
  resolvePendingDecision(game, game.pendingDecision!.id, { kind: 'allocate_divided_damage', action: 'confirm' })
  assertEqual(husks(game).length, 0, 'Three distributed damage kills three one-life husks')
  const echoChoice = game.pendingDecision
  assert(echoChoice?.kind === 'choose_optional', 'Spectral Echo continues its optional hand effect after damage')
  resolvePendingDecision(game, echoChoice.id, { kind: 'choose_optional', accepted: false })
  assertEqual(game.pendingDecision, null, 'Spell cast completes cleanly')
  assert(game.players[0]!.discard.includes('spectral_echo'), 'Cast Spectral Echo is discarded')

  const decline = queenGame()
  const decliner = decline.players[0]!
  decline.currentTurn = decliner.id
  decline.currentPhase = 'main'
  const declineBreach = decliner.breaches.find(breach => breach.index === 3)!
  declineBreach.opened = true
  decliner.hand = ['spark', 'crystal']
  assert(prepSpell(decline, decliner.id, 'spark', 3, 0)?.includes('Prepped'), 'Spark preps on Breach III')
  setHusks(decline, 3)
  castSpell(decline, decliner.id, 3, 0)
  const declineDecision = decline.pendingDecision
  assert(declineDecision?.kind === 'select_damage_target', 'Spark asks for a damage target')
  const declineTarget = declineDecision.targets.find(target => target.kind === 'sub_board_token')!
  resolvePendingDecision(decline, declineDecision.id, { kind: 'select_damage_target', target: declineTarget })
  const declineSpread = decline.pendingDecision
  assert(declineSpread?.kind === 'choose_optional', 'Breach bonus boost to 2 damage offers spread')
  resolvePendingDecision(decline, declineSpread.id, { kind: 'choose_optional', accepted: false })
  assertEqual(decliner.hp, 10, 'Declining spread does not damage the player')
  assertEqual(husks(decline).length, 2, 'Declining spread deals damage only to the chosen husk')

  const noSpread = queenGame()
  openPlayCard(noSpread, 'foul_multitudes', 1, { powerTokens: 3 })
  setHusks(noSpread, 3, 2)
  const plain = noSpread.players[0]!
  resolveEffects(noSpread, plain.id, [{ kind: 'deal_damage', amount: 1, target: 'sub_board_token' }])
  const plainDecision = noSpread.pendingDecision
  assert(plainDecision?.kind === 'select_damage_target', 'Damage asks for a husk target')
  const plainTarget = plainDecision.targets.find(target => target.kind === 'sub_board_token')!
  resolvePendingDecision(noSpread, plainDecision.id, { kind: 'select_damage_target', target: plainTarget })
  assertEqual(noSpread.pendingDecision, null, 'One damage to a husk does not offer spread')
  assertEqual(husks(noSpread).find(token => token.instanceId === plainTarget.instanceId)!.lifeTokens, 1,
    'One damage is applied to a two-life husk')
  assertEqual(husks(noSpread).length, 3, 'A damaged two-life husk stays in play')
  assertEqual(plain.hp, 10, 'One damage does not cost the player life')

  const single = queenGame()
  const singlePlayer = single.players[0]!
  const singleBreach = singlePlayer.breaches.find(breach => breach.index === 3)!
  singleBreach.opened = true
  singlePlayer.hand = ['spark', 'crystal']
  single.currentTurn = singlePlayer.id
  single.currentPhase = 'main'
  prepForTest(single, 0, 'spark', 3)
  setHusks(single, 1)
  castSpell(single, singlePlayer.id, 3, 0)
  const singleDecision = single.pendingDecision
  assert(singleDecision?.kind === 'select_damage_target', 'Single-husk cast asks for a target')
  const singleTarget = singleDecision.targets.find(target => target.kind === 'sub_board_token')!
  resolvePendingDecision(single, singleDecision.id, { kind: 'select_damage_target', target: singleTarget })
  assertEqual(single.pendingDecision, null, 'Only one husk in play never offers spread')
  assertEqual(husks(single).length, 0, 'The single husk takes the bonus-boosted damage and dies')
}

function testSpreadCostExhaustionOrder(): void {
  const game = queenGame()
  const player = game.players[0]!
  player.hp = 1
  setHusks(game, 2)
  resolveEffects(game, player.id, [{ kind: 'deal_damage', amount: 3, target: 'sub_board_token' }])
  const targetDecision = game.pendingDecision
  assert(targetDecision?.kind === 'select_damage_target', 'Damage to husks asks for a target')
  resolvePendingDecision(game, targetDecision.id, {
    kind: 'select_damage_target',
    target: targetDecision.targets.find(target => target.kind === 'sub_board_token')!,
  })
  const spread = game.pendingDecision
  assert(spread?.kind === 'choose_optional', 'Spread choice is offered before exhaustion')
  resolvePendingDecision(game, spread.id, { kind: 'choose_optional', accepted: true })
  assert(player.exhausted, 'The 1 damage spread cost exhausts a 1-life player')
  assertEqual(husks(game).length, 6, 'Exhaustion unleashes twice (four husks) before the damage is distributed')
  const breachDecision = game.pendingDecision
  assert(breachDecision?.kind === 'select_exhaust_breach', 'Exhaustion pauses to choose which Breach to destroy')
  const openedBefore = player.breaches.filter(breach => breach.present !== false && breach.opened).length
  resolvePendingDecision(game, breachDecision.id, { kind: 'select_exhaust_breach', choice: breachDecision.candidates[0]! })
  assertEqual(player.breaches.filter(breach => breach.present !== false && breach.opened).length, openedBefore - 1,
    'Exhaustion destroys one opened Breach')
  assertEqual(game.pendingDecision?.kind, 'allocate_divided_damage', 'Distribution is offered after exhaustion finishes')
  resolvePendingDecision(game, game.pendingDecision!.id, { kind: 'allocate_divided_damage', action: 'confirm' })
  assertEqual(husks(game).length, 3, 'The 3 distributed damage resolves against the post-exhaustion husk pool')
}

function testVictoryAndLossTiming(): void {
  const huskBlock = queenGame()
  huskBlock.currentTurn = huskBlock.players[0]!.id
  huskBlock.currentPhase = 'main'
  huskBlock.nemesis.deck = []
  huskBlock.nemesis.deckInstanceIds = undefined
  huskBlock.nemesis.playArea = []
  setHusks(huskBlock, 1)
  resolveDrawPhase(huskBlock, huskBlock.players[0]!.id)
  assert(!huskBlock.gameOver, 'Husks count as Minions and block the empty-deck victory at turn end')

  const boardBlock = queenGame()
  boardBlock.currentTurn = boardBlock.players[0]!.id
  boardBlock.currentPhase = 'main'
  boardBlock.nemesis.deck = []
  boardBlock.nemesis.deckInstanceIds = undefined
  openPlayCard(boardBlock, 'broodwomb', 1, { lifeTokens: 5 })
  setHusks(boardBlock, 0)
  resolveDrawPhase(boardBlock, boardBlock.players[0]!.id)
  assert(!boardBlock.gameOver, 'A Minion in play blocks the empty-deck victory')

  const win = queenGame()
  win.currentTurn = win.players[0]!.id
  win.currentPhase = 'main'
  win.nemesis.deck = []
  win.nemesis.deckInstanceIds = undefined
  win.nemesis.playArea = []
  setHusks(win, 0)
  resolveDrawPhase(win, win.players[0]!.id)
  assert(win.gameOver, 'Empty deck with no Minions or Powers wins at the end of a player turn')
  assertEqual(win.winner, 'players', 'Players win the empty-deck victory')

  const lastDraw = queenGame()
  setHusks(lastDraw, 0)
  prepareNemesisTurn(lastDraw, ['hatch'])
  driveNemesisTurn(lastDraw)
  assert(lastDraw.gameOver, 'Drawing and resolving the last Nemesis card can win at the end of the Nemesis turn')
  assertEqual(lastDraw.winner, 'players', 'Players win when the deck is empty and no minions or powers remain at turn end')

  const lastDrawHusk = queenGame()
  setHusks(lastDrawHusk, 1)
  prepareNemesisTurn(lastDrawHusk, ['hatch'])
  driveNemesisTurn(lastDrawHusk)
  assert(!lastDrawHusk.gameOver, 'A remaining husk blocks the end-of-Nemesis-turn empty-deck victory')

  const emptyDraw = queenGame()
  setHusks(emptyDraw, 0)
  prepareNemesisTurn(emptyDraw, [])
  driveNemesisTurn(emptyDraw)
  assert(!emptyDraw.gameOver, 'Unleashing from an empty deck is not itself a victory')
  assertEqual(husks(emptyDraw).length, 6, 'Empty-deck Unleash three times places six husks before turn end')

  const unleash = queenGame()
  setHusks(unleash, 13)
  resolveEffects(unleash, undefined, [{ kind: 'unleash' }])
  assert(!unleash.gameOver, 'Reaching thirteen or more husks outside Swarm does not lose the game')
  assertEqual(husks(unleash).length, 15, 'Unleash can fill the track to fifteen')

  const lethal = queenGame()
  setHusks(lethal, 5)
  lethal.nemesis.hp = 1
  damageNemesis(lethal, 1, 'spark')
  assert(lethal.gameOver, 'Nemesis life reaching zero ends the game immediately')
  assertEqual(lethal.winner, 'players', 'Nemesis defeat is an immediate player win even with husks in play')
  assertEqual(husks(lethal).length, 5, 'Defeating the Nemesis does not resolve further husk effects')
}

testRealDrawsEndlessThrongAndHatch()
testInfestRealDrawPauseRecalculationAndSaveBoundary()
testSpawnRealDrawRecalculationLossAndIncreasedDifficulty()
testBlotTheSunPowerLifecycleAndToDiscard()
testFoulMultitudesTwoLifeRecoveryAndDeparture()
testLegionBeaconAndMaggotEngine()
testBroodwombImmunityPersistentAndRealSpell()
testHuskActualDamageSpreadAndTriggers()
testSpreadCostExhaustionOrder()
testVictoryAndLossTiming()

console.log('Season 1 Carapace Queen n12 integration tests passed')
