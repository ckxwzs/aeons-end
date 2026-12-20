import { captureLogs } from '../engine/action-log'
import { createGame, resolveEffects, resolvePendingDecision } from '../engine'
import { addSubBoardToken } from '../engine/sub-board'
import { carapaceQueenSwarmEffects, createTwoPlayerScenario, getCard } from '../data'
import type { ActionLog } from '../engine/action-log'
import type { GameState, NemesisCardDef, PendingDecisionAnswer } from '../types'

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

function setHusks(game: GameState, count: number): void {
  game.nemesis.subBoardTokens = []
  game.nemesis.subBoardTokenCounter = 0
  for (let index = 1; index <= count; index++) {
    addSubBoardToken(game, 'husk', `h${index}`, `swarm-husk-${index}`, 1)
  }
}

function husks(game: GameState): number {
  return (game.nemesis.subBoardTokens ?? []).filter(token => token.tokenId === 'husk').length
}

function nemesisEffects(cardId: string, trigger: 'immediately' | 'power_resolved') {
  const card = getCard(cardId) as NemesisCardDef
  return (card.nemesisEffects ?? [])
    .filter(block => block.trigger === trigger)
    .flatMap(block => block.effects)
}

function answerNext(game: GameState, answer: PendingDecisionAnswer): string[] {
  const decision = game.pendingDecision
  assert(decision, 'A pending decision is required')
  return resolvePendingDecision(game, decision.id, answer)
}

function chooseEnabled(game: GameState): string[] {
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', `Expected choose_one, got ${decision?.kind}`)
  const option = decision.options.find(candidate => !candidate.disabled)
  assert(option, 'Expected an enabled option')
  return answerNext(game, { kind: 'choose_one', optionId: option.id })
}

function resolveAllChooseOnes(game: GameState, messages: string[]): string[] {
  while (game.pendingDecision?.kind === 'choose_one') {
    messages.push(...chooseEnabled(game))
  }
  return messages
}

function prepSpell(game: GameState, playerIndex = 0): void {
  const breach = game.players[playerIndex]!.breaches[0]!
  breach.prepSpells = ['spark']
  breach.preppedSpellInstanceIds = undefined
}

function structuredMessages(logs: ActionLog[]) {
  return logs.flatMap(log => log.parts ?? [])
}

function swarmLogEntries(logs: ActionLog[]) {
  return structuredMessages(logs).filter(part => part.messageKey === 'log.swarm.trigger')
}

function unleashLogEntries(logs: ActionLog[]) {
  return structuredMessages(logs).filter(part => part.messageKey === 'log.swarm.unleash')
}

function testFiveTierBoundaries(): void {
  const cases: Array<{ count: number; expectedHusks: number; expectedDamage: number; range: string }> = [
    { count: 0, expectedHusks: 4, expectedDamage: 0, range: '0-3' },
    { count: 3, expectedHusks: 7, expectedDamage: 0, range: '0-3' },
    { count: 4, expectedHusks: 6, expectedDamage: 0, range: '4-6' },
    { count: 6, expectedHusks: 8, expectedDamage: 0, range: '4-6' },
    { count: 7, expectedHusks: 7, expectedDamage: 5, range: '7-10' },
    { count: 10, expectedHusks: 10, expectedDamage: 5, range: '7-10' },
    { count: 11, expectedHusks: 10, expectedDamage: 0, range: '11-12' },
    { count: 12, expectedHusks: 11, expectedDamage: 0, range: '11-12' },
  ]
  for (const entry of cases) {
    const game = queenGame()
    setHusks(game, entry.count)
    prepSpell(game)
    game.players[0]!.hp = 5
    game.players[1]!.hp = 10
    const gravehold = game.gravehold.hp
    const logs = captureLogs(game, () => {
      const messages = resolveEffects(game, undefined, carapaceQueenSwarmEffects())
      return resolveAllChooseOnes(game, messages)
    })
    assertEqual(husks(game), entry.expectedHusks, `Swarm at ${entry.count} husks ends with ${entry.expectedHusks} husks`)
    assertEqual(gravehold - game.gravehold.hp, entry.expectedDamage, `Swarm at ${entry.count} husks deals ${entry.expectedDamage} Gravehold damage`)
    if (entry.count >= 11) {
      assertEqual(game.players[0]!.hp, 2, `Swarm at ${entry.count} husks deals 3 damage to the lowest-life player`)
    }
    if (entry.count >= 4 && entry.count <= 6) {
      assertEqual(game.players[0]!.breaches[0]!.prepSpells.length, 0, `Swarm at ${entry.count} husks discards a prepped spell`)
    }
    const triggers = swarmLogEntries(logs)
    assertEqual(triggers.length, 1, `Swarm at ${entry.count} husks logs one trigger`)
    assertEqual(triggers[0]!.params?.count, entry.count, 'Swarm log reports the current husk count')
    assertEqual(triggers[0]!.params?.range, entry.range, 'Swarm log reports the matching tier')
  }

  for (const count of [13, 15]) {
    const game = queenGame()
    setHusks(game, count)
    const logs = captureLogs(game, () => resolveEffects(game, undefined, carapaceQueenSwarmEffects()))
    assert(game.gameOver, `Swarm at ${count} husks ends the game`)
    assertEqual(game.winner, 'nemesis', `Swarm at ${count} husks makes the Nemesis win`)
    assert(game.playersLostByRule === true, `Swarm at ${count} husks is recorded as a rule loss`)
    assertEqual(husks(game), count, `Swarm at ${count} husks does not change the husk count`)
    const triggers = swarmLogEntries(logs)
    assertEqual(triggers.length, 1, `Swarm at ${count} husks logs one trigger`)
    assertEqual(triggers[0]!.params?.range, '13+', 'Swarm log reports the 13+ tier')
  }
}

function testThirteenPlusLosesOnlyOnSwarmTrigger(): void {
  const game = queenGame()
  setHusks(game, 13)
  const gravehold = game.gravehold.hp
  resolveEffects(game, undefined, [{ kind: 'unleash' }])
  assertEqual(husks(game), 15, 'Unleash can fill the track to fifteen husks')
  assert(!game.gameOver, 'Reaching thirteen or more husks outside Swarm does not end the game')
  assertEqual(game.gravehold.hp, gravehold, 'Unleash at thirteen husks reaches fifteen without overflow')

  resolveEffects(game, undefined, [{
    kind: 'place_sub_board_token', tokenId: 'husk', regionId: 'next_available', amount: 1,
    overflow: [{ kind: 'deal_damage', amount: 1, target: 'gravehold' }],
  }])
  assertEqual(husks(game), 15, 'A full track stays at fifteen husks')
  assertEqual(game.gravehold.hp, gravehold - 1, 'Placing beyond fifteen husks damages Gravehold instead')
  assert(!game.gameOver, 'Overflow from a full track does not trigger the Swarm loss')

  const logs = captureLogs(game, () => resolveEffects(game, undefined, carapaceQueenSwarmEffects()))
  assert(game.gameOver, 'Swarm at thirteen or more husks ends the game')
  assert(game.playersLostByRule === true, 'Swarm at thirteen or more husks is a rule loss')
  assertEqual(swarmLogEntries(logs)[0]?.params?.range, '13+', 'The trigger logs the 13+ tier')
}

function testConsecutiveSwarmsRecalculateEachTime(): void {
  const infest = queenGame()
  setHusks(infest, 2)
  prepSpell(infest)
  const infestLogs = captureLogs(infest, () => {
    const messages = resolveEffects(infest, undefined, nemesisEffects('infest', 'immediately'), 'infest')
    assert(infest.pendingDecision?.kind === 'choose_one', 'Infest asks for its mode')
    return [...messages, ...answerNext(infest, { kind: 'choose_one', optionId: 'swarm_twice' })]
  })
  assertEqual(husks(infest), 8, 'Infest Swarm twice grows 2 -> 6 -> 8 husks')
  assertEqual(infest.players[0]!.breaches[0]!.prepSpells.length, 0, 'The second Swarm discards a prepped spell')
  const infestTriggers = swarmLogEntries(infestLogs)
  assertEqual(infestTriggers.length, 2, 'Infest logs both Swarm triggers')
  assertEqual(infestTriggers[0]!.params?.count, 2, 'First Swarm counts two husks')
  assertEqual(infestTriggers[0]!.params?.range, '0-3', 'First Swarm uses 0-3')
  assertEqual(infestTriggers[1]!.params?.count, 6, 'Second Swarm recounts to six husks')
  assertEqual(infestTriggers[1]!.params?.range, '4-6', 'Second Swarm uses 4-6')

  const downward = queenGame()
  setHusks(downward, 11)
  downward.players[0]!.hp = 5
  downward.players[1]!.hp = 10
  const gravehold = downward.gravehold.hp
  const downwardLogs = captureLogs(downward, () => {
    const messages = resolveEffects(downward, undefined, nemesisEffects('infest', 'immediately'), 'infest')
    assert(downward.pendingDecision?.kind === 'choose_one', 'Infest asks for its mode')
    const afterMode = answerNext(downward, { kind: 'choose_one', optionId: 'swarm_twice' })
    assert(downward.pendingDecision?.kind === 'choose_one', 'Swarm 11-12 pauses to discard a husk')
    assert(!JSON.stringify(downward).includes('log.swarm'), 'Structured Swarm logs are not stored in game state')
    return [...messages, ...afterMode, ...chooseEnabled(downward)]
  })
  assertEqual(downward.players[0]!.hp, 2, 'The first Swarm damages the lowest-life player')
  assertEqual(husks(downward), 10, 'Discarding a husk before the second Swarm leaves ten husks')
  assertEqual(gravehold - downward.gravehold.hp, 5, 'The second Swarm recounts to 7-10 and damages Gravehold')
  const downwardTriggers = swarmLogEntries(downwardLogs)
  assertEqual(downwardTriggers.length, 2, 'Both consecutive Swarm triggers are logged')
  assertEqual(downwardTriggers[0]!.params?.range, '11-12', 'First Swarm uses 11-12')
  assertEqual(downwardTriggers[1]!.params?.count, 10, 'Second Swarm recounts after husk removal')
  assertEqual(downwardTriggers[1]!.params?.range, '7-10', 'Second Swarm drops to the 7-10 tier')

  const spawn = queenGame()
  setHusks(spawn, 4)
  prepSpell(spawn)
  const spawnGravehold = spawn.gravehold.hp
  const spawnLogs = captureLogs(spawn, () => resolveEffects(
    spawn, undefined, nemesisEffects('spawn', 'immediately'), 'spawn',
  ))
  assertEqual(husks(spawn), 8, 'Spawn resolves Swarm, Unleash, then Swarm again')
  assertEqual(spawnGravehold - spawn.gravehold.hp, 5, 'Spawn final Swarm recounts to 8 husks and uses 7-10')
  const spawnTriggers = swarmLogEntries(spawnLogs)
  assertEqual(spawnTriggers.length, 2, 'Spawn logs both Swarm triggers')
  assertEqual(spawnTriggers[0]!.params?.count, 4, 'Spawn first Swarm counts four husks')
  assertEqual(spawnTriggers[1]!.params?.count, 8, 'Spawn second Swarm counts eight husks')
  const spawnUnleash = unleashLogEntries(spawnLogs)
  assertEqual(spawnUnleash.length, 1, 'Spawn logs its Unleash separately from Swarm')
  assertEqual(spawnUnleash[0]!.params?.amount, 2, 'Unleash log reports two husks placed')
  assertEqual(spawnUnleash[0]!.params?.count, 6, 'Unleash log reports the husks in play before placement')
  const orderedKeys = structuredMessages(spawnLogs)
    .map(part => part.messageKey)
    .filter(key => key === 'log.swarm.trigger' || key === 'log.swarm.unleash')
  assertEqual(orderedKeys.join(','), 'log.swarm.trigger,log.swarm.unleash,log.swarm.trigger',
    'Spawn logs Swarm, Unleash, then Swarm in order')

  const lethal = queenGame()
  setHusks(lethal, 12)
  lethal.players[0]!.hp = 9
  lethal.players[1]!.hp = 10
  const lethalLogs = captureLogs(lethal, () => {
    const messages = resolveEffects(lethal, undefined, nemesisEffects('spawn', 'immediately'), 'spawn')
    return resolveAllChooseOnes(lethal, messages)
  })
  assert(lethal.gameOver, 'The second Consecutive Swarm can trigger the 13+ loss')
  assert(lethal.playersLostByRule === true, 'The 13+ loss is a rule loss')
  const lethalTriggers = swarmLogEntries(lethalLogs)
  assertEqual(lethalTriggers.length, 2, 'Both Swarm triggers are logged before the loss')
  assertEqual(lethalTriggers[0]!.params?.range, '11-12', 'First Swarm at twelve husks uses 11-12')
  assertEqual(lethalTriggers[1]!.params?.count, 13, 'Second Swarm recounts to thirteen husks after Unleash')
  assertEqual(lethalTriggers[1]!.params?.range, '13+', 'Second Swarm triggers the 13+ loss')
}

function testIncreasedDifficultyUnleashLog(): void {
  const game = queenGame('increased')
  setHusks(game, 2)
  const logs = captureLogs(game, () => resolveEffects(game, undefined, [{ kind: 'unleash' }]))
  assertEqual(husks(game), 5, 'Increased difficulty Unleash places three husks')
  const unleash = unleashLogEntries(logs)
  assertEqual(unleash.length, 1, 'Increased difficulty Unleash logs once')
  assertEqual(unleash[0]!.params?.amount, 3, 'Log reports three placed husks')
  assertEqual(unleash[0]!.params?.count, 2, 'Log reports the count before placement')

  const double = queenGame()
  setHusks(double, 2)
  const doubleLogs = captureLogs(double, () => resolveEffects(double, undefined, [{ kind: 'unleash', amount: 2 }]))
  assertEqual(husks(double), 6, 'Unleash twice places four husks')
  const doubles = unleashLogEntries(doubleLogs)
  assertEqual(doubles.length, 1, 'Unleash twice emits one structured Unleash log')
  assertEqual(doubles[0]!.params?.amount, 4, 'Log reports all four husks placed by two Unleashes')
  assertEqual(swarmLogEntries(doubleLogs).length, 0, 'Unleash is not logged as Swarm')
}

testFiveTierBoundaries()
testThirteenPlusLosesOnlyOnSwarmTrigger()
testConsecutiveSwarmsRecalculateEachTime()
testIncreasedDifficultyUnleashLog()

console.log('Season 1 Carapace Queen Swarm tests passed')
