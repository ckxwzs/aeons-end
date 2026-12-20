import { createMultiPlayerScenario } from '../data'
import { activateAbility, createGame, getSpendableAether, resolvePendingDecision } from '../engine'
import { beginReplay, execute, replayTo } from '../engine/replay'
import { stateDigest } from '../engine/state-digest'
import type { GameState, PendingDecisionAnswer, PlayerState } from '../types'

declare const console: { log(message: string): void }
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function xaxosGame(mageTypes: string[], seed = 31): GameState {
  const game = createGame(createMultiPlayerScenario(mageTypes, 'rageborne', 'standard', seed))
  assert(!game.pendingDecision, 'Test scenario has no setup decisions')
  return game
}

function prepareAbility(game: GameState, xaxos: PlayerState, activeTurnId: string): void {
  game.currentTurn = activeTurnId
  game.currentPhase = 'main'
  xaxos.charge = xaxos.chargeThreshold
  game.turnOrderDeck = game.players.map(player => player.id).concat('nemesis')
}

function choices(game: GameState): string[] {
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'Expected Xaxos charge allocation choice')
  return decision.options.map(option => option.id)
}

function choose(game: GameState, optionId: string): string[] {
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'Expected Xaxos charge allocation choice')
  return resolvePendingDecision(game, decision.id, { kind: 'choose_one', optionId })
}

function testManualAllocationAndEarlyFinish(): void {
  const game = xaxosGame(['xaxos', 'jian', 'brama'])
  const xaxos = game.players.find(player => player.mageType === 'xaxos')!
  const jian = game.players.find(player => player.mageType === 'jian')!
  const brama = game.players.find(player => player.mageType === 'brama')!
  prepareAbility(game, xaxos, jian.id)
  activateAbility(game, xaxos.id)

  assertEqual(xaxos.charge, 0, 'Xaxos consumes his charge')
  let optionIds = choices(game)
  assert(optionIds.includes(`charge:${jian.id}`), 'Jian is an allocation option')
  assert(optionIds.includes(`charge:${brama.id}`), 'Brama is an allocation option')
  assert(optionIds.includes('finish'), 'Allocation can finish early')
  assert(!optionIds.includes(`charge:${xaxos.id}`), 'Xaxos cannot allocate charge to himself')

  choose(game, `charge:${jian.id}`)
  assertEqual(jian.charge, 1, 'One point goes to the chosen ally')
  assertEqual(brama.charge, 0, 'The other ally is not auto-filled')
  optionIds = choices(game)
  assert(optionIds.includes(`charge:${jian.id}`) && optionIds.includes(`charge:${brama.id}`),
    'Both allies remain selectable after one point')

  choose(game, `charge:${brama.id}`)
  assertEqual(jian.charge, 1, 'Jian keeps the first point')
  assertEqual(brama.charge, 1, 'Brama receives the second point')
  assertEqual(game.pendingDecision?.kind, 'choose_one', 'Allocation stays open below the cap')
  choose(game, 'finish')

  assertEqual(jian.charge, 1, 'Finishing early keeps Jian at one charge')
  assertEqual(brama.charge, 1, 'Finishing early keeps Brama at one charge')
  assertEqual(xaxos.charge, 0, 'Finishing early gives Xaxos no charge')
  assertEqual(game.pendingDecision?.kind, 'reorder_turn_order',
    'Finishing allocation continues to the turn-order reveal')
  const reorder = game.pendingDecision
  assert(reorder?.kind === 'reorder_turn_order', 'Reorder decision is active')
  resolvePendingDecision(game, reorder.id, { kind: 'reorder_turn_order', order: [1, 2, 0, 3] })
  assertEqual(game.turnOrderDeck.join(','), [jian.id, brama.id, xaxos.id, 'nemesis'].join(','),
    'Allocation finishes into the chosen turn-order arrangement')
  assertEqual(game.pendingDecision, null, 'The ability resolves completely')
}

function testAutoFinishAtFour(): void {
  const game = xaxosGame(['xaxos', 'jian', 'brama'])
  const xaxos = game.players.find(player => player.mageType === 'xaxos')!
  const jian = game.players.find(player => player.mageType === 'jian')!
  const brama = game.players.find(player => player.mageType === 'brama')!
  prepareAbility(game, xaxos, jian.id)
  activateAbility(game, xaxos.id)

  choose(game, `charge:${jian.id}`)
  assertEqual(jian.charge, 1, 'Jian has the first point')
  assertEqual(game.pendingDecision?.kind, 'choose_one', 'Allocation is still open below four points')
  choose(game, `charge:${brama.id}`)
  choose(game, `charge:${brama.id}`)
  choose(game, `charge:${brama.id}`)

  assertEqual(jian.charge, 1, 'Jian keeps one of four points')
  assertEqual(brama.charge, 3, 'Brama receives the other three points')
  assertEqual(xaxos.charge, 0, 'Xaxos receives none')
  assertEqual(game.pendingDecision?.kind, 'reorder_turn_order',
    'Reaching four points finishes allocation automatically')

  const allToOne = xaxosGame(['xaxos', 'jian', 'brama'])
  const xaxosOne = allToOne.players.find(player => player.mageType === 'xaxos')!
  const jianOne = allToOne.players.find(player => player.mageType === 'jian')!
  const bramaOne = allToOne.players.find(player => player.mageType === 'brama')!
  prepareAbility(allToOne, xaxosOne, jianOne.id)
  activateAbility(allToOne, xaxosOne.id)
  for (let point = 0; point < 4; point++) choose(allToOne, `charge:${jianOne.id}`)
  assertEqual(jianOne.charge, 4, 'All four points may go to one ally')
  assertEqual(bramaOne.charge, 0, 'The other ally is not forced to receive charge')
  assertEqual(allToOne.pendingDecision?.kind, 'reorder_turn_order',
    'Four-to-zero allocation finishes automatically')
}

function testCapacityAndInvalidChoices(): void {
  const game = xaxosGame(['xaxos', 'jian', 'brama'])
  const xaxos = game.players.find(player => player.mageType === 'xaxos')!
  const jian = game.players.find(player => player.mageType === 'jian')!
  const brama = game.players.find(player => player.mageType === 'brama')!
  jian.charge = jian.chargeThreshold - 1
  prepareAbility(game, xaxos, brama.id)
  activateAbility(game, xaxos.id)

  choose(game, `charge:${jian.id}`)
  assertEqual(jian.charge, jian.chargeThreshold, 'Jian reaches but does not exceed his charge cap')
  let optionIds = choices(game)
  assert(!optionIds.includes(`charge:${jian.id}`), 'A capped ally is no longer selectable')
  assert(optionIds.includes(`charge:${brama.id}`), 'An ally with room remains selectable')

  const decisionId = game.pendingDecision!.id
  const rejected: Array<[string, PendingDecisionAnswer]> = [
    ['capped ally', { kind: 'choose_one', optionId: `charge:${jian.id}` }],
    ['self', { kind: 'choose_one', optionId: `charge:${xaxos.id}` }],
    ['unknown ally', { kind: 'choose_one', optionId: 'charge:nobody' }],
    ['wrong answer kind', { kind: 'choose_optional', accepted: true }],
  ]
  for (const [label, answer] of rejected) {
    const messages = resolvePendingDecision(game, decisionId, answer)
    assert(messages.length > 0, `Rejected ${label} answer reports an error`)
    assertEqual(jian.charge, jian.chargeThreshold, `Rejected ${label} answer does not change Jian`)
    assertEqual(brama.charge, 0, `Rejected ${label} answer does not auto-fill Brama`)
    assertEqual(game.pendingDecision?.id, decisionId, `Rejected ${label} answer keeps the pending decision`)
  }
  assert(resolvePendingDecision(game, 'decision-0', { kind: 'choose_one', optionId: 'finish' })[0]
    ?.includes('Stale'), 'A stale decision id is rejected')
  assertEqual(game.pendingDecision?.id, decisionId, 'Stale answer leaves the live decision pending')

  choose(game, 'finish')
  assertEqual(jian.charge, jian.chargeThreshold, 'Jian stays at his charge cap')
  assertEqual(brama.charge, 0, 'Finishing after the cap is consistent')
  assertEqual(game.pendingDecision?.kind, 'reorder_turn_order', 'Turn-order reveal follows rejection-safe finish')

  const cappedGame = xaxosGame(['xaxos', 'jian'])
  const cappedXaxos = cappedGame.players.find(player => player.mageType === 'xaxos')!
  const cappedAlly = cappedGame.players.find(player => player.mageType === 'jian')!
  cappedAlly.charge = cappedAlly.chargeThreshold - 3
  prepareAbility(cappedGame, cappedXaxos, cappedAlly.id)
  activateAbility(cappedGame, cappedXaxos.id)
  for (let point = 0; point < 3; point++) choose(cappedGame, `charge:${cappedAlly.id}`)
  assertEqual(cappedAlly.charge, cappedAlly.chargeThreshold, 'Only available ally capacity is filled')
  assertEqual(cappedGame.pendingDecision?.kind, 'reorder_turn_order',
    'Allocation ends automatically when every ally is capped')
}

function testZeroAllocation(): void {
  const game = xaxosGame(['xaxos', 'jian'])
  const xaxos = game.players.find(player => player.mageType === 'xaxos')!
  const ally = game.players.find(player => player.mageType === 'jian')!
  prepareAbility(game, xaxos, ally.id)
  activateAbility(game, xaxos.id)
  assertEqual(choices(game).join(','), [`charge:${ally.id}`, 'finish'].join(','),
    'Only the ally and finish are offered')
  choose(game, 'finish')
  assertEqual(ally.charge, 0, 'Zero charge can be allocated')
  assertEqual(game.pendingDecision?.kind, 'reorder_turn_order', 'Zero allocation continues to turn-order reveal')
}

function testSoloLegacyAllyRule(): void {
  const game = xaxosGame(['xaxos'])
  const xaxos = game.players[0]!
  prepareAbility(game, xaxos, xaxos.id)
  game.turnOrderDeck = [xaxos.id, 'nemesis']
  activateAbility(game, xaxos.id)
  assertEqual(xaxos.charge, 4, 'True solo gives Xaxos the four charge automatically')
  assertEqual(game.pendingDecision?.kind, 'reorder_turn_order', 'True solo has no allocation decision')
}

function testAllocationIsSerializableAndDeterministic(): void {
  const game = xaxosGame(['xaxos', 'jian', 'brama'])
  const xaxos = game.players.find(player => player.mageType === 'xaxos')!
  const jian = game.players.find(player => player.mageType === 'jian')!
  const brama = game.players.find(player => player.mageType === 'brama')!
  prepareAbility(game, xaxos, jian.id)
  activateAbility(game, xaxos.id)
  choose(game, `charge:${jian.id}`)
  const snapshot = JSON.parse(JSON.stringify(game)) as GameState
  for (const optionId of [`charge:${brama.id}`, `charge:${jian.id}`, 'finish']) {
    choose(game, optionId)
    const cloneDecision = snapshot.pendingDecision
    assert(cloneDecision?.kind === 'choose_one', 'Cloned game resumes the allocation decision')
    resolvePendingDecision(snapshot, cloneDecision.id, { kind: 'choose_one', optionId })
  }
  assertEqual(stateDigest(snapshot), stateDigest(game), 'Serialized allocation resumes deterministically')
  assertEqual(game.pendingDecision?.kind, 'reorder_turn_order', 'Allocation continues after restore')
  assertEqual(snapshot.pendingDecision?.kind, 'reorder_turn_order', 'Restored game reaches the same reorder step')
}

function testAllocationReplaysThroughProtocol(): void {
  const game = createGame(createMultiPlayerScenario(['xaxos', 'jian'], 'rageborne', 'standard', 0))
  const history = beginReplay(game)
  const xaxos = game.players.find(player => player.mageType === 'xaxos')!
  const ally = game.players.find(player => player.mageType === 'jian')!
  let guard = 0
  while (game.currentTurn !== xaxos.id) {
    assert(!game.pendingDecision && !game.pendingEffect, 'No pending effect while advancing to Xaxos')
    execute(game, history, 'startTurn')
    assert(++guard < 50, 'Xaxos receives a turn')
  }
  while (xaxos.charge < xaxos.chargeThreshold) {
    guard = 0
    while (game.currentTurn !== xaxos.id) {
      execute(game, history, 'startTurn')
      assert(++guard < 50, 'Xaxos receives another turn')
    }
    execute(game, history, 'phase', 'main')
    while (xaxos.hand.includes('crystal')) execute(game, history, 'play', xaxos.id, 'crystal')
    const available = getSpendableAether(xaxos, 'general')
    const amount = Math.min(xaxos.chargeThreshold - xaxos.charge, Math.floor(available / 2))
    if (amount > 0) execute(game, history, 'charge', xaxos.id, amount)
    if (xaxos.charge >= xaxos.chargeThreshold) break
    execute(game, history, 'phase', 'draw')
    while (xaxos.playedThisTurn.length > 0) execute(game, history, 'discard', xaxos.id, 0)
    execute(game, history, 'draw', xaxos.id)
    execute(game, history, 'startTurn')
  }
  execute(game, history, 'ability', xaxos.id)
  let decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'Replay records the allocation choice decision')
  execute(game, history, 'decide', decision.id, { kind: 'choose_one', optionId: `charge:${ally.id}` })
  decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'Replay records the next allocation choice decision')
  execute(game, history, 'decide', decision.id, { kind: 'choose_one', optionId: 'finish' })
  decision = game.pendingDecision
  assert(decision?.kind === 'reorder_turn_order', 'Early finish continues to the turn-order reveal')
  const order = decision.cards.map(card => card.index).reverse()
  execute(game, history, 'decide', decision.id, { kind: 'reorder_turn_order', order })
  assertEqual(game.pendingDecision, null, 'Replay fixture resolves the full ability')
  assertEqual(ally.charge, 1, 'Replay keeps the chosen allocation result')
  const replayed = replayTo(JSON.parse(JSON.stringify(history)))
  assertEqual(stateDigest(replayed), stateDigest(game), 'Replay reproduces the allocation and turn-order state')
  assertEqual(replayed.players.find(player => player.id === ally.id)!.charge, 1,
    'Replayed game preserves the distributed charge')
  assertEqual(replayed.turnOrderDeck.join(','), game.turnOrderDeck.join(','),
    'Replayed game preserves the confirmed turn-order arrangement')
}

testManualAllocationAndEarlyFinish()
testAutoFinishAtFour()
testCapacityAndInvalidChoices()
testZeroAllocation()
testSoloLegacyAllyRule()
testAllocationIsSerializableAndDeterministic()
testAllocationReplaysThroughProtocol()
console.log('Xaxos collective charge allocation tests passed.')
