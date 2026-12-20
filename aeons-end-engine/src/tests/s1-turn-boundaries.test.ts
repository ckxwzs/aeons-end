import { createTwoPlayerScenario } from '../data'
import {
  buyCardAction, createGame, focusBreachAction, getBreachActionCosts, getSpendableAether,
  openBreachDirectAction, prepSpell, startTurn,
} from '../engine'
import { beginReplay, execute, replayTo } from '../engine/replay'
import { stateDigest } from '../engine/state-digest'

declare const console: { log(message: string): void }
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

function setup() {
  return createGame({ ...createTwoPlayerScenario(['jian', 'brama'], 'rageborne'), seed: 0 })
}

function mainPhase() {
  const game = setup()
  startTurn(game)
  const player = game.players[0]!
  assert(game.currentTurn === player.id, 'Jian must act first')
  game.currentPhase = 'main'
  return { game, player }
}

{
  const { game, player } = mainPhase()
  const third = player.breaches[2]!
  assert(getBreachActionCosts(game, player.id, 3)?.open === 9, 'Breach III starts at 9')
  prepSpell(game, player.id, 'spark', 3)
  assert(player.hand.length === 5 && !third.prepSpells.length, 'Unfocused closed breach rejects Spark')
  player.bonusAether = 1
  player.conditionalAetherEarned = { breach: 1, gem: 9 }
  focusBreachAction(game, player.id, 3)
  assert(!third.focusedThisTurn && getSpendableAether(player, 'breach') === 2, 'Gem funds cannot cover focus')
  player.bonusAether += 2
  focusBreachAction(game, player.id, 3)
  assert(third.focusedThisTurn && !third.opened, 'One focus leaves III closed')
  assert(getSpendableAether(player, 'general') === 1, 'Focus uses restricted funds before general funds')
  assert(getBreachActionCosts(game, player.id, 3)?.open === 7, 'Focus lowers opening cost to 7')
  prepSpell(game, player.id, 'spark', 3)
  assert(third.prepSpells.join() === 'spark', 'A just-focused breach accepts Spark')
  player.bonusAether += 5
  openBreachDirectAction(game, player.id, 3)
  assert(!third.opened && getSpendableAether(player, 'breach') === 6, 'Failed opening spends nothing')
  player.bonusAether++
  openBreachDirectAction(game, player.id, 3)
  assert(third.opened && third.prepSpells.join() === 'spark', 'Exact payment opens III without losing Spark')
  assert(getSpendableAether(player, 'general') === 0 && getSpendableAether(player, 'gem') === 9, 'Gem balance survives')
}

{
  const { game, player } = mainPhase()
  const pile = game.market.piles.findIndex(p => p.cardId === 'diamond_cluster')
  assert(pile >= 0, 'Expected a four-cost gem')
  player.bonusAether = 1
  player.conditionalAetherEarned = { gem: 2, spell: 5 }
  const count = game.market.piles[pile]!.remaining
  buyCardAction(game, player.id, pile)
  assert(game.market.piles[pile]!.remaining === count && !player.discard.length, 'Wrong category cannot pay the shortfall')
  assert(getSpendableAether(player, 'gem') === 3, 'Rejected purchase retains payment')
  player.bonusAether += 2
  buyCardAction(game, player.id, pile)
  assert(player.discard[0] === 'diamond_cluster' && game.market.piles[pile]!.remaining === count - 1, 'Gain exactly one gem')
  assert(getSpendableAether(player, 'general') === 1 && getSpendableAether(player, 'spell') === 6, 'Spend gem-only first, preserve spell funds')
}

for (const first of [0, 1]) {
  const game = setup()
  const history = beginReplay(game)
  const player = game.players[0]!
  const id = player.id
  execute(game, history, 'startTurn')
  execute(game, history, 'phase', 'main')
  execute(game, history, 'prep', id, 'spark', 1)
  execute(game, history, 'play', id, 'moonstone_shard', 0)
  execute(game, history, 'play', id, 'crystal', 0)
  execute(game, history, 'play', id, 'crystal', 0)
  execute(game, history, 'buy', id, game.market.piles.findIndex(p => p.cardId === 'diamond_cluster'))
  execute(game, history, 'phase', 'draw')
  execute(game, history, 'discard', id, first)
  execute(game, history, 'discard', id, 0)
  execute(game, history, 'discard', id, 0)
  execute(game, history, 'draw', id)
  const expected = first === 0 ? 'crystal,crystal,moonstone_shard,diamond_cluster' : 'crystal,moonstone_shard,crystal,diamond_cluster'
  assert(player.discard.join() === expected, 'Last discard is on top; purchases stay underneath')
  assert(player.hand.length === 5 && player.breaches[0]!.prepSpells.join() === 'spark', 'Refill keeps prepared spells separate')
  const replay = replayTo(JSON.parse(JSON.stringify(history)))
  assert(replay.players[0]!.discard.join() === expected && stateDigest(replay) === stateDigest(game), 'Replay preserves chosen order and state')
}
console.log('Jian breach, restricted payment and discard replay tests passed.')
