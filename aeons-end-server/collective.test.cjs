'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatch, project, apply } = require('./match.cjs');
const { chooseAction } = require('./full-match-strategy.cjs');
const { replayTo } = require('../aeons-end-engine/dist/engine/replay.js');
const { stateDigest } = require('../aeons-end-engine/dist/engine/state-digest.js');

// Twice-Dead Prophet's Tear Apart offers a collective discard; prefer that option
// so the match reaches a collective decision with many candidates.
function chooseCollectiveAction(views) {
  const actions = views.flatMap((view, seat) => view.actions.map(action => ({ seat, action })));
  const collective = actions.find(({ action }) => action.type === 'decide' &&
    action.args[1].kind === 'choose_one' && action.args[1].optionId === 'discard');
  if (collective) return collective;
  return chooseAction(views);
}

test('four seats contribute privately to a large collective discard and replay one combined answer', () => {
  let state = createMatch({ mages: ['jian', 'brama', 'lash', 'mist'], nemesis: 'twice_dead_prophet', difficulty: 'standard' }, 1);
  for (let step = 0; step < 500 && !state.game.gameOver; step++) {
    const decision = state.game.pendingDecision;
    const views = state.seats.map((_, seat) => project(state, seat));
    const { seat, action } = chooseCollectiveAction(views);
    if (decision?.kind !== 'select_collective_cards' || decision.candidates.length < 14) {
      state = apply(state, seat, action);
      continue;
    }
    const start = state.history.steps.length;
    const contributors = new Set();
    while (state.game.pendingDecision?.id === decision.id) {
      const current = state.seats.map((_, index) => project(state, index));
      const active = current.findIndex(view => view.actions.length);
      assert.ok(active >= 0 && !contributors.has(active));
      contributors.add(active);
      const options = current[active].actions;
      const playerId = state.game.players[active].id;
      for (const option of options) {
        assert.ok(option.args[1].choices.every(item => item.playerId === playerId));
      }
      const other = (active + 1) % 4;
      assert.deepEqual(current[other].actions, []);
      assert.equal('choice' in current[other], false);
      assert.throws(() => apply(state, other, options[0]), { code: 'ILLEGAL_ACTION' });
      state = apply(state, active, options[0]);
    }
    assert.ok(contributors.size > 1);
    assert.equal(state.collective, undefined);
    const answers = state.history.steps.slice(start).filter(s => s.command.type === 'decide' && s.command.args[0] === decision.id);
    assert.equal(answers.length, 1);
    assert.equal(stateDigest(replayTo(state.history)), stateDigest(state.game));
    return;
  }
  assert.fail('Expected a large collective decision');
});
