'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatch, actionsFor, apply } = require('./authority.cjs');
const { chooseAction } = require('./full-match-strategy.cjs');
const { replayTo } = require('../aeons-end-engine/dist/engine/replay.js');
const { stateDigest } = require('../aeons-end-engine/dist/engine/state-digest.js');

function chooseVictoryAction(state) {
  const views = state.seats.map((_, seat) => ({ actions: actionsFor(state, seat) }));
  const { seat, action } = chooseAction(views);
  const list = views[seat].actions;
  const pick = type => list.find(item => item.type === type);
  let selected = action;
  if (pick('endTurn')) {
    selected = pick('play') || list.find(item => item.type === 'prep' && item.args[1] !== 'spark')
      || pick('prep') || list.find(item => item.type === 'buy' && state.game.market.piles[item.args[1]].cardId === 'lava_tendril')
      || pick('open') || pick('focus') || pick('charge') || pick('endTurn');
  }
  if (selected.type === 'prep') {
    selected = list.findLast(item => item.type === 'prep' && item.args[1] === selected.args[1]);
  } else if (selected.type === 'decide') {
    const decision = selected.args[1];
    if (decision.kind === 'select_player_target') {
      const healthiest = [...state.game.players].sort((a, b) => b.hp - a.hp)[0];
      selected = list.find(item => item.args[1].target?.playerId === healthiest.id) || selected;
    } else if (decision.kind === 'select_damage_target' && state.game.nemesis.hp > 16) {
      selected = list.find(item => item.args[1].target.kind === 'minion') || selected;
    }
  }
  return { seat, command: selected };
}

test('a standard two-Mage victory replays from the exported commands without changing the initial game', () => {
  let state = createMatch({ mages: ['xaxos', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 62);
  assert.equal(state.game.nemesis.hp, 70);
  for (let i = 0; i < 450 && !state.game.gameOver; i++) {
    const { seat, command } = chooseVictoryAction(state);
    state = apply(state, seat, command);
  }
  assert.equal(state.game.gameOver, true);
  assert.equal(state.game.winner, 'players');
  assert.equal(state.game.nemesis.hp, 0);
  assert.ok(state.game.gravehold.hp > 0);
  const history = JSON.parse(JSON.stringify(state.history));
  const result = replayTo(history);
  assert.equal(result.winner, 'players');
  assert.equal(stateDigest(result), stateDigest(state.game));
  assert.equal(stateDigest(result), history.steps.at(-1).digest);
});
